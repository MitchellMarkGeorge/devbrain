import { ExternalSourceId } from '@common/ids';
import { SourceType, SyncEntityType } from '@common/types';
import {
  getAuth,
  markNeedsReauth,
  sourceProvider,
  type ProviderAccess,
  type SourceProvider,
} from '../integrations';
import { IntegrationAuthError, RateLimitError, SyncPageLimitError } from '../shared/errors';
import type { Logger } from '../shared/logger';
import { MAX_PAGES_PER_RUN } from './constants';
import { EventSyncer } from './event-syncer';
import { markReconciled, recordSyncOutcome, saveCursor, type SyncTarget } from './state';
import { ReconcilableSyncer, Syncer } from './syncer';
import { TaskSyncer } from './task-syncer';
import {
  SyncCursor,
  SyncMode,
  SyncRunOutcome,
  SyncRunResult,
  SyncSkipReason,
  SyncSummary,
} from './types';

// One sync, or one reconcile pass, of one source: start the syncer for its type, then pull a page,
// apply it and save the syncer's next cursor in the same transaction, until the syncer says it is
// done. A crash or abort at any point leaves the last committed page and its cursor, so the next run
// resumes from there. What differs by source type (its cursor, what a page holds, how it is written,
// what a run does first, whether it has a reconcile pass) is in the type's Syncer; nothing here
// knows a source type or provider beyond picking the syncer.
//
// Deciding when to run (intervals, backoff, follow-ups) is the scheduler's job. A run only refuses
// to start when it cannot or must not talk to the provider, or when its source has one already, and
// records how it ended on its source (state.ts). It reports on the workspace's changes: each page
// once it has committed, and how it ended.

export interface RunOptions {
  // checked between pages; an abort stops the run after the last committed page
  signal?: AbortSignal;
  // the pages a run may pull before it fails; defaults to MAX_PAGES_PER_RUN, lowered in tests
  maxPages?: number;
}

// How a source type's syncer is built on the provider's source (null when the provider has none),
// and whether it reconciles. The flag and the syncer's type go together: a type marked as
// reconciling must build a ReconcilableSyncer, and one marked as not must build a syncer with no
// reconcile method, so hasReconcile can't disagree with the syncers.
type SyncerEntry =
  | {
      reconciles: true;
      create: (found: SourceProvider, now: () => Date) => ReconcilableSyncer | null;
    }
  | {
      reconciles: false;
      create: (found: SourceProvider, now: () => Date) => (Syncer & { reconcile?: never }) | null;
    };

// the syncer for each source type, and whether it reconciles
const SYNCERS: Record<SourceType, SyncerEntry> = {
  [SourceType.TASKS]: {
    reconciles: true,
    create: ({ provider }, now) => (provider.tasks ? new TaskSyncer(provider.tasks, now) : null),
  },
  [SourceType.EVENTS]: {
    reconciles: false,
    create: ({ provider }, now) =>
      provider.calendars ? new EventSyncer(provider.calendars, now) : null,
  },
  [SourceType.VERSION_CONTROL]: { reconciles: false, create: () => null },
};

/**
 * Whether sources of this type have a reconcile pass, so the scheduler asks only those for one.
 */
export function hasReconcile(sourceType: SourceType): boolean {
  return SYNCERS[sourceType].reconciles;
}

// how a run ended, to add to what its tally counted
type RunEnd = Partial<SyncRunResult> & Pick<SyncRunResult, 'outcome'>;

const ABORTED: RunEnd = { outcome: SyncRunOutcome.ABORTED };

const skip = (skipReason: SyncSkipReason): RunEnd => ({
  outcome: SyncRunOutcome.SKIPPED,
  skipReason,
});

/**
 * Initial or incremental sync of one tasks or events source, by its stored cursor.
 *
 * 0. An already aborted signal ends the run before anything is read, and a source with a run in
 *    flight is skipped (startRun).
 * 1. Load the source and its integration; skip when either is off, the integration needs
 *    re-authentication, or the provider's retry time has not passed.
 * 2. Read the stored cursor; an unreadable one is treated as null, which starts an initial sync.
 * 3. Get auth and start the source type's syncer, then per page: check the signal, pull, check
 *    the signal again (an aborted run discards the page it was waiting on), then apply the page
 *    and save its cursor in one transaction. A page the syncer declines to apply ends the run.
 *    The last page of an initial pass also sets initialSyncCompletedAt; the syncer's cursor
 *    after it is already incremental. A run that reaches the page cap without the syncer
 *    finishing fails, keeping the pages it committed.
 * 4. Record the outcome on the source: success clears the error and failure count; a failure
 *    stores the error, and a rate limit its retry time. Rejected credentials also move the
 *    integration to needs_reauth. A run whose signal was aborted records nothing, even when
 *    something then failed: the failure was cut short by the abort, and a real one recurs.
 *
 * Never throws for a failed run: the result says how it ended, and so does the source. An
 * unknown source id throws NotFoundError, and a closed workspace WorkspaceClosedError.
 */
export function runSource(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  options: RunOptions = {},
): Promise<SyncRunResult> {
  const run = new RunTally(sourceId);
  return startRun(ws, run, options, async (signal) => {
    // 1. nothing runs for a source that is off, or for an integration that is off or rejected
    const found = sourceProvider(ws, sourceId);
    if (typeof found === 'string') return skip(found);
    const { target } = found;
    const syncer = SYNCERS[target.sourceType].create(found, ws.now);
    if (!syncer) return skip(SyncSkipReason.UNSUPPORTED);

    // 2.
    const cursor = parseCursor(syncer, target);
    run.mode =
      cursor === null || target.initialSyncCompletedAt === null
        ? SyncMode.INITIAL
        : SyncMode.INCREMENTAL;

    // 3.
    try {
      const maxPages = options.maxPages ?? MAX_PAGES_PER_RUN;
      await pullPages(ws, target, syncer, cursor, run, maxPages, signal);
    } catch (error) {
      // whatever failed after an abort was cut short by it; report the abort, record nothing
      if (signal.aborted) return ABORTED;
      return recordFailure(ws, sourceId, target, error);
    }

    if (signal.aborted) return ABORTED;
    // 4. success
    recordSyncOutcome(ws, sourceId, { ok: true, at: ws.now() });
    return { outcome: SyncRunOutcome.COMPLETED };
  });
}

/**
 * The reconcile pass of one source, for a type whose pages cannot see everything that changed
 * (tasks: what reconcileTasks finds). The pass is the syncer's (ReconcilableSyncer.reconcile),
 * run as a sync is.
 *
 * 0-1. As runSource: an aborted signal, a run in flight, or a source or integration that is off,
 *    needs re-authentication or is rate limited ends it early. So does a source whose type has
 *    no reconcile, or whose initial sync has not finished: before the first full pass, every
 *    item the provider reports would look new.
 * 2. Get auth and let the syncer do the pass's reads. An abort before they finish writes nothing.
 * 3. Apply the pass's writes in one transaction, then report it as one page.
 * 4. Record the outcome as runSource does; success also sets lastReconciledAt.
 *
 * Never throws for a failed run, and an aborted one records nothing, as with runSource.
 */
export function reconcileSource(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  options: Pick<RunOptions, 'signal'> = {},
): Promise<SyncRunResult> {
  const run = new RunTally(sourceId, SyncMode.RECONCILE);
  return startRun(ws, run, options, async (signal) => {
    // 1.
    const found = sourceProvider(ws, sourceId);
    if (typeof found === 'string') return skip(found);
    const { target } = found;
    const entry = SYNCERS[target.sourceType];
    const syncer = entry.reconciles ? entry.create(found, ws.now) : null;
    if (!syncer) return skip(SyncSkipReason.UNSUPPORTED);
    if (target.initialSyncCompletedAt === null) return skip(SyncSkipReason.INITIAL_SYNC_PENDING);

    // 2-3.
    try {
      await reconcile(ws, target, syncer, run, signal);
    } catch (error) {
      if (signal.aborted) return ABORTED;
      return recordFailure(ws, sourceId, target, error);
    }

    if (signal.aborted) return ABORTED;
    // 4. success
    const at = ws.now();
    recordSyncOutcome(ws, sourceId, { ok: true, at });
    markReconciled(ws, sourceId, at);
    return { outcome: SyncRunOutcome.COMPLETED };
  });
}

/**
 * Step 0 of a run or a reconcile pass, then the rest of it (`work`) as the source's one job, and its
 * line in the log however it ends.
 *
 * The job's key is what keeps a source to one run at a time: a second one is skipped, not joined or
 * queued. A cancelled run holds the key until it has settled, so nothing starts beside it. `work`
 * gets a signal that aborts with the caller's, or with the job's when the workspace closes.
 */
async function startRun(
  ws: Pick<ProviderAccess, 'jobs' | 'logger'>,
  run: RunTally,
  { signal: asked }: Pick<RunOptions, 'signal'>,
  work: (signal: AbortSignal) => Promise<RunEnd>,
): Promise<SyncRunResult> {
  const startedAt = Date.now();
  const finish = (end: RunEnd): SyncRunResult => {
    const done = { ...run.result(), ...end, durationMs: Date.now() - startedAt };
    logRun(ws.logger, done);
    return done;
  };

  // an aborted run does no work at all: no reads, no auth, no pull
  if (asked?.aborted) return finish(ABORTED);
  const key = `sync:${run.sourceId}`;
  if (ws.jobs.isRunning(key)) return finish(skip(SyncSkipReason.ALREADY_RUNNING));
  return ws.jobs.shared(key, async (stopping) =>
    finish(await work(asked ? AbortSignal.any([asked, stopping]) : stopping)),
  );
}

// 3. the page loop; returns early, with everything so far committed, when the signal aborts
async function pullPages(
  ws: ProviderAccess,
  target: SyncTarget,
  syncer: Syncer,
  cursor: SyncCursor | null,
  run: RunTally,
  maxPages: number,
  signal: AbortSignal,
): Promise<void> {
  const { sourceId } = run;
  const auth = await getAuth(ws, target.integrationId, { signal });
  if (signal.aborted) return;
  // writes nothing: every write of the run is in sync.apply, below
  const sync = await syncer.start(ws, { sourceId, target, auth, cursor, signal });

  let current = sync.cursor;
  let done = false;
  do {
    // the pages so far are committed, so the next run resumes after them
    if (run.pages >= maxPages) throw new SyncPageLimitError(maxPages);
    if (signal.aborted) return;
    // Auth is read for each page, not once for the run: a long run (a first sync) outlasts an
    // OAuth access token, and the page after it expired got a 401, which asks the user to sign
    // in again though the refresh token is fine. getAuth refreshes a token about to expire.
    const pageAuth = run.pages === 0 ? auth : await getAuth(ws, target.integrationId, { signal });
    if (signal.aborted) return;
    const page = await sync.pull(current, pageAuth);
    // the page arrived after an abort: discard it, so nothing is written after the abort
    if (signal.aborted) return;

    const completesInitial = run.mode === SyncMode.INITIAL && page.done;
    // the write's own transaction becomes a savepoint inside this one, so the page and its
    // cursor commit together or not at all
    const summary = ws.db.transaction((tx) => {
      const inTx = { ...ws, db: tx };
      const summary = sync.apply(inTx, page);
      if (summary === null) return null;
      saveCursor(inTx, sourceId, page.nextCursor, {
        ...(completesInitial && { initialSyncCompletedAt: ws.now() }),
      });
      return summary;
    });
    // the syncer declined the page: stop, leaving the stored cursor to the next run
    if (summary === null) return;
    run.addPage(summary, page.skipped);
    announcePage(ws, run, summary);

    done = page.done;
    current = page.nextCursor;
  } while (!done);
}

// 2-3. returns early, having written nothing, when the signal aborts before the write
async function reconcile(
  ws: ProviderAccess,
  target: SyncTarget,
  syncer: ReconcilableSyncer,
  run: RunTally,
  signal: AbortSignal,
): Promise<void> {
  const { sourceId } = run;
  const auth = await getAuth(ws, target.integrationId, { signal });
  if (signal.aborted) return;
  // 2. reads only
  const pass = await syncer.reconcile(ws, { sourceId, target, auth, signal });
  if (pass === null || signal.aborted) return;

  // 3.
  const summary = ws.db.transaction((tx) => pass.apply({ ...ws, db: tx }));
  run.addPage(summary, pass.skipped);
  announcePage(ws, run, summary);
}

// tells the workspace's listeners a page of the run has committed, with what it wrote
function announcePage(
  ws: Pick<ProviderAccess, 'changes'>,
  run: RunTally,
  summary: SyncSummary,
): void {
  ws.changes.emit({
    area: 'sync',
    type: 'progress',
    sourceId: run.sourceId,
    phase: run.mode!,
    pages: run.pages,
    summary,
    itemsApplied: run.itemsApplied,
  });
}

// the stored cursor, validated with the syncer's schema; one that does not parse, e.g. written
// by an older version, is null, which starts a fresh initial sync
function parseCursor(syncer: Syncer, target: SyncTarget): SyncCursor | null {
  const stored = syncer.cursorSchema.safeParse(target.cursor);
  return stored.success ? stored.data : null;
}

// stores the failure on the source, and says how the run ended
function recordFailure(
  ws: Pick<ProviderAccess, 'db' | 'changes'>,
  sourceId: ExternalSourceId,
  target: SyncTarget,
  caught: unknown,
): RunEnd {
  const error = caught instanceof Error ? caught : new Error(String(caught));

  if (error instanceof RateLimitError) {
    // the retry time is the wait, so a rate limit does not also count toward backoff
    recordSyncOutcome(ws, sourceId, {
      ok: false,
      error: error.message,
      countsAsFailure: false,
      retryAt: error.retryAt,
    });
    return { outcome: SyncRunOutcome.RATE_LIMITED, error, retryAt: error.retryAt };
  }

  recordSyncOutcome(ws, sourceId, { ok: false, error: error.message, countsAsFailure: true });
  // rejected credentials stop every source of the integration until a reconnect
  if (error instanceof IntegrationAuthError) markNeedsReauth(ws, target.integrationId);
  return { outcome: SyncRunOutcome.FAILED, error };
}

// One line per run. Counts, ids and error class names only: never titles, descriptions,
// credentials or headers, and no error messages, which can quote a provider's response.
function logRun(logger: Logger, result: SyncRunResult): void {
  const fields = [
    `source=${result.sourceId}`,
    `mode=${result.mode ?? 'none'}`,
    `pages=${result.pages}`,
    `inserted=${result.inserted}`,
    `updated=${result.updated}`,
    `removed=${result.removed}`,
    `skipped=${result.skipped}`,
    `durationMs=${result.durationMs}`,
    `outcome=${result.outcome}`,
    ...(result.skipReason ? [`reason=${result.skipReason}`] : []),
    ...(result.error ? [`error=${result.error.name}`] : []),
    ...(result.retryAt ? [`retryAt=${result.retryAt.toISOString()}`] : []),
  ];
  const line = `Sync run ${fields.join(' ')}`;
  if (result.outcome === SyncRunOutcome.FAILED || result.outcome === SyncRunOutcome.RATE_LIMITED) {
    logger.warn(line);
  } else {
    logger.info(line);
  }
}

// the counts a run builds up page by page
class RunTally {
  pages = 0;
  private inserted = 0;
  private updated = 0;
  private removed = 0;
  private skipped = 0;
  private readonly changed = new Set<SyncEntityType>();

  constructor(
    readonly sourceId: ExternalSourceId,
    // set once the run knows it; null for one that ended before
    public mode: SyncMode | null = null,
  ) {}

  get itemsApplied(): number {
    return this.inserted + this.updated + this.removed;
  }

  addPage(summary: SyncSummary, skipped: number): void {
    this.pages += 1;
    this.inserted += summary.inserted;
    this.updated += summary.updated;
    this.removed += summary.removed;
    this.skipped += skipped;
    summary.changed.forEach((type) => this.changed.add(type));
  }

  result(): Omit<SyncRunResult, 'outcome' | 'durationMs'> {
    return {
      sourceId: this.sourceId,
      mode: this.mode,
      pages: this.pages,
      inserted: this.inserted,
      updated: this.updated,
      removed: this.removed,
      skipped: this.skipped,
      changed: [...this.changed],
    };
  }
}
