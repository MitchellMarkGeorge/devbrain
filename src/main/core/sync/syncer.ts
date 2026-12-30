import { ExternalSourceId } from '@common/ids';
import { z } from 'zod';
import { Auth } from '../integrations/auth';
import { SyncTarget } from './state';
import { SyncCursor, SyncPage, SyncSummary } from './types';
import type { SyncWrite } from './write/apply';

// The parts of a sync run that differ by source type. run.ts owns everything else: the gate (a
// source or integration that is off, needs reauth or is rate limited), the page loop, committing
// each page with its cursor in one transaction, and recording how the run ended. A Syncer is picked
// by the source's type (TaskSyncer, EventSyncer), and is the only place that knows what that type's
// cursor holds, how it asks the provider's source for each page, and which of sync's writes
// (write/apply.ts) applies it.
//
// Every write of a run happens in `apply`, inside the transaction that also saves the page's
// cursor, so a run's writes and its cursor never get out of step. `start` may read and call the
// provider, and writes nothing. A reconcile pass is the same: `reconcile` reads, and the writes it
// returns run in the run's transaction.
//
// A syncer is made for one run, over the provider's source, and holds no database: what it reads and
// writes goes through the scope each call is given. What has to outlive the run is in the cursor.

export interface Syncer {
  // how this type's cursor is stored; an unreadable one starts a fresh initial sync
  cursorSchema: z.ZodType<SyncCursor>;
  // Gets ready for one run and starts it: reads, and calls the provider where the run needs it
  // first (an events source lists its calendars). Writes nothing. Throws to fail the run.
  start(ws: SyncWrite, context: RunContext): Promise<ActiveSync>;
}

// The syncer of a type whose pages cannot see everything that changed (tasks: a reassignment or a
// deletion), which adds a reconcile pass. run.ts lists each type's syncer as one or the other, and
// that is how it knows which types reconcile; a type with a plain Syncer has no reconcile, and the
// pass is skipped as unsupported.
export interface ReconcilableSyncer extends Syncer {
  // Reads and calls the provider, writes nothing, and returns the pass's writes. Null when the
  // signal aborted before it finished reading.
  reconcile(ws: SyncWrite, context: ReconcileContext): Promise<PendingReconcile | null>;
}

// what a syncer is given to start a run
export interface RunContext {
  sourceId: ExternalSourceId;
  // the source's stored state and its integration's
  target: SyncTarget;
  auth: Auth;
  // the stored cursor, validated with the syncer's cursorSchema; null when there is none
  cursor: SyncCursor | null;
  // the run's signal, passed to every provider call so an abort cancels the request in flight
  signal?: AbortSignal;
}

// what a syncer is given for a reconcile pass
export interface ReconcileContext {
  sourceId: ExternalSourceId;
  target: SyncTarget;
  auth: Auth;
  // checked between provider calls, and passed to each so an abort cancels the request in flight
  signal?: AbortSignal;
}

// a reconcile pass that has done its reading
export interface PendingReconcile {
  // items the provider returned that could not be read, counted in the run summary
  skipped: number;
  // the pass's writes; called inside the run's transaction, which is the `db` of `ws`
  apply(ws: SyncWrite): SyncSummary;
}

// The run once started: the cursor it begins from, and how it pulls and applies each page.
// Thrown away when the run ends.
export interface ActiveSync<Page extends SyncPage = SyncPage> {
  cursor: SyncCursor | null;
  // One provider call: the page after `cursor`. `auth` is the auth to make it with, read for this
  // page: a run can outlast the access token it started with, and getAuth refreshes one about to
  // expire. Without it, the auth the run started with.
  pull(cursor: SyncCursor | null, auth?: Auth): Promise<Page>;
  // Writes the page, and anything else the run writes (an events source's calendar rows, on its
  // first page). Called inside the run's transaction, the `db` of `ws`, which then saves
  // page.nextCursor, so the page and its cursor commit together. Null writes nothing and ends the
  // run.
  apply(ws: SyncWrite, page: Page): SyncSummary | null;
}

// the summary of a page that wrote nothing
export const NOTHING_APPLIED: SyncSummary = { inserted: 0, updated: 0, removed: 0, changed: [] };

// two summaries as one: the counts added up, the changed types each once
export function combineSummaries(a: SyncSummary, b: SyncSummary): SyncSummary {
  return {
    inserted: a.inserted + b.inserted,
    updated: a.updated + b.updated,
    removed: a.removed + b.removed,
    changed: [...new Set([...a.changed, ...b.changed])],
  };
}
