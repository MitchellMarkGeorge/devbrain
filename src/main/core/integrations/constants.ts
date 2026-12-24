// Tuning for talking to providers: page sizes, timeouts and back-off. Durations are in
// milliseconds. When and how much sync reads is in sync/constants.ts.

const SECOND = 1000;
const MINUTE = 60 * SECOND;

// items requested per page
export const PAGE_SIZE = 50;
// events requested per page from Google Calendar, as the provider reference's request shape has it;
// events are small and come with no nested items, so a page is still a short transaction
export const EVENTS_PAGE_SIZE = 250;
// ids per lookup request in the reconcile pass
export const LOOKUP_BATCH_SIZE = 100;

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
