// Sync tuning: when a source runs and how far it reads. Durations are in milliseconds. Page sizes,
// timeouts and back-off for the providers are in integrations/constants.ts.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

// how often an enabled source runs an incremental sync while the workspace is open
export const INCREMENTAL_INTERVAL_MS = 5 * MINUTE;
// how often Linear's reconcile pass looks for reassigned, trashed and deleted issues
export const RECONCILE_INTERVAL_MS = 30 * MINUTE;
// focus and resume trigger a sync only if the last run finished longer ago than this
export const MIN_TRIGGER_GAP_MS = 60 * SECOND;

// a run that pulls this many pages without the provider reaching the end is stopped as a failure,
// so a provider that never says done cannot hold a run open forever; at 50 items a page this is
// 50,000 items, well past any one user's assigned work
export const MAX_PAGES_PER_RUN = 1000;

// closed issues are mirrored for this long, then settled and no longer checked
export const CLOSED_ISSUE_WINDOW_MS = 30 * DAY;
// events are mirrored from this far back, with no forward limit
export const EVENT_HISTORY_WINDOW_MS = 30 * DAY;
// subtracted from the stored incremental cursor; upserts are idempotent so re-reads are harmless
export const CURSOR_OVERLAP_MS = 60 * SECOND;
