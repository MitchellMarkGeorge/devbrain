import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { ExternalSourceId, IntegrationId } from '@common/ids';
import { externalSources } from '@main/db/schema/integrations';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { createDb, testScope, type TestScope } from '../utils';
import { FakeCipher } from '../__mocks__/fake-cipher';
import { createFakeProvider, FAKE_API_KEY, FakeProvider } from './fake-provider';
import { reconcileSource, runSource, type RunOptions } from '../../sync/run';
import { readSyncTarget, recordSyncOutcome, saveCursor } from '../../sync/state';
import { backoffDelay, SyncScheduler } from '../../sync/scheduler';
import { SyncRunOutcome, SyncRunResult, SyncSkipReason, SyncStatusChange } from '../../sync/types';
import {
  INCREMENTAL_INTERVAL_MS,
  MIN_TRIGGER_GAP_MS,
  RECONCILE_INTERVAL_MS,
} from '../../sync/constants';
import { Provider } from '../../integrations/providers/provider';
import { ProviderRegistry } from '../../integrations/providers/registry';
import {
  AuthType,
  Provider as ProviderId,
  SourceType,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import { ExternalTask } from '../../integrations/types';
import {
  connectWithApiKey,
  disconnect,
  listIntegrations,
  markNeedsReauth,
  type ProviderAccess,
  reconnect as reconnectIntegration,
  setIntegrationEnabled,
  setSourceEnabled,
} from '../../integrations';

// the runs themselves, which most tests here replace with FakeRuns
vi.mock(import('../../sync/run'), { spy: true });

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const START = new Date('2026-10-09T12:00:00Z');

interface RunCall {
  sourceId: ExternalSourceId;
  pass: 'run' | 'reconcile';
  // minutes since START, on the fake clock
  at: number;
  signal: AbortSignal | undefined;
}

/**
 * Stands in for runSource and reconcileSource. Each run takes `durationMs` on the fake clock and
 * records its outcome on the source through the real recordSyncOutcome, as a real one
 * does, so the scheduler reads real failure counts, retry times and whether a first sync finished.
 */
class FakeRuns {
  readonly calls: RunCall[] = [];
  durationMs = 0;
  outcome: SyncRunOutcome = SyncRunOutcome.COMPLETED;
  retryAt: Date | null = null;
  // set if two runs of one source ever overlap
  overlapped = false;
  private readonly inFlight = new Set<ExternalSourceId>();

  async runSource(
    ws: ProviderAccess,
    sourceId: ExternalSourceId,
    options: RunOptions = {},
  ): Promise<SyncRunResult> {
    this.calls.push({ sourceId, pass: 'run', at: minutesSinceStart(), signal: options.signal });
    if (this.inFlight.has(sourceId)) this.overlapped = true;
    this.inFlight.add(sourceId);
    try {
      if (this.durationMs > 0) await new Promise((resolve) => setTimeout(resolve, this.durationMs));
      if (options.signal?.aborted) return result(sourceId, SyncRunOutcome.ABORTED);
      switch (this.outcome) {
        case SyncRunOutcome.COMPLETED:
          // a source's first completed run is its full pass
          if (!readSyncTarget(ws.db, sourceId).initialSyncCompletedAt) {
            saveCursor(ws, sourceId, {}, { initialSyncCompletedAt: new Date() });
          }
          recordSyncOutcome(ws, sourceId, { ok: true, at: new Date() });
          break;
        case SyncRunOutcome.FAILED:
          recordSyncOutcome(ws, sourceId, {
            ok: false,
            error: 'down',
            countsAsFailure: true,
          });
          break;
        case SyncRunOutcome.RATE_LIMITED:
          recordSyncOutcome(ws, sourceId, {
            ok: false,
            error: 'slow down',
            countsAsFailure: false,
            retryAt: this.retryAt!,
          });
          break;
      }
      return result(sourceId, this.outcome);
    } finally {
      this.inFlight.delete(sourceId);
    }
  }

  async reconcileSource(
    _ws: ProviderAccess,
    sourceId: ExternalSourceId,
    options: RunOptions = {},
  ): Promise<SyncRunResult> {
    this.calls.push({
      sourceId,
      pass: 'reconcile',
      at: minutesSinceStart(),
      signal: options.signal,
    });
    return result(sourceId, SyncRunOutcome.COMPLETED);
  }

  runs(sourceId: ExternalSourceId = linearSourceId): RunCall[] {
    return this.calls.filter((call) => call.sourceId === sourceId && call.pass === 'run');
  }

  reconciles(sourceId: ExternalSourceId = linearSourceId): RunCall[] {
    return this.calls.filter((call) => call.sourceId === sourceId && call.pass === 'reconcile');
  }
}

function result(sourceId: ExternalSourceId, outcome: SyncRunOutcome): SyncRunResult {
  return {
    sourceId,
    outcome,
    mode: null,
    pages: 0,
    inserted: 0,
    updated: 0,
    removed: 0,
    skipped: 0,
    changed: [],
    durationMs: 0,
  };
}

function minutesSinceStart(): number {
  return (Date.now() - START.getTime()) / MINUTE;
}

// a second provider, so a test has two integrations: one connected with its source off
function createFakeCalendarProvider(): Provider {
  return {
    id: ProviderId.GOOGLE_CALENDAR,
    supports: [SourceType.EVENTS],
    authMethods: [AuthType.API_KEY],
    async getAccount() {
      return { accountId: 'google-1', label: 'ada@example.com', userId: 'google-1' };
    },
  };
}

let db: BetterSQLite3Database;
let provider: FakeProvider;
let registry: ProviderRegistry;
let ws: TestScope;
let fake: FakeRuns;
let scheduler: SyncScheduler;
let logger: ReturnType<typeof quietLogger>;
let linearId: IntegrationId;
let linearSourceId: ExternalSourceId;
let calendarId: IntegrationId;
let calendarSourceId: ExternalSourceId;

beforeEach(async () => {
  vi.useFakeTimers({ now: START });
  db = createDb();
  provider = createFakeProvider();
  registry = new Map<ProviderId, Provider>([
    [provider.id, provider],
    [ProviderId.GOOGLE_CALENDAR, createFakeCalendarProvider()],
  ]);
  logger = quietLogger();
  ws = testScope(db, {
    integrations: { providers: registry, cipher: new FakeCipher() },
    logger,
  });
  // connected before the scheduler exists, so neither connect starts a run
  const linear = await connectWithApiKey(ws, ProviderId.LINEAR, FAKE_API_KEY);
  linearId = linear.id;
  linearSourceId = linear.sources[0].id;
  const calendar = await connectWithApiKey(ws, ProviderId.GOOGLE_CALENDAR, 'key', {
    enableSources: [],
  });
  calendarId = calendar.id;
  calendarSourceId = calendar.sources[0].id;

  fake = new FakeRuns();
  vi.mocked(runSource).mockImplementation((...args) => fake.runSource(...args));
  vi.mocked(reconcileSource).mockImplementation((...args) => fake.reconcileSource(...args));
  scheduler = new SyncScheduler({ ws });
});

afterEach(async () => {
  // a run still in flight settles once its fake time passes
  const stopping = stopAndSettle();
  await vi.runAllTimersAsync();
  await stopping;
  vi.useRealTimers();
});

function quietLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

// starts the scheduler and lets the workspace-open pass run
async function start() {
  scheduler.start();
  await vi.advanceTimersByTimeAsync(0);
}

// what closing the workspace does: stops the scheduler, and waits for the runs, which are jobs
function stopAndSettle(): Promise<void> {
  scheduler.stop();
  return ws.jobs.shutdown();
}

// hears how each run ended, as the change tracker does; returns the function that unsubscribes
function onStatus(listener: (change: SyncStatusChange) => void): () => void {
  return ws.changes.add((change) => {
    if (change.area === 'sync' && change.type === 'status_changed') listener(change);
  });
}

function source(sourceId: ExternalSourceId = linearSourceId) {
  return db.select().from(externalSources).where(eq(externalSources.id, sourceId)).get()!;
}

describe('SyncScheduler — start', () => {
  it('runs each enabled source once, with the reconcile pass; a disabled source never runs', async () => {
    await start();

    expect(fake.runs()).toHaveLength(1);
    expect(fake.reconciles()).toHaveLength(1);
    expect(fake.runs(calendarSourceId)).toEqual([]);

    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);
    expect(fake.runs(calendarSourceId)).toEqual([]);
    expect(fake.reconciles(calendarSourceId)).toEqual([]);
  });

  // a status UI shows "Syncing…" from this: until it, nothing said a run was under way
  it('says a run started, once for each, with the source already running', async () => {
    const started: boolean[] = [];
    ws.changes.add((change) => {
      if (change.area !== 'sync' || change.type !== 'run_started') return;
      const { sourceId } = change;
      started.push(scheduler.getStatus().find((s) => s.sourceId === sourceId)!.running);
    });

    await start();
    expect(started).toEqual([true]);

    await scheduler.syncNow(linearSourceId);
    expect(started).toEqual([true, true]);
  });

  it('a source of a disabled integration does not run', async () => {
    setIntegrationEnabled(ws, linearId, false);
    await start();

    expect(fake.calls).toEqual([]);
  });

  it('runs nothing until the next turn of the event loop, so a stop straight after start sends nothing', async () => {
    const read = vi.spyOn(db, 'select');
    scheduler.start();
    await stopAndSettle();
    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);

    expect(fake.calls).toEqual([]);
    // the pass was cancelled before it began, not just stopped before it ran anything
    expect(read).not.toHaveBeenCalled();
  });

  it("a listener added after the caller's own awaits still sees a first run that fails at once", async () => {
    // the run fails without waiting on anything, as with credentials that fail to decrypt
    fake.outcome = SyncRunOutcome.FAILED;
    scheduler.start();

    // the caller carries on through awaits that need no I/O before it subscribes, e.g. reading the
    // integration list; without the deferral the failure is reported during these and missed
    listIntegrations(ws.db);
    for (let step = 0; step < 20; step++) await Promise.resolve();
    const outcomes: boolean[] = [];
    onStatus((change) => outcomes.push(change.ok));

    await vi.advanceTimersByTimeAsync(0);
    expect(fake.runs()).toHaveLength(1);
    expect(outcomes).toEqual([false]);
  });

  it('a second start while started does nothing', async () => {
    await start();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.runs()).toHaveLength(1);
  });

  it('triggers before start do nothing', async () => {
    await scheduler.trigger('manual');

    expect(fake.calls).toEqual([]);
  });
});

describe('SyncScheduler — listing failures', () => {
  // Nothing catches a throw from the pass at start or a tick, and the one at start runs from a
  // timer. Each is logged and skipped instead, and the next tick retries.
  it('logs a failure to list the sources at start, and the first tick syncs as usual', async () => {
    // listing is the pass's first read
    vi.spyOn(db, 'select').mockImplementationOnce(() => {
      throw new Error('disk I/O error');
    });

    await start();
    expect(fake.calls).toEqual([]);
    expect(logger.error).toHaveBeenCalledWith('Listing sources to sync threw error=Error');

    await vi.advanceTimersByTimeAsync(INCREMENTAL_INTERVAL_MS);
    expect(fake.runs().map((call) => call.at)).toEqual([5]);
  });

  it('logs a failure to list the sources on a tick, and the next tick syncs as usual', async () => {
    await start();
    // listing is the pass's first read
    vi.spyOn(db, 'select').mockImplementationOnce(() => {
      throw new Error('disk I/O error');
    });

    await vi.advanceTimersByTimeAsync(INCREMENTAL_INTERVAL_MS);
    expect(fake.runs().map((call) => call.at)).toEqual([0]);
    expect(logger.error).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(INCREMENTAL_INTERVAL_MS);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 10]);
  });
});

describe('SyncScheduler — intervals', () => {
  it('runs an incremental sync every 5 minutes and reconciles every 30', async () => {
    await start();

    await vi.advanceTimersByTimeAsync(INCREMENTAL_INTERVAL_MS - 1);
    expect(fake.runs()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5]);
    expect(fake.reconciles()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS - INCREMENTAL_INTERVAL_MS);
    // one run per 5-minute mark; the 30-minute one also reconciles, without a second run
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5, 10, 15, 20, 25, 30]);
    expect(fake.reconciles().map((call) => call.at)).toEqual([0, 30]);

    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);
    expect(fake.reconciles().map((call) => call.at)).toEqual([0, 30, 60]);
  });

  // an NTP correction, or a manual change: every wait was measured from a time now in the future
  it('goes on syncing on each tick, and on focus, after the system clock is set back', async () => {
    await start();
    expect(fake.runs()).toHaveLength(1);

    vi.setSystemTime(new Date(START.getTime() - 120 * MINUTE));
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    await scheduler.trigger('focus');
    expect(fake.runs()).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(3 * INCREMENTAL_INTERVAL_MS);
    expect(fake.runs()).toHaveLength(5);
  });

  it('a tick while the source is running starts no second run', async () => {
    fake.durationMs = 7 * MINUTE;
    await start();

    await vi.advanceTimersByTimeAsync(INCREMENTAL_INTERVAL_MS);
    expect(fake.runs()).toHaveLength(1);
    expect(fake.overlapped).toBe(false);
  });
});

describe('SyncScheduler — triggers', () => {
  it('two focus triggers within 60 seconds cause one run', async () => {
    await start();
    // past the gap after the open pass, and short of the first tick
    await vi.advanceTimersByTimeAsync(2 * MINUTE);

    await scheduler.trigger('focus');
    await vi.advanceTimersByTimeAsync(30 * SECOND);
    await scheduler.trigger('focus');

    expect(fake.runs().map((call) => call.at)).toEqual([0, 2]);
    // an incremental run; only the open pass reconciled
    expect(fake.reconciles()).toHaveLength(1);
  });

  it('focus and resume share the gap, measured from when the last run finished', async () => {
    fake.durationMs = 2 * MINUTE;
    await start();
    await vi.advanceTimersByTimeAsync(2 * MINUTE + 30 * SECOND);

    // the open pass started at 0 but finished at 2 minutes, 30 seconds ago
    await scheduler.trigger('resume');
    expect(fake.runs()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(MIN_TRIGGER_GAP_MS);
    scheduler.trigger('resume');
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.runs()).toHaveLength(2);
  });

  it('a manual sync always runs, inside the gap, and includes the reconcile pass', async () => {
    await start();

    await scheduler.syncNow();

    expect(fake.runs().map((call) => call.at)).toEqual([0, 0]);
    expect(fake.reconciles()).toHaveLength(2);
  });

  it('a manual sync of one source runs only that source', async () => {
    setSourceEnabled(ws, calendarSourceId, true);
    await start();

    await scheduler.syncNow(calendarSourceId);

    expect(fake.runs(calendarSourceId)).toHaveLength(2);
    expect(fake.runs()).toHaveLength(1);
  });

  it('never asks a source without a reconcile pass for one', async () => {
    setSourceEnabled(ws, calendarSourceId, true);
    await start();

    // Sync now, a changed calendar selection after the first sync, and the reconcile tick
    await scheduler.syncNow(calendarSourceId);
    await scheduler.trigger('connected', calendarSourceId);
    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);

    expect(fake.runs(calendarSourceId).length).toBeGreaterThan(3);
    expect(fake.reconciles(calendarSourceId)).toEqual([]);
    // the tasks source still reconciles: at start and on the tick
    expect(fake.reconciles().map((call) => call.at)).toEqual([0, 30]);
  });

  it('triggers during a run cause exactly one follow-up run', async () => {
    fake.durationMs = 10 * SECOND;
    await start();
    expect(fake.runs()).toHaveLength(1);

    const triggers = [
      scheduler.syncNow(),
      scheduler.trigger('connected', linearSourceId),
      scheduler.syncNow(),
    ];
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    expect(fake.runs()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    await Promise.all(triggers);

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(fake.runs()).toHaveLength(2);
    expect(fake.overlapped).toBe(false);
    // the follow-up reconciles, because a manual sync asked for it
    expect(fake.reconciles()).toHaveLength(2);
  });

  it('connecting a source while started syncs it at once, without reconciling its first sync', async () => {
    await start();

    setSourceEnabled(ws, calendarSourceId, true);
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.runs(calendarSourceId)).toHaveLength(1);
    expect(fake.reconciles(calendarSourceId)).toHaveLength(0);
  });

  it('a source switched back on after its first sync resumes with the reconcile pass', async () => {
    await start();
    setSourceEnabled(ws, linearSourceId, false);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);

    setSourceEnabled(ws, linearSourceId, true);
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.runs().map((call) => call.at)).toEqual([0, 2]);
    expect(fake.reconciles().map((call) => call.at)).toEqual([0, 2]);
  });

  it('switching a source off aborts its run', async () => {
    fake.durationMs = MINUTE;
    await start();
    const [run] = fake.runs();

    setSourceEnabled(ws, linearSourceId, false);

    expect(run.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(MINUTE);
    // an aborted run records nothing
    expect(source().lastSyncedAt).toBeNull();
  });

  it('a source switched off and straight back on syncs again once the aborted run settles', async () => {
    fake.durationMs = MINUTE;
    await start();

    setSourceEnabled(ws, linearSourceId, false);
    setSourceEnabled(ws, linearSourceId, true);
    expect(fake.runs()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(fake.runs()).toHaveLength(2);
    expect(fake.overlapped).toBe(false);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(source().lastSyncedAt).not.toBeNull();
  });

  it('disabling the integration aborts its runs, and needs_reauth stops scheduling them', async () => {
    fake.durationMs = MINUTE;
    await start();
    const [run] = fake.runs();

    markNeedsReauth(ws, linearId);
    expect(run.signal?.aborted).toBe(true);

    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);
    await scheduler.trigger('focus');
    expect(fake.runs()).toHaveLength(1);
  });
});

describe('SyncScheduler — backoff', () => {
  it('waits 1 minute after a failure, doubling to a 30-minute cap', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((failures) => backoffDelay(failures) / MINUTE)).toEqual([
      0, 1, 2, 4, 8, 16, 30, 30,
    ]);
  });

  it('skips interval ticks while failures in a row say wait', async () => {
    fake.outcome = SyncRunOutcome.FAILED;
    await start();

    await vi.advanceTimersByTimeAsync(80 * MINUTE);

    // waits of 1, 2 and 4 minutes fit inside a tick; then 8, 16 and 30 skip ticks
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5, 10, 15, 25, 45, 75]);
    expect(source().consecutiveFailures).toBe(7);
  });

  it('backoff applies to focus too', async () => {
    fake.outcome = SyncRunOutcome.FAILED;
    await start();
    await vi.advanceTimersByTimeAsync(15 * MINUTE);
    // four failures: the next run waits 8 minutes from 15
    expect(source().consecutiveFailures).toBe(4);

    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    await scheduler.trigger('focus');
    expect(fake.runs()).toHaveLength(4);
  });

  it('a manual sync ignores the backoff and restarts it', async () => {
    fake.outcome = SyncRunOutcome.FAILED;
    await start();
    await vi.advanceTimersByTimeAsync(16 * MINUTE);
    expect(source().consecutiveFailures).toBe(4);

    // inside the 8-minute wait
    await scheduler.syncNow();
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5, 10, 15, 16]);

    // failed again, but the wait starts over at 1 minute, so the 20-minute tick runs
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5, 10, 15, 16, 20]);

    // a success clears the count; the ticks after it run as usual
    fake.outcome = SyncRunOutcome.COMPLETED;
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5, 10, 15, 16, 20, 25, 30, 35]);
    expect(source().consecutiveFailures).toBe(0);
  });

  it('after a rate limit, no automatic run starts before the retry time', async () => {
    fake.outcome = SyncRunOutcome.RATE_LIMITED;
    fake.retryAt = new Date(START.getTime() + 12 * MINUTE);
    await start();
    fake.outcome = SyncRunOutcome.COMPLETED;

    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    await scheduler.trigger('focus');
    expect(fake.runs().map((call) => call.at)).toEqual([0]);
    // a rate limit is not a failure, so no backoff follows it
    expect(source().consecutiveFailures).toBe(0);

    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 15]);
  });

  it('leaves a manual sync during a rate limit to the run, which skips it', async () => {
    fake.outcome = SyncRunOutcome.RATE_LIMITED;
    fake.retryAt = new Date(START.getTime() + 12 * MINUTE);
    await start();

    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    await scheduler.syncNow();

    // The scheduler asks for the run; the fake one has no gate. The real one skips it before
    // the retry time (runs.test.ts, "stores retryAt on a rate limit and does not pull again
    // before it").
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5]);
  });
});

describe('SyncScheduler — reconnect', () => {
  function reconnect(id: IntegrationId, apiKey = FAKE_API_KEY) {
    return reconnectIntegration(ws, id, { type: AuthType.API_KEY, apiKey });
  }

  it('runs each enabled source of the integration once, at once, with the reconcile pass', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    markNeedsReauth(ws, linearId);

    await reconnect(linearId);
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.runs().map((call) => call.at)).toEqual([0, 2]);
    expect(fake.reconciles().map((call) => call.at)).toEqual([0, 2]);
    // no follow-up: the next run is the 5-minute tick
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 2]);
  });

  it("runs neither a disabled source nor another integration's", async () => {
    await start();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    markNeedsReauth(ws, calendarId);

    await reconnect(calendarId, 'key');
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.runs(calendarSourceId)).toHaveLength(0);
    expect(fake.runs()).toHaveLength(1);
  });

  it('ignores the backoff and restarts it', async () => {
    fake.outcome = SyncRunOutcome.FAILED;
    await start();
    await vi.advanceTimersByTimeAsync(16 * MINUTE);
    expect(source().consecutiveFailures).toBe(4);
    markNeedsReauth(ws, linearId);

    // inside the 8-minute wait
    await reconnect(linearId);
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5, 10, 15, 16]);

    // failed again, but the wait starts over at 1 minute, so the 20-minute tick runs
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 5, 10, 15, 16, 20]);
  });

  it("waits for the provider's retry time", async () => {
    fake.outcome = SyncRunOutcome.RATE_LIMITED;
    fake.retryAt = new Date(START.getTime() + 12 * MINUTE);
    await start();
    fake.outcome = SyncRunOutcome.COMPLETED;
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    markNeedsReauth(ws, linearId);

    await reconnect(linearId);
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.runs().map((call) => call.at)).toEqual([0]);

    // the first tick after the retry time runs it
    await vi.advanceTimersByTimeAsync(13 * MINUTE);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 15]);
  });

  it('enabling a disabled integration runs each source it switches on once', async () => {
    await start();
    setIntegrationEnabled(ws, linearId, false);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);

    setIntegrationEnabled(ws, linearId, true);
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.runs().map((call) => call.at)).toEqual([0, 2]);
    expect(fake.reconciles().map((call) => call.at)).toEqual([0, 2]);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(fake.runs().map((call) => call.at)).toEqual([0, 2]);
    expect(fake.overlapped).toBe(false);
  });
});

describe('SyncScheduler — status and progress', () => {
  it('getStatus lists every source with whether it is running', async () => {
    fake.durationMs = MINUTE;
    await start();

    const status = scheduler.getStatus();
    expect(status).toEqual([
      expect.objectContaining({
        sourceId: linearSourceId,
        integrationId: linearId,
        provider: ProviderId.LINEAR,
        sourceType: SourceType.TASKS,
        enabled: true,
        running: true,
        lastSyncedAt: null,
      }),
      expect.objectContaining({ sourceId: calendarSourceId, enabled: false, running: false }),
    ]);

    await vi.advanceTimersByTimeAsync(MINUTE);
    const [linear] = scheduler.getStatus();
    expect(linear.running).toBe(false);
    expect(linear.lastSyncedAt).toEqual(new Date(START.getTime() + MINUTE));
  });

  it("a listener receives each run's recorded outcome, and nothing once unsubscribed", async () => {
    const listener = vi.fn();
    const unsubscribe = onStatus(listener);
    await start();

    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith({
      area: 'sync',
      type: 'status_changed',
      integrationId: linearId,
      sourceId: linearSourceId,
      ok: true,
      lastSyncedAt: START,
      retryAt: null,
    });

    unsubscribe();
    await scheduler.syncNow(linearSourceId);
    expect(fake.runs()).toHaveLength(2);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('a status listener that throws fails neither the run nor the other listeners', async () => {
    onStatus(() => {
      throw new Error('listener failed');
    });
    const listener = vi.fn();
    onStatus(listener);
    await start();

    expect(listener).toHaveBeenCalledOnce();
    expect(source().lastSyncedAt).toEqual(START);
    // the run went on to its reconcile pass
    expect(fake.reconciles()).toHaveLength(1);
  });
});

describe('SyncScheduler — stop', () => {
  it('resolves only once the run in flight has settled, and leaves no timers', async () => {
    fake.durationMs = 10 * SECOND;
    await start();
    const [run] = fake.runs();

    let stopped = false;
    const stopping = stopAndSettle().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(run.signal?.aborted).toBe(true);
    expect(stopped).toBe(false);

    await vi.advanceTimersByTimeAsync(5 * SECOND);
    await stopping;
    expect(stopped).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('nothing runs or is listened to after stop', async () => {
    await start();
    await stopAndSettle();

    setSourceEnabled(ws, calendarSourceId, true);
    await scheduler.syncNow();
    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);

    expect(fake.runs()).toHaveLength(1);
    expect(fake.runs(calendarSourceId)).toEqual([]);
  });

  it('can be started again after a stop', async () => {
    await start();
    scheduler.stop();
    await start();

    expect(fake.runs()).toHaveLength(2);
  });
});

describe('SyncScheduler — one run at a time', () => {
  it('says a run started once for a run and its follow-up', async () => {
    fake.durationMs = 10 * SECOND;
    const started = vi.fn();
    ws.changes.add((change) => {
      if (change.area === 'sync' && change.type === 'run_started') started(change);
    });
    await start();

    scheduler.syncNow(linearSourceId);
    await vi.advanceTimersByTimeAsync(20 * SECOND);

    expect(fake.runs()).toHaveLength(2);
    expect(started).toHaveBeenCalledExactlyOnceWith({
      area: 'sync',
      type: 'run_started',
      sourceId: linearSourceId,
    });
  });

  it('the follow-up reconciles if any trigger asked for it, and not otherwise', async () => {
    fake.durationMs = 10 * SECOND;
    await start();
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    // the open pass
    expect(fake.reconciles()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    scheduler.trigger('focus');
    await vi.advanceTimersByTimeAsync(SECOND);
    // under way for a second; the gap is measured from the run before
    scheduler.trigger('focus');
    await vi.advanceTimersByTimeAsync(30 * SECOND);
    expect(fake.runs()).toHaveLength(3);
    expect(fake.reconciles()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(MINUTE);
    scheduler.trigger('focus');
    await vi.advanceTimersByTimeAsync(SECOND);
    scheduler.syncNow(linearSourceId);
    // asks for no reconcile, and doesn't take back the one asked for
    scheduler.trigger('focus');
    // short of the first tick
    await vi.advanceTimersByTimeAsync(30 * SECOND);
    expect(fake.runs()).toHaveLength(5);
    expect(fake.reconciles()).toHaveLength(2);
    expect(fake.overlapped).toBe(false);
  });

  it('switching a source off drops the follow-up asked for during its run', async () => {
    fake.durationMs = 10 * SECOND;
    await start();
    scheduler.syncNow(linearSourceId);

    setSourceEnabled(ws, linearSourceId, false);
    await vi.advanceTimersByTimeAsync(MINUTE);

    expect(fake.runs()).toHaveLength(1);
  });

  // the job waiting its turn isn't cancelled with the one under way: the scheduler keeps it from
  // starting
  it('a source switched off, on and off again syncs no more; on once more, it syncs once', async () => {
    fake.durationMs = 10 * SECOND;
    await start();

    setSourceEnabled(ws, linearSourceId, false);
    setSourceEnabled(ws, linearSourceId, true);
    setSourceEnabled(ws, linearSourceId, false);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(fake.runs()).toHaveLength(1);

    setSourceEnabled(ws, linearSourceId, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.runs()).toHaveLength(2);
    setSourceEnabled(ws, linearSourceId, false);
    setSourceEnabled(ws, linearSourceId, true);
    setSourceEnabled(ws, linearSourceId, false);
    setSourceEnabled(ws, linearSourceId, true);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(fake.runs()).toHaveLength(3);
    expect(fake.overlapped).toBe(false);
  });

  it('a run started again after a stop waits for the stopped one to settle', async () => {
    fake.durationMs = 10 * SECOND;
    await start();
    scheduler.stop();
    await start();
    expect(fake.runs()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10 * SECOND);
    expect(fake.runs()).toHaveLength(2);
    expect(fake.overlapped).toBe(false);
  });

  it('closing drops a run waiting its turn', async () => {
    fake.durationMs = 10 * SECOND;
    await start();
    setSourceEnabled(ws, linearSourceId, false);
    setSourceEnabled(ws, linearSourceId, true);

    const closing = stopAndSettle();
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    await closing;

    expect(fake.runs()).toHaveLength(1);
  });
});

describe('SyncScheduler — disconnect', () => {
  it("aborts the integration's runs, and its sources never run again", async () => {
    fake.durationMs = MINUTE;
    await start();
    const [run] = fake.runs();

    await disconnect(ws, linearId, { keepLocalCopies: true });

    expect(run.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(fake.overlapped).toBe(false);

    // not even when asked for by id
    await scheduler.syncNow(linearSourceId);
    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);
    expect(fake.runs()).toHaveLength(1);
  });

  it("leaves other integrations' sources running", async () => {
    setSourceEnabled(ws, calendarSourceId, true);
    await start();

    await disconnect(ws, linearId, { keepLocalCopies: false });
    await vi.advanceTimersByTimeAsync(INCREMENTAL_INTERVAL_MS);

    expect(fake.runs(calendarSourceId).length).toBeGreaterThan(1);
  });
});

describe('SyncScheduler — with real runs', () => {
  let workspacePath: string;

  beforeEach(async () => {
    workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-sync-scheduler-'));
    vi.mocked(runSource).mockReset();
    vi.mocked(reconcileSource).mockReset();
  });

  afterEach(async () => {
    await fs.rm(workspacePath, { recursive: true, force: true });
  });

  it('a stop during a pull writes nothing after it resolves and leaves no timers', async () => {
    provider.tasks.script({ tasks: [issue()], delayMs: 10 * SECOND });
    await start();
    expect(provider.tasks.pulls).toHaveLength(1);

    const stopping = stopAndSettle();
    // the provider answers after the stop: its page is discarded
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    await stopping;

    expect(vi.getTimerCount()).toBe(0);
    expect(db.select().from(tasksTable).all()).toEqual([]);
    expect(source()).toMatchObject({
      cursor: null,
      lastSyncedAt: null,
      lastError: null,
      consecutiveFailures: 0,
    });

    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);
    expect(provider.tasks.pulls).toHaveLength(1);
  });

  // the run's own job key and the scheduler's bookkeeping agree: a follow-up, and a run after an
  // aborted one, start once the run before has let go of the key, so neither is skipped
  it('a trigger during a run gets a follow-up that syncs, not one skipped as already running', async () => {
    provider.tasks.script({ tasks: [issue()], delayMs: 10 * SECOND }, { tasks: [] });
    provider.tasks.assigned = [];
    provider.tasks.respondToLookup = () => ({});
    await start();

    const followUp = scheduler.syncNow(linearSourceId);
    expect(provider.tasks.pulls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    await followUp;

    expect(provider.tasks.pulls).toHaveLength(2);
    const lines = logger.info.mock.calls.map(([line]) => String(line));
    // the run and the follow-up, each with its reconcile pass (the follow-up is a manual sync)
    expect(lines.map((line) => /outcome=\w+/.exec(line)![0])).toEqual(
      Array(4).fill('outcome=completed'),
    );
  });

  it('a source switched off and on mid-run syncs again once the aborted run settles', async () => {
    provider.tasks.script({ tasks: [issue()], delayMs: 10 * SECOND }, { tasks: [issue()] });
    await start();

    setSourceEnabled(ws, linearSourceId, false);
    setSourceEnabled(ws, linearSourceId, true);
    await vi.advanceTimersByTimeAsync(10 * SECOND);

    expect(provider.tasks.pulls).toHaveLength(2);
    expect(db.select().from(tasksTable).all()).toHaveLength(1);
    const lines = logger.info.mock.calls.map(([line]) => String(line));
    expect(lines.map((line) => /outcome=\w+/.exec(line)![0])).toEqual([
      'outcome=aborted',
      'outcome=completed',
    ]);
  });

  it('a run waiting its turn whose source is off when it starts is stopped by the gate', async () => {
    provider.tasks.script({ tasks: [issue()], delayMs: 10 * SECOND }, { tasks: [issue()] });
    await start();

    // asked for by id once its source is off, behind the run that switching it off aborted
    setSourceEnabled(ws, linearSourceId, false);
    const asked = scheduler.syncNow(linearSourceId);
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    await asked;

    expect(provider.tasks.pulls).toHaveLength(1);
    expect(db.select().from(tasksTable).all()).toEqual([]);
    const lines = logger.info.mock.calls.map(([line]) => String(line));
    expect(lines.map((line) => /outcome=.*/.exec(line)![0])).toEqual([
      'outcome=aborted',
      'outcome=skipped reason=source_disabled',
    ]);
  });

  it("refuses a run called for directly while the scheduler's is under way", async () => {
    provider.tasks.script({ tasks: [issue()], delayMs: 10 * SECOND });
    await start();

    const skipped = { outcome: SyncRunOutcome.SKIPPED, skipReason: SyncSkipReason.ALREADY_RUNNING };
    expect(await runSource(ws, linearSourceId)).toMatchObject(skipped);
    expect(await reconcileSource(ws, linearSourceId)).toMatchObject(skipped);
    expect(provider.tasks.pulls).toHaveLength(1);

    // aborted, it holds its source until it has settled
    setSourceEnabled(ws, linearSourceId, false);
    expect(await runSource(ws, linearSourceId)).toMatchObject(skipped);
  });

  it('logs a run that throws once, by its error class', async () => {
    await start();
    logger.error.mockClear();
    db.delete(externalSources).where(eq(externalSources.id, linearSourceId)).run();

    await scheduler.syncNow(linearSourceId);

    expect(logger.error.mock.calls).toEqual([
      [`Job sync:${linearSourceId} failed error=NotFoundError`],
    ]);
  });

  it('a disconnect during a pull waits for the run, and nothing is written after it', async () => {
    provider.tasks.script({ tasks: [issue()], delayMs: 10 * SECOND });
    await start();
    expect(provider.tasks.pulls).toHaveLength(1);

    const disconnecting = disconnect(ws, linearId, { keepLocalCopies: false });
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    await disconnecting;

    expect(db.select().from(tasksTable).all()).toEqual([]);
    expect(db.select().from(externalSources).all()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS);
    expect(provider.tasks.pulls).toHaveLength(1);
  });
});

function issue(): ExternalTask {
  return {
    externalId: 'issue-1',
    key: 'ENG-1',
    url: 'https://linear.app/acme/issue/ENG-1',
    title: 'Issue 1',
    description: null,
    status: TaskStatus.NOT_STARTED,
    priority: TaskPriority.LOW,
    statusLabel: 'Todo',
    priorityLabel: 'Low',
    startDate: null,
    dueDate: null,
    completedAt: null,
    createdAt: START,
    updatedAt: START,
    parentExternalId: null,
    parentKey: null,
    parentTitle: null,
    projectExternalId: null,
    assignedToViewer: true,
    hidden: false,
  };
}
