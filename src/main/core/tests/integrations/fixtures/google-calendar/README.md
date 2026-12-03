# Google Calendar fixtures

Every fixture here but `recorded/` is **hand-written**, from the request shapes in the design's provider reference ("Provider reference" → Google Calendar) and memory of the Calendar API v3 resources. None was recorded: there was no Google account or network access when they were written. Names, emails, ids and links are made up.

| File                                | What it is                                                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `calendar-list.json`                | Response to `GET users/me/calendarList`: the primary calendar, a shared one with a user-given name, a holiday calendar |
| `primary-calendar.json`             | Response to `GET users/me/calendarList/primary`                                                                        |
| `userinfo.json`                     | Response to the OpenID Connect userinfo endpoint for a token granted `openid` only                                     |
| `events-page.json`                  | The wrapper of an `events.list` response, with no items; tests fill in items and a page or sync token                  |
| `event-timed.json`                  | A timed event with an HTML description, a location and an event colour                                                 |
| `event-all-day.json`                | A two-day all-day event, with a plain-text description                                                                 |
| `event-recurring-series.json`       | A weekly series with its `recurrence` lines and attendees                                                              |
| `event-cancelled-instance.json`     | One cancelled occurrence of that series, as the minimal entry Google sends                                             |
| `event-modified-instance.json`      | One moved occurrence of that series, with `recurringEventId` and `originalStartTime`                                   |
| `event-declined.json`               | An invitation the account declined                                                                                     |
| `event-meet-link.json`              | An event with a Meet link and conference entry points, which the account answered "maybe" to                           |
| `event-cancelled.json`              | A cancelled (deleted) event, as the minimal entry Google sends                                                         |
| `error-sync-token-expired.json`     | Body of the 410 sent when a sync token is no longer valid                                                              |
| `error-rate-limited.json`           | Body of a 403 rate limit                                                                                               |
| `error-forbidden.json`              | Body of a 403 that is neither a rate limit nor a missing scope                                                         |
| `error-insufficient-scope.json`     | Body of the 403 for a token without the scope the call needs: `insufficientPermissions`, and the ErrorInfo's reason    |
| `token-granted.json`                | A token response granting every scope asked for, out of order, with `userinfo.email` from an earlier grant             |
| `token-events-unticked.json`        | A token response after the user unticked the events permission (`calendar.events.readonly`) on the consent screen      |
| `token-calendar-list-unticked.json` | A token response after the user unticked the calendar list permission (`calendar.calendarlist.readonly`)               |

## Where the field names live

Every field name, value and parameter is in one place under `src/main/core/integrations/providers/google-calendar/`, so a correction is a change there and to these fixtures: query parameters and URLs in `requests.ts`, response shapes and values (the cancelled marker, the video entry point, rate-limit reasons, the event colour palette) in `schema.ts`, the OAuth endpoints and scopes in `index.ts`.

## Confirmed against Google's reference

Checked on 9 October 2026 against the Calendar API v3 reference pages for [`events.list`](https://developers.google.com/workspace/calendar/api/v3/reference/events/list), [`events.instances`](https://developers.google.com/workspace/calendar/api/v3/reference/events/instances) and the [event resource](https://developers.google.com/workspace/calendar/api/v3/reference/events). The fixtures still are not recorded responses, but their shapes match these pages.

- **The cancelled marker.** `status: "cancelled"` means one of two things:
  - A cancelled exception of a series that is still running: only `id`, `recurringEventId` and `originalStartTime` are guaranteed. Google asks clients to keep these for the lifetime of the series, which `external_event_exceptions` does.
  - Any other cancelled event is a deletion, and only `id` is guaranteed.

  On the organizer's calendar a deleted event may still carry its details. The source reads every cancelled entry with the minimal stub schema, so both cases work.

- **Instances.** `recurringEventId` is the series' `id`. `originalStartTime` uses `date` or `dateTime` as `start` does, and identifies an occurrence even after it was moved.
- **`recurrence`** holds RRULE, EXRULE, RDATE and EXDATE lines, never DTSTART or DTEND. It is set on series only.
- **`start.timeZone`** is required on a recurring event and is the zone the recurrence expands in: the series zone kept in link metadata. `end` is exclusive, so an all-day event's `end.date` is the day after it ends.
- **`description`** can contain HTML. Event `id`s use base32hex (`a-v`, `0-9`), so they never contain the `:` that joins calendar and event ids.
- **Attendees.**
  - `responseStatus` is one of `needsAction`, `declined`, `tentative` or `accepted`.
  - `self` marks the attendee entry of the calendar this copy of the event is on: the account itself on its primary calendar, the shared calendar on any other.
- **Meeting links.** There is a `hangoutLink`, and at most one `conferenceData.entryPoints[]` entry of type `video`, with an http(s) URI.
- **`eventType`** is one of `default`, `birthday`, `focusTime`, `fromGmail`, `outOfOffice` or `workingLocation`. The `eventTypes` request filter takes the same values, and with it unset Google returns every type. The source asks for `default`, `focusTime`, `outOfOffice` and `fromGmail`.
- **The request.** `singleEvents`, `showDeleted`, `maxResults` (default 250, at most 2500), `timeMin`, `syncToken` and `pageToken` are all valid parameters.
  - `syncToken` cannot be combined with `timeMin`, `timeMax`, `updatedMin`, `orderBy`, `q`, `iCalUID` or the extended-property filters.
  - Every other parameter must stay the same as on the pass that issued the token.
  - `showDeleted` must not be false alongside a sync token.
- **`timeMin`** on `events.list` is an _exclusive_ lower bound on an event's end time. On `events.instances` it is inclusive. Milliseconds are ignored.
- **Paging.**
  - `nextPageToken` comes on every page but the last, and `nextSyncToken` on the last only, including after a full pass restricted by `timeMin`.
  - A page may hold fewer items than `maxResults`, even none, while more remain. The source decides that a pass ended by `nextPageToken` alone.
- **An expired sync token** is a 410 with reason `fullSyncRequired` (domain `calendar`). The client clears its state for that calendar and does a full sync. A 410 also answers `updatedMin` too far back and deleting an already deleted event; the source sends neither.
- **Errors** carry `error.code`, `error.message` and `error.errors[]` with `domain`, `reason` and `message` (from the API's errors guide).
  - A rate limit is reason `rateLimitExceeded`, as a 403 or a 429 (the two are handled the same), or `userRateLimitExceeded` as a 403. Google's advice is exponential backoff.
  - A rate limit may or may not carry `Retry-After`. The client waits that many seconds when it does, and `BACKOFF_INITIAL_MS` when it does not.
  - A 401 (`authError`) means the access token is expired or invalid: refresh it, and if that fails, reconnect.
  - A 403 for a token without the scope the call needs (the user unticked a permission on the consent screen) carries `errors[].reason` `insufficientPermissions` and, in newer responses, a `google.rpc.ErrorInfo` in `details` with reason `ACCESS_TOKEN_SCOPE_INSUFFICIENT`. Only signing in again fixes it, so it is handled as rejected credentials (needs reconnecting). Connecting checks the token response's `scope` for both calendar scopes first.
  - A 403 `quotaExceeded` ("Calendar usage limits exceeded") is an abuse limit, not a rate limit; it is handled as a plain API error.
  - A 404 (`notFound`) answers a calendar the account can no longer read. A 500 (`backendError`) is retried with backoff.
- **The response's top-level `timeZone`** is the calendar's zone, used when an event names none.
- **`updated`** does not change when reminders change, which DevBrain does not mirror.

## From memory, to confirm

- Whether these scopes are classed as sensitive and so need app verification, and whether refresh tokens expire after 7 days while the consent screen is in testing status.
- Whether `updated` changes when the user answers an invitation. If it does not, a changed `response` would be skipped by the unchanged check.
- That a 410 can also answer an expired page token. The source treats any 410 as "walk this calendar again".
- The event colour palette for `colorId` 1–11, from the colors endpoint. Note that `eventLabelId`, which supersedes `colorId`, is not read yet; see the follow-ups doc.
- That the userinfo endpoint (`https://openidconnect.googleapis.com/v1/userinfo`) answers a token granted `openid` alone with `sub` and no other claims, and answers a token without `openid` with a 401. The account id is that `sub`.
- That `calendarList/primary` returns the account's email as `id`. It is used as the account's label, since no `email` claim is requested.
- That HTML descriptions use `<b>`, `<i>`, `<u>`, `<br>`, `<a>` and `<ul>`/`<ol>`, and that API-written descriptions are plain text with newlines.

## Still to check on a live account

The "Done when" check for feature 16b is for the maintainer: connect a real calendar and confirm it mirrors correctly, including one weekly series with a moved and a cancelled occurrence. Recording real responses into this folder at the same time would replace the hand-written fixtures and settle what is left above.

## Recorded

`recorded/` holds responses from the live API (Dec 2026), with the account's email, the calendar's
id and the events' ids replaced and each `htmlLink` made from the new ids; everything else is as
Google sent it, but that the later files (from `series-zone-change`) keep only the items of their
own test series and have a placeholder sync token.

| File                             | What it is                                                                                                                                                                                                                                                |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `series-time-change-before.json` | A full `events.list` page: a weekly series at 10:30 Toronto time with a retitled, a moved and a longer occurrence and a cancelled one                                                                                                                     |
| `series-time-change-after.json`  | The incremental page after the series moved to 11:00 (a full listing was the same): the series, and each old exception cancelled under its old id without `recurringEventId` or `originalStartTime`                                                       |
| `series-split-before.json`       | A weekly series at 10:30 Toronto time with a retitled and a cancelled occurrence on each side of Dec 29                                                                                                                                                   |
| `series-split-after.json`        | The incremental page after "This and following" from Dec 29 in the web app: the old series ending before it with its earlier exceptions, the new series (its id `…_R20261229T153000`, a form sync never reads) and the later exceptions re-parented to it |
| `series-shortened-before.json`   | A full listing with a weekly series at 9:00 with a retitled, a cancelled and a later retitled occurrence (and the split series above)                                                                                                                     |
| `series-shortened-after.json`    | The incremental page after its repeat was set to end on Dec 29: the earlier exceptions kept, the later override cancelled without `recurringEventId` or `originalStartTime`                                                                               |
| `series-zone-change-*.json`      | Tuesdays 10:00 Toronto with a retitled and a deleted occurrence, then moved to Vancouver at 07:00, the same instants: every exception kept, sent again with its series                                                                                    |
| `series-start-later-*.json`      | Tuesdays 15:00 from Dec 8 with Dec 8 and Dec 22 retitled, then starting Dec 15: Dec 8's override discarded, Dec 22's kept                                                                                                                                 |
| `series-every-other-week-*.json` | Weekly at 17:00 with two retitled and two deleted occurrences, then every other week: those on the dates it keeps kept, the others discarded                                                                                                              |
| `series-no-repeat-*.json`        | Thursdays 9:00 with a retitled, a deleted and a moved occurrence, then "Does not repeat": every exception discarded                                                                                                                                       |
| `series-split-time-*.json`       | Mondays 9:00 with exceptions on both sides of Dec 28, then "This and following" from Dec 28 at 10:00 in the web app: the later exceptions discarded, the new series under an id of its own                                                                |
| `series-split-day-*.json`        | Mondays 12:00, then "This and following" from Dec 28 moved to Tuesday Dec 29 in the web app: the same                                                                                                                                                     |
| `series-split-all-day-*.json`    | All-day Mondays, then renamed with "This and following" from Dec 28 in the web app: the old series ending with `UNTIL=20261227`, the new one `…_R20261228`, the later exceptions re-parented to it and retitled                                           |
