// Sync tuning, in one place. Durations are in milliseconds.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

// how often an enabled source runs an incremental sync while the workspace is open
export const INCREMENTAL_INTERVAL_MS = 5 * MINUTE;
// how often Linear's reconcile pass looks for reassigned, trashed and deleted issues
export const RECONCILE_INTERVAL_MS = 30 * MINUTE;
// focus and resume trigger a sync only if the last run finished longer ago than this
export const MIN_TRIGGER_GAP_MS = 60 * SECOND;

// items requested per page
export const PAGE_SIZE = 50;
// events requested per page from Google Calendar, as the provider reference's request shape has it;
// events are small and come with no nested items, so a page is still a short transaction
export const EVENTS_PAGE_SIZE = 250;
// ids per lookup request in the reconcile pass
export const LOOKUP_BATCH_SIZE = 100;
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

// failures back off exponentially from the first value, doubling up to the cap
export const BACKOFF_INITIAL_MS = 1 * MINUTE;
export const BACKOFF_MAX_MS = 30 * MINUTE;

export const HTTP_TIMEOUT_MS = 30 * SECOND;
// how long a disconnect waits on the provider to revoke a grant; best effort
export const REVOKE_TIMEOUT_MS = 5 * SECOND;
export const OAUTH_CALLBACK_TIMEOUT_MS = 5 * MINUTE;
// once the browser's callback brought the code, how long its Finishing page waits for the app to
// say how the sign-in ended before it is told "not completed"
export const OAUTH_OUTCOME_TIMEOUT_MS = 60 * SECOND;
// how long the loopback listener stays up once the outcome is known, for a page that hasn't asked
export const OAUTH_OUTCOME_LINGER_MS = 10 * SECOND;
// refresh an OAuth access token when it is this close to expiry
export const TOKEN_REFRESH_MARGIN_MS = 60 * SECOND;
