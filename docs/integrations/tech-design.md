# DevBrain v1 Integrations & Sync — Tech Design

Oct 2, 2026 · @Mitchell Mark-George

## Summary

v1 mirrors Linear issues and Google Calendar events into the open workspace's SQLite database, one way and read-only. Local tasks, projects and events keep working exactly as they do today.

The design rests on six decisions:

1. **Mirror, don't proxy.** External items are stored as ordinary rows in `tasks`, `projects` and `events`, so lists, linking and search work unchanged.
2. **One side table carries external identity.** A new `external_links` table maps a local row to its remote item. A row is external if it has a link in the `synced` state.
3. **Integration and external source are separate records.** An integration is a connected account. An external source is a role (tasks, events, version control) that an integration is switched on for.
4. **Everything lives in the workspace database.** Each workspace already has its own `db.sqlite`, so per-workspace scoping needs no extra mechanism.
5. **Credentials are encrypted with Electron `safeStorage`** and never leave the main process. Linear connects through OAuth with PKCE, or with an API key. Google Calendar ships with OAuth with PKCE from day one.
6. **Sync is cursor-based polling** every 5 minutes, on window focus, on workspace open and on demand. No webhooks, because the app has no server.

The largest required change to existing code is making `tasks.dueDate` and `projects.dueDate` nullable. Linear issues and projects often have no due date.

**Scope of the current build.** Core and IPC: the data model, integrations, credentials, providers and sync in `src/main/core`, the main-process wiring core needs to run, and the typed IPC layer that exposes it to the renderer (`docs/ipc/design.md`). The UI comes later; the UI notes further down are kept as requirements for it.

## Goals and non-goals

**Goals**

- Connect a Linear account and a Google account to a workspace, and manage each connection (enable, disable, disconnect).
- Mirror Linear issues assigned to the user, with their projects and sub-issues, into the task and project lists.
- Mirror Google Calendar events from chosen calendars into the calendar.
- Show external and local items in the same views, with the source always visible.
- Keep mirrored items linkable to notes, events and tasks.
- Let the user detach an external task into a local copy, and reattach it later.
- Sync in the background without blocking the UI.

**Non-goals for v1**

- Writing back to Linear or Google (status changes, comments, new issues, RSVP).
- GitHub or any version control source. The `version_control` source type is reserved in the schema only.
- Webhooks or any hosted backend.
- Syncing workspaces that are not open.
- Mirroring Linear comments, attachments, cycles, labels or team-wide issues.
- Moving external tasks into local projects, or hiding a synced task without detaching it.
- Multiple accounts of the same provider in one workspace. The schema allows it; the UI does not.

## Current state

The facts from the codebase, before integrations, that shaped the design. Core and the IPC layer have since been built; the UI has not.

| Area              | Today                                                                                                       | Consequence for integrations                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Workspace storage | Each workspace owns a `db.sqlite` under `workspaces/<id>/`, opened by `openWorkspace`                       | Integration tables go in the workspace database. Scoping is free.                                       |
| Open workspaces   | `AppScope.open` holds one at most (`core/workspace`)                                                        | Sync runs only for the open workspace.                                                                  |
| Tasks             | `dueDate` is `NOT NULL`; statuses are NOT_STARTED, IN_PROGRESS, COMPLETED; priorities are LOW, MEDIUM, HIGH | Due date must become nullable. Linear's richer states and priorities need a mapping plus the raw label. |
| Subtasks          | `createSubtask` and `demoteTask` allow one level only                                                       | Depth guards must apply to local tasks only.                                                            |
| Task links        | One of `linkedEventId` or `linkedNoteId`; every task carries its own, a subtask included                    | Links are local-owned fields that sync must never overwrite.                                            |
| Projects          | `dueDate` is `NOT NULL`; four statuses                                                                      | Same nullability change. Linear project states map onto the four.                                       |
| Events            | `reccurrenceRule` stores RFC 5545 lines, chosen to match Google Calendar; no `archivedAt`, deletes are hard | A series maps directly. Removal needs a soft state on the link row.                                     |
| Search            | FTS5 `search_index`; services call `indexTask`, `indexEvents` and friends explicitly                        | The sync writer must index what it upserts and remove what it deletes.                                  |
| Timestamps        | `updatedAt` uses `$onUpdate(() => new Date())`                                                              | Sync must skip unchanged rows, or every poll rewrites `updatedAt`.                                      |
| Database open     | Native backup to `db.sqlite.backup` on every open; WAL is off                                               | Encrypted credentials are copied into the backup. WAL should be on before background writes start.      |
| Core dependencies | `src/main/core` does not import Electron; tests mock `electron-store`                                       | Secret storage and HTTP must be injected interfaces.                                                    |
| API and UI        | GraphQL was dropped for a custom typed IPC layer, which then exposed `ping` only                            | Integration operations and sync events are part of that layer (see **IPC** below). GraphQL is not used. |
| IDs               | Prefixed UUIDv7 (`tsk_`, `prj_`, `evt_`) via `generateId`                                                   | Add `int_`, `src_` and `xln_` prefixes.                                                                 |

**Changed in `main` since 2 October.** Keyset pagination was added in `core/shared/pagination.ts`, and every list method now returns a `Page`. Its `keyset` helper assumes non-null sort values, which matters for nullable due dates. Migrations now run to `0015`. `tests/db/pagination-indexes.test.ts` asserts the index each list query uses. The GraphQL schema file was removed.

## Concepts

Four terms carry the model.

- **Integration**: an authenticated connection between one workspace and one account on a provider. It holds credentials and account identity. It syncs nothing by itself.
- **External source**: a role an integration plays in the workspace. Types are `tasks`, `events` and `version_control`. A source can be enabled or disabled without touching the connection.
- **External item**: a task, project or event mirrored from a source. The provider owns it. DevBrain holds a read-only copy.
- **Detached item**: a former external item the user has taken ownership of. It is a local item that remembers where it came from.

The split between integration and source is what lets one GitHub connection later serve as version control but not as a task source.

| Provider        | Can serve as           | v1     |
| --------------- | ---------------------- | ------ |
| Linear          | tasks                  | tasks  |
| Google Calendar | events                 | events |
| GitHub (later)  | tasks, version_control | none   |

**Ownership rule.** Each field on a mirrored row has one owner. The provider owns content fields. DevBrain owns relationship fields. Sync overwrites the first group and never touches the second.

| Owner    | Fields                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------- |
| Provider | title, description, status, priority, start and due dates, parent, project, completed time, created time |
| DevBrain | `linkedNoteId`, `linkedEventId`, the task note, `favoritedAt`                                            |

Sync moves a note's or task's event link, and never drops or adds one. A link names an instance by
its event and original start (docs/calendar/occurrence-links.md, "Keeping refs on their occurrence"), so
when sync gives the instance to another event or start, the link goes with it (`moveRefs`), in the
page's transaction:

- A synced one-off that had moved becomes a series: its links move to the series' first occurrence.
- An override that arrived before its series is adopted by it (`adoptSeries`): its links
  move from the row and its original start to the series and the same start.
- A series loses its rule: it is its first occurrence, whose links move to its start. Google
  discards its exceptions, and the links to its other occurrences stay on the event, naming starts
  it no longer has, shown as no longer in the series (`followRuleDropped`).
- A cancelled occurrence keeps its links: the user didn't cancel it.
- A series changes in Google, or it is split ("This and following"): Google keeps each exception
  whose original start the series still has and discards the others, and sync follows it: a
  discarded override is deleted with its links kept on its occurrence (`discardOverrides`), a
  cancellation at a start the series no longer has goes and links move with a series' moved
  occurrences (`followSeriesChange`), and to a split's new series (`followSplits`)
  (docs/calendar/occurrence-links.md, "A synced series changing in Google").

The page's summary reports the notes and tasks it moved (`SyncEntityType.NOTE` and `TASK` in
`changed`), which the `ChangeTracker` sends to the renderer as it does the rest. A one-off's
original start is DevBrain's too: sync sets it when the event arrives and never changes it.

**Scoping.** Integrations, sources, links and credentials all live in the workspace database. Connecting Linear in workspace A creates nothing in workspace B. The same Linear account can be connected in both; each keeps its own tokens and cursors.

## Architecture

All integration code runs in the main process, inside `src/main/core`, as two new modules beside the existing services: `integrations` and `sync`.

&#91;embedded content: integration and sync components in the main process\]

Only the provider clients talk to the network. Writes to mirrored rows are divided by field and by link transition, not by component: sync's writes (`core/sync/write`) alone write provider-owned fields and the transitions sync decides, and a few user actions write DevBrain-owned fields or take a row out of sync (see **Who writes mirrored rows** below). The existing entity services keep writing local rows and reject edits to the provider-owned fields of synced ones. They are the public interface for managing their entities, which the IPC layer exposes as it is: they read and write the database only, call no provider and none of sync's writes. Those are called only inside `core/sync/`.

| Component              | Location                                                        | Responsibility                                                                                                                                                                                                                                                                                                                           |
| ---------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The integrations area  | `core/integrations` (`queries.ts`, `commands.ts`, `connect.ts`) | Connect, reconnect, disconnect, enable and disable, as functions over the workspace's scope. Owns the `integrations` table and which `external_sources` exist and are on, and what it connects through (`ws.integrations`: the provider registry, the OAuth client and the cipher), which nothing else reads.                            |
| The gate               | `core/integrations/gate.ts`                                     | The one way to reach a provider: `sourceProvider` (whether it may be asked now), `withSource` and `forEachSource` for a feature of a source type (`SourceParts`), and `withProvider` for one specific to a provider (`ProviderTypes`).                                                                                                   |
| Sync state             | `core/sync/state.ts`                                            | The sync state on `external_sources`: a source's cursor and how its runs went (`readSyncTarget`, `saveCursor`, `recordSyncOutcome`). Only a run writes it; recording how one ended sends sync's `status_changed`, a delta with no error text.                                                                                            |
| Credentials            | `core/integrations/credentials.ts`                              | Encrypts and decrypts tokens through an injected `SecretCipher`. Refreshes OAuth tokens (`getAuth`).                                                                                                                                                                                                                                     |
| OAuth loopback         | `core/integrations/oauth/`                                      | PKCE pair, state, temporary `127.0.0.1` listener, code exchange.                                                                                                                                                                                                                                                                         |
| Provider clients       | `core/integrations/providers/linear`, `.../google-calendar`     | HTTP, auth headers, rate limits, errors and response schemas per provider. The only code that knows a provider's wire shapes.                                                                                                                                                                                                            |
| Provider sources       | `.../linear/tasks.ts`, `.../google-calendar/calendars.ts`       | The provider in DevBrain's terms: queries in, normalised items out. No cursors, modes or run state, so they serve callers outside sync too.                                                                                                                                                                                              |
| A run                  | `core/sync/run.ts`                                              | `runSource` and `reconcileSource`: one sync or reconcile pass for one source: gate, page loop, commit each page with its cursor, record the outcome. A job per source, so a second run of one is skipped. Knows no source type beyond picking the syncer.                                                                                |
| Syncers                | `core/sync/syncer.ts`, `task-syncer.ts`, `event-syncer.ts`      | What a run does per source type: its cursor, modes and windows, and how it starts, pulls and applies a page. `EventSyncer` holds all calendar work.                                                                                                                                                                                      |
| Reconcile and reattach | `core/sync/reconcile.ts`                                        | What a tasks source's pages cannot see: the reconcile pass (`reconcileTasks`), and reattaching detached tasks (`reattachTasks`, `reattachGroups`).                                                                                                                                                                                       |
| The calendars area     | `core/calendars` (`queries.ts`, `commands.ts`)                  | Lists calendars, shows or hides one, chooses which synced ones sync. Database only.                                                                                                                                                                                                                                                      |
| Sync's writes          | `core/sync/write/`                                              | The only code that writes provider-owned fields and sync's link transitions. Upserts, removes, restores, settles, indexes for search. `apply.ts` holds the calls (`applyTaskPage`, `applyEventPage`, …), one transaction each; the other files hold what a call writes, one per kind of row, as functions taking the call's `PageWrite`. |
| `SyncScheduler`        | `core/sync/scheduler.ts`                                        | Decides when to sync: interval, focus, open, manual. One run per source at a time.                                                                                                                                                                                                                                                       |

Opening a workspace (`core/workspace/connection.ts`) builds the scope core's functions take, and `SyncScheduler` over it: an `OpenWorkspace`. Its `close()` stops the scheduler, then aborts the workspace's jobs and waits for them (sync runs, reattaches, history fetches and a sign-in, which stop, and a token refresh, which finishes), before closing SQLite.

**Who writes mirrored rows.** Ownership is by field (the ownership rule above) and by link transition. A row with a link is written by these, and only these:

| Writer                                                           | Fields and transitions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | When                           |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Sync's writes (`core/sync/write`)                                | Provider-owned fields of `synced` rows, and the link's own sync columns (`externalUpdatedAt`, `lastSyncedAt`, `settledAt`). Transitions: new link `synced`; `synced` to `removed` (a task or project is archived, an event hidden); `removed` to `synced` (restored: a task or project is unarchived); `detached` to `synced` when the user reattaches a task, or on its own when a detached project comes back into scope or a detached event is listed again; a mirrored project to `detached` or `removed` by the project lifecycle. Calendars' name, colour, zone and primary flag | Sync runs, reconcile, reattach |
| `updateTaskLinks`, `updateNote`                                  | DevBrain-owned fields of `synced` rows: a task's `linkedNoteId` and `linkedEventId`; a note's own links to a synced task or event, and the task note (on the note row). `favoritedAt` is DevBrain's too; the favorites area sets it                                                                                                                                                                                                                                                                                                                                                    | A user action                  |
| The calendars area (`setCalendarSelected`, `setCalendarVisible`) | `selected` and `visible` on synced calendars                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | A user action                  |
| `detachTask` (`core/integrations/detach.ts`)                     | `synced` to `detached` for a task and its synced subtree. The rows are untouched; from then on they are local and edited through the entity services                                                                                                                                                                                                                                                                                                                                                                                                                                   | A user action                  |
| The archive's commands (`core/archive`)                          | `archivedAt` on local and detached rows (and their notes). It rejects `synced` rows. A task's or project's restore brings back only what went to the trash with it (the rows with its own `archivedAt`), so a `removed` task or sub-issue sync trashed on its own stays there. Restoring a `removed` row clears its `archivedAt` and turns the link `detached` in the same transaction (`detachRemovedLinks`): it is the user's copy from then on, so sync no longer overwrites it when the item comes back, and Reattach hands it back. The renderer asks before such a restore       | A user action                  |
| `deleteTask`, `deleteProject`                                    | Deletes local, detached and removed rows for good, with their links (cascade). It rejects `synced` rows. Nothing is recorded for sync: a detached or removed row is the user's copy, and if the provider sends the item again it is mirrored as a new row. See [docs/deleting.md](../deleting.md)                                                                                                                                                                                                                                                                                      | A user action                  |
| `disconnect` (`applyDisconnect`)                                 | Deletes the mirrored rows nothing of the user's points at, with their links; makes kept children of deleted tasks top-level; `synced` to `detached` for every link left; deletes the integration's calendars left empty, and the cascade turns the rest into local calendars                                                                                                                                                                                                                                                                                                           | A user action                  |

Everything else that changes a synced row (an edit, a status change, a move, a subtask change, an archive) is rejected with `ExternalReadOnlyError`, by `assertEditable`. It refuses a `removed` row too: a removed task or project is in the trash, read-only until Restore detaches it, and a removed event is hidden, kept only for what links to it. A delete checks `assertNotSynced` instead, as a removed row can be deleted. Sync never writes DevBrain-owned fields, and touches a `detached` row only to reattach it.

**Provider contract.** A provider is three layers, kept as separate classes:

- **Client** (`LinearClient`, `GoogleCalendarClient`): transport. HTTP, auth headers, rate limits, errors and response schemas.
- **Source** (`LinearTaskSource`, `GoogleCalendarSource`): translation. The provider in DevBrain's terms: queries in, normalised items out. A source knows nothing of sync (no cursors, no modes, no run state) and never touches the database, so anything that needs the provider can use it.
- **Syncer** (`TaskSyncer`, `EventSyncer` in `core/sync/`): keeping DevBrain's copy current. Cursors, modes, windows and overlap, the queue of calendars, retrying a calendar whose change token expired, reconcile and calendar selection, all built on the source's calls.

Sources are stateless. The registry holds one instance per provider for the whole app, shared by every account connected to it and by calls that may interleave, so a call works only from its arguments and keeps nothing between calls: no cache, no per-account field. Progress that must outlive a call is the syncer's, in the cursor it stores. Google's calendar source, for example, is asked for one page of one named calendar; which calendars a run visits is `EventSyncer`'s.

```ts
interface Provider {
  id: 'linear' | 'google_calendar';
  supports: SourceType[]; // ['tasks'] or ['events']
  authMethods: ('oauth' | 'api_key')[];
  oauth?: OAuthConfig; // endpoints, scopes, redirect ports
  getAccount(auth: Auth): Promise<ExternalAccount>;
  tasks?: TaskSource;
  calendars?: CalendarSource;
}

interface TaskSource {
  // one page of the viewer's assigned tasks matching the query
  getAssignedTaskPage(auth: Auth, query: AssignedTasksQuery): Promise<AssignedTaskPage>;
  // ids of the viewer's open assigned tasks that are live: hidden (archived) ones left out
  listOpenAssignedTaskIds(auth: Auth): Promise<string[]>;
  // each id sorted into found (hidden ones too, flagged), gone (missing or trashed) or unreadable,
  // plus the found tasks' projects
  resolveTasks(auth: Auth, ids: string[]): Promise<TaskResolution>;
  resolveProjects(auth: Auth, ids: string[]): Promise<Resolution<ExternalProject>>;
}

interface AssignedTasksQuery {
  changedSince?: string; // only tasks changed after this
  closedSince?: string; // open tasks, plus closed ones after this
  pageToken?: string;
}

interface AssignedTaskPage {
  tasks: ExternalTask[];
  projects: ExternalProject[]; // the page's tasks' projects, each once
  trashedIds: string[]; // deleted (in the provider's trash); hidden ones are in tasks, flagged
  skipped: number;
  latestChange: string | null; // latest updatedAt or archivedAt on the page (archiving counts)
  nextPageToken: string | null;
}

interface Resolution<T> {
  found: T[];
  gone: string[];
  skipped: number; // came back but failed to validate: never gone
}

interface TaskResolution extends Resolution<ExternalTask> {
  projects: ExternalProject[];
}

interface CalendarSource {
  listCalendars(auth: Auth): Promise<ExternalCalendar[]>;
  // one page of a calendar's events: everything from `from`, or the changes since `changeToken`;
  // throws ChangeTokenExpiredError when the token is no longer accepted
  getEventPage(auth: Auth, calendarId: string, query: EventsQuery): Promise<CalendarEventPage>;
}

type EventsQuery = ({ from: string } | { changeToken: string }) & { pageToken?: string };

interface CalendarEventPage {
  events: ExternalEvent[];
  cancelledIds: string[];
  skipped: number;
  nextPageToken: string | null;
  changeToken: string | null; // last page only
}
```

"Change token" is the neutral name for Google's sync token; Google's 410 becomes `ChangeTokenExpiredError`, defined next to the contract.

`ExternalTask` already carries DevBrain's `TaskStatus` and `TaskPriority` plus the provider's raw labels. Mapping lives in each provider's `mapper.ts`, which keeps it unit-testable against fixture payloads.

**Why core stays free of Electron.** `SecretCipher`, `fetch` and `openExternal` are constructor arguments. The main process passes `safeStorage`, Electron's `net.fetch` (which honours the system proxy and certificate store) and `shell.openExternal`. Tests pass fakes, matching how `electron-store` is mocked today.

## Authentication

Google Calendar connects through OAuth 2.0 authorization code with PKCE over a loopback redirect. Linear connects the same way when the build has its client id (`LINEAR_CLIENT_ID`), and with a personal API key either way. Its OAuth application is registered from a checked-in manifest; see `docs/integrations/linear-oauth.md`.

**Provider-agnostic OAuth.** The whole flow lives in `core/integrations/oauth/` and names no provider. A provider opts in by declaring an `OAuthConfig`: authorize, token and revoke URLs, client id and optional secret, scopes, redirect ports and path, and any extra authorize parameters. Authorize, refresh and revoke are generic functions over that config. Adding OAuth to Linear, GitHub or any later integration is then configuration plus a shared contract test, with no new flow code.

**OAuth flow**

1. The renderer asks to connect a provider. The main process creates a `code_verifier`, its S256 `code_challenge` and a random `state`.
2. The main process starts an HTTP listener bound to `127.0.0.1` only.
3. `shell.openExternal` opens the provider's authorize URL in the system browser. No embedded webview, so the user's existing session and password manager work.
4. The provider redirects to `http://127.0.0.1:<port>/callback?code=...&state=...`. The listener checks `state` and answers at once with a DevBrain page, "Finishing the connection…", so the browser leaves the provider's page. A provider error (the user declined) gets "Sign-in not completed" instead, and the listener shuts down.
5. The main process exchanges the code and verifier for tokens (`authorize()` returns them with a `finish(outcome)`), then checks the granted scopes, calls `getAccount`, and stores the integration, or, for a reconnect, checks the account and writes the new credentials.
6. `connect.ts` calls `finish` with how that went: `{ ok: true }`, or a title and message from `signInFailure` for a failure the user can act on in the browser (a permission left unticked, an account already connected, another account on a reconnect) and "Sign-in not completed" for anything else. A failure inside `authorize()` (the exchange) finishes as not completed by itself.
7. The Finishing page's one script asks `<path>/status?t=<token>` for the outcome and shows it. The token is random per sign-in and only in that page; a request without it, or before the code arrived, gets a 404. It is a long poll: answered once `finish` comes, or at once if it already has, as JSON with `Cache-Control: no-store` and no CORS headers. The listener shuts down once the page has read it, 10 seconds after `finish` if the page never asks, or answers "not completed" if `finish` doesn't come within 60 seconds. Without JavaScript the page stays on "Finishing the connection…"; when its request fails, it says "Something unexpected happened" and sends the user back to the app, whose toast says how it went.
8. The listener times out after 5 minutes if no callback arrives.

The pages carry a `Content-Security-Policy` meta: no source but `data:` images and their inline styles, and on the Finishing page its one script by a per-page nonce and `connect-src 'self'`. The script writes the outcome with `textContent`, so an account's label needs no escaping. See `docs/design-system/README.md` ("Browser pages") for how they look.

|                | Linear                                                  | Google Calendar                                                                             |
| -------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| v1 method      | OAuth when the build has a client id; API key too       | OAuth                                                                                       |
| Auth header    | `Authorization: <API_KEY>`, no `Bearer`; OAuth `Bearer` | `Authorization: Bearer <token>`                                                             |
| Scopes         | `read`, comma-separated                                 | `openid`, `calendar.calendarlist.readonly` and `calendar.events.readonly`, space-separated  |
| Redirect port  | Fixed: 31817, 31818, 31819, registered on the app       | Any free port on `127.0.0.1`                                                                |
| Client secret  | None: a public client with PKCE                         | Required: the token endpoint refuses a desktop client's exchange without it, even with PKCE |
| Token lifetime | 24-hour access; 30-day refresh, rotated on refresh      | Refresh tokens always returned for installed apps                                           |

Endpoints, limits and sources for each row are in the provider reference section. The few details not yet confirmed are listed under open questions.

**API key path (Linear).** The user pastes a personal API key in settings. DevBrain validates it with a `viewer` query, then stores it like any other credential. The integration records `authType = 'api_key'` so the UI can offer "upgrade to OAuth" later without reconnecting data.

**Storage.** Credentials are serialised to JSON, encrypted with `safeStorage.encryptStringAsync`, and stored as a blob in `integrations.credentials`. The key lives in the OS keychain, so a copied `db.sqlite` or `db.sqlite.backup` is useless on another machine. If `safeStorage.isAsyncEncryptionAvailable()` resolves false, connecting is refused with a clear error. When `decryptStringAsync` reports `shouldReEncrypt` (the key was rotated), the credentials are re-encrypted and stored again.

**Refresh.** `getAuth` refreshes when the access token is within 60 seconds of expiry, as a job shared per integration (`ws.jobs.shared('refresh:<integrationId>')`), so two sync runs cannot both refresh: they share the one running, and its failure. A sync run asks for auth before each page, not once for the run, so a run that outlasts its access token (a first sync) refreshes it on the way. A failed refresh or a 401 sets the integration to `needs_reauth` and pauses its sources. Mirrored data stays visible. A caller's abort signal (a run being stopped) stops that caller waiting at once, but not the refresh, which others may be waiting on and which stores the provider's new tokens; closing the workspace waits for refreshes in flight, as for any job, before closing SQLite.

**One sign-in at a time.** The browser flow, from opening the browser until the account query has answered, is the job `connect`: a second one is refused while it runs (`Jobs.isRunning`), and `cancelConnect` cancels it. Storing what it brought back can't be cancelled. A reconnect, by either method, is the job `reconnect:<integrationId>` until its status is written, and the switches refuse the integration meanwhile.

**Boundary.** Tokens never cross IPC. The renderer sees provider, account label, status and timestamps only.

## Data model changes

Three new tables and two nullability changes, plus, from feature 16b, a calendars table and a reworked `events` table (see "Event model" below). No new columns on `tasks` or `projects`.

**New table: `integrations`**

| Column                   | Type      | Notes                                    |
| ------------------------ | --------- | ---------------------------------------- |
| `id`                     | text PK   | `int_` prefix                            |
| `provider`               | text      | `linear`, `google_calendar`              |
| `authType`               | text      | `oauth`, `api_key`                       |
| `accountId`              | text      | Provider's user id                       |
| `accountLabel`           | text      | Email or display name, shown in settings |
| `status`                 | text      | `connected`, `disabled`, `needs_reauth`  |
| `credentials`            | blob      | `safeStorage` ciphertext                 |
| `scopes`                 | text      | Granted scopes                           |
| `createdAt`, `updatedAt` | timestamp |                                          |

Unique on (`provider`, `accountId`).

**New table: `external_sources`**

| Column                             | Type      | Notes                                                             |
| ---------------------------------- | --------- | ----------------------------------------------------------------- |
| `id`                               | text PK   | `src_` prefix                                                     |
| `integrationId`                    | text FK   | Cascade on delete                                                 |
| `sourceType`                       | text      | `tasks`, `events`, `version_control`                              |
| `enabled`                          | boolean   |                                                                   |
| `config`                           | json text | Linear: none in v1. Google: none; the selection is in `calendars` |
| `cursor`                           | json text | Opaque to the run. Google keeps one sync token per calendar       |
| `initialSyncCompletedAt`           | timestamp | Null until the first full pass finishes                           |
| `lastSyncedAt`, `lastReconciledAt` | timestamp |                                                                   |
| `lastError`                        | text      | Null when the last run succeeded                                  |
| `consecutiveFailures`              | integer   | Drives backoff                                                    |

Unique on (`integrationId`, `sourceType`).

**New table: `external_links`**

| Column                                 | Type      | Notes                                                                              |
| -------------------------------------- | --------- | ---------------------------------------------------------------------------------- |
| `id`                                   | text PK   | `xln_` prefix                                                                      |
| `sourceId`                             | text FK   | Set null on delete, so detached copies survive a disconnect                        |
| `provider`                             | text      | Kept on the row so the badge survives a disconnect                                 |
| `taskId`, `projectId`, `eventId`       | text FK   | Exactly one is set. Cascade on delete. Unique each                                 |
| `externalId`                           | text      | Provider's stable id                                                               |
| `externalKey`                          | text      | Human identifier, such as `ENG-123`                                                |
| `externalUrl`                          | text      | Opens the item in the provider                                                     |
| `externalUpdatedAt`                    | timestamp | Used to skip unchanged items                                                       |
| `state`                                | text      | `synced`, `detached`, `removed`                                                    |
| `metadata`                             | json text | Raw status and priority labels, team, parent title, calendar id, attendee response |
| `lastSyncedAt`, `removedAt`, settledAt | timestamp |                                                                                    |

Unique on (`sourceId`, `externalId`). A `CHECK` enforces exactly one entity column, following the existing `one_link` pattern.

**Changes to existing tables**

| Table      | Change                                  | Why                                                                                                      |
| ---------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `tasks`    | `dueDate` becomes nullable              | Linear issues often have none. Local tasks may have none too.                                            |
| `projects` | `dueDate` becomes nullable              | Linear's target date is optional. Local projects may have none too.                                      |
| `tasks`    | `status` accepts a new value, CANCELLED | Enum change only; the column and its check constraint are unchanged.                                     |
| `tasks`    | `pullRequestUrl` is kept                | Local tasks need a URL with no integration connected. A rename to a generic `url` can follow separately. |

Due dates are optional for local items too: the create dialogs fill one in from the default due date setting, and nothing else needs one.

SQLite cannot drop `NOT NULL` in place, so drizzle-kit generates a table rebuild for each. The FTS table is separate and unaffected. `idx_tasks_status_due_date` is recreated by the rebuild.

**Read shape.** `Task`, `Project` and `Event` gain an optional `external` field, filled by a shared lookup run after each query so the keyset queries and their indexes stay untouched:

```ts
interface ExternalRef {
  provider: 'linear' | 'google_calendar';
  state: 'synced' | 'detached' | 'removed';
  key: string | null; // ENG-123
  url: string;
  statusLabel: string | null; // "In Review"
  priorityLabel: string | null; // "Urgent"
  lastSyncedAt: Date;
}
```

`TaskFilterOptions` gains `origin?: 'local' | 'external'` so views can filter either way.

**Event model (feature 16b).** The calendar view renders with FullCalendar, so events are stored as FullCalendar's event input needs them, and the adapter between the two stays thin. Migrations `0019`–`0021` make these changes: `0019` adds the tables and columns, `0020` seeds the default calendar (which every existing event moves into) and gives existing all-day events their dates, and `0021` adds the foreign keys and checks.

New table `calendars`: one per calendar events belong to.

| Column                   | Type      | Notes                                                                       |
| ------------------------ | --------- | --------------------------------------------------------------------------- |
| `id`                     | text PK   | `cal_` prefix. `cal_default` is the local calendar every event starts in    |
| `sourceId`               | text FK   | Null for a local calendar. Set null on delete                               |
| `externalId`             | text      | The provider's calendar id                                                  |
| `name`, `color`          | text      | Kept current by each sync; an event without its own colour is drawn in this |
| `timeZone`               | text      | IANA zone                                                                   |
| `isPrimary`              | boolean   | The account's own calendar, selected when the calendars are first listed    |
| `selected`               | boolean   | Synced at all. Replaces the selected calendar ids in the source's config    |
| `visible`                | boolean   | Shown in the calendar view; hiding syncs and removes nothing                |
| `createdAt`, `updatedAt` | timestamp |                                                                             |

Unique on (`sourceId`, `externalId`). Each calendar colours its events in the calendar view, read one calendar at a time.

Changes to `events`:

| Column                        | Notes                                                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `calendarId`                  | Required; defaults to `cal_default`. Cascade on delete                                                                  |
| `startDate`, `endDate`        | `YYYY-MM-DD`, end exclusive, set exactly when `allDay` is (a CHECK). What FullCalendar takes for an all-day event       |
| `startAt`, `endAt`            | A timed event's instants. Null on an all-day event (a CHECK), which is its dates alone; the range read reads it by them |
| `timeZone`                    | IANA zone. A series expands in it (`seriesRule`), so it stays at the same local time across a DST change                |
| `recurrenceRule`              | Renamed from `reccurrenceRule`. The source's RFC 5545 lines only; nothing appends to it                                 |
| `seriesId`, `originalStartAt` | A moved or edited occurrence of a series: its series (set null if the series goes) and the start it replaces (a CHECK)  |
| `status`                      | `confirmed` or `tentative`                                                                                              |
| `response`                    | The calendar's answer to an invitation; drawn dimmed when declined                                                      |
| `kind`                        | `default`, `focus_time` or `out_of_office`; drawn differently                                                           |
| `color`                       | Now an override: null means the calendar's colour                                                                       |

New table `event_exceptions` (`seriesId`, `originalStartAt`): the cancelled occurrences of a series. With the original starts of its overrides, they are what the series no longer has, which the events area reads as `exdates`; the calendar view writes them as `EXDATE` lines in FullCalendar's `rrule` ([adapter spec](../calendar/fullcalendar-adapter.md)). New table `external_event_exceptions`: cancelled occurrences of a synced series that has not arrived yet, moved to `event_exceptions` when it does.

`listEventsForCalendar` (`core/events`; `events.listForCalendar` over IPC) returns every event of the visible calendars in a range, unpaginated, with `external` and `exdates`: what the calendar view hands FullCalendar. The calendars area (`listCalendars`, `setCalendarVisible`) lists calendars and shows or hides them.

## External tasks and projects

A Linear issue becomes a `tasks` row plus an `external_links` row; its project becomes a `projects` row plus a link. Lists show both kinds together, with a provider badge and the issue key on external ones.

**What gets mirrored**

- Issues assigned to the connected user that are still open, at any age.
- Issues assigned to the user that were completed or cancelled in the last 30 days.
- The Linear project of any mirrored issue. No other projects. A provider reports the project of every issue it lists, including issues sync then takes out (archived while open, reassigned), so `upsertProjects` brings a project in, or back from `removed` or `detached`, only for an issue it keeps; a project already synced is still refreshed. A project deleted in Linear is therefore never mirrored by a first sync for its archived issues alone.

Open issues are included regardless of age because a 60-day-old open issue is still the user's work. The 30-day window from the brief applies to closed history.

**Status mapping (Linear workflow state type)**

| Linear type                | DevBrain status | Notes                           |
| -------------------------- | --------------- | ------------------------------- |
| triage, backlog, unstarted | NOT_STARTED     |                                 |
| started                    | IN_PROGRESS     |                                 |
| completed                  | COMPLETED       | `completedAt` taken from Linear |
| canceled                   | CANCELLED (new) | `completedAt` stays null        |

`TaskStatus` gains `CANCELLED = 4`. The column is an integer, so no migration is needed, and the `completed_at_consistency` check still holds because a cancelled task has no `completedAt`. The value is part of the shared enum, so local tasks can be cancelled too. Canceled tasks sort after completed ones, are hidden by the same `showCompletedTasks` setting, and are counted separately in project stats so they do not inflate progress.

The team's own state name ("In Review", "Blocked") is kept in `metadata.statusLabel` and shown on the task. The mapped value drives grouping, sorting and project stats. Mapping by state type means custom workflows need no per-team setup.

**Priority mapping**

| Linear           | DevBrain |
| ---------------- | -------- |
| Urgent, High     | HIGH     |
| Medium           | MEDIUM   |
| Low, No priority | LOW      |

The raw label is kept, so "Urgent" still displays as urgent.

**Project mapping.** Linear project states map as: backlog and planned to NOT_STARTED, started to ACTIVE, paused to ON_HOLD, completed and canceled to COMPLETED. Title, description, start date, target date and colour are mirrored.

**Project membership.** `tasks.projectId` on an external task always follows Linear. An orphan issue later added to a Linear project moves to the mirrored project on the next sync, creating it if needed. `updateProject` rejects external tasks.

**Local tasks in mirrored projects.** A local task can be created in, or moved into, a mirrored project. This covers work only the user is tracking alongside the team's issues. Such a task is local in every respect: editable, never sent to Linear, and untouched by sync. It counts in the project's stats and is marked as local in the project view.

**Project lifecycle.** A mirrored project leaves scope when it is deleted in Linear (gone), or when none of the user's synced issues belong to it any more (empty). Sync checks each where it can tell: the empty check (`retireEmptyProjects`) reads DevBrain's own rows, so it runs on the last page of every completed run's walk, once every page is applied, and at the end of each reconcile pass. Never between pages, where a project can look empty while its issues move. The gone check (`retireGoneProjects`) needs the provider's answer, so only the reconcile pass runs it, first: a gone project's synced issues move out of it, then it is retired. Deleting a project in Linear archives its issues and drops the project from them, so it is usually found empty by the run that sees its issues change, without waiting for reconcile. What happens next depends on whether it holds local or detached tasks.

- **It holds local or detached tasks: the project is detached.** Its link moves to `detached` and it becomes a normal local project: editable, no longer updated by sync, with a "Detached from Linear" badge. The user's own tasks keep their home.
- **It holds none: the project is archived.** Its link is marked `removed`. It is archived, not deleted, so notes filed under it keep their link.

**What happens to items in a detached project**

| Item in the project           | Result                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local tasks                   | Stay in the project, unchanged                                                                                                                                      |
| Detached tasks                | Stay in the project, unchanged                                                                                                                                      |
| Synced Linear issues          | Follow Linear. They move to the project Linear now reports, or become tasks with no project. They do not stay, because a synced task cannot live in a local project |
| Notes filed under the project | Stay                                                                                                                                                                |

If the same Linear project comes back into scope later, the detached project is reattached automatically instead of creating a duplicate. Provider-owned fields are refreshed and the local tasks stay in it. Automatic reattach is safe here because the detach was automatic too; projects have no manual detach in v1.

The reconcile pass checks mirrored project ids as well as issue ids, so a project deleted in Linear is noticed even if its issues were not otherwise touched.

**Subtasks.** Linear sub-issues map to `parentTaskId` at any depth. Local tasks nest at any depth too, but `createSubtask` and `demoteTask` reject external parents and children outright. If the parent issue is not mirrored (assigned to someone else), the child appears as a top-level task and the parent's key and title are kept in metadata for display. Each page is applied parents first, then children.

**Task hierarchy, local and external.** A task's kind comes from its link, not from a column on `tasks`: no link is local, `synced` is external, `detached` is local again, and `removed` is archived. A subtask is any task with `parentTaskId` set.

- Local tasks nest at any depth. `demoteTask` rejects a move under the task's own subtree, so the tree never cycles.
- Synced tasks nest at any depth, as Linear does. Only sync writes their hierarchy and other provider-owned fields. A synced task points only at a parent whose link is `synced`; otherwise it is top-level and waits in metadata until the parent arrives or is restored. That holds when the parent leaves too: `removeTasks` archives the parent and, in the same write, makes its sub-issues that stay synced top-level (a provider can remove a parent and keep its sub-issues: Linear's parent reassigned away, GitHub's parent deleted). A sub-issue removed in the same call goes to the trash under it, with the same `archivedAt`. When the parent comes back, `adoptChildren` puts the sub-issues under it again from the parent id in their metadata, though they did not change.
- The two never mix. A synced task has no local children and no local parent: `createSubtask`, `demoteTask` and `promoteSubtask` reject synced rows.
- A detached task follows the local rules from then on, with the subtree it carried over from Linear.

| Operation                        | Local                                                                  | Synced                                  | Detached      |
| -------------------------------- | ---------------------------------------------------------------------- | --------------------------------------- | ------------- |
| `createSubtask` (as parent)      | Any depth; the child starts with the parent's context, by the settings | Rejected                                | Same as local |
| `updateTask`, `updateTaskStatus` | Allowed                                                                | Rejected                                | Allowed       |
| `updateTaskProject`              | Allowed, on subtasks too                                               | Rejected; the project follows Linear    | Same as local |
| `updateTaskLinks`                | Allowed, on subtasks too                                               | Allowed, on subtasks too                | Same as local |
| `promoteSubtask`, `demoteTask`   | Allowed; never under the task's own subtree                            | Rejected                                | Same as local |
| `archiveTask`                    | Archives the task, its whole subtree and their notes                   | Rejected; detach first                  | Same as local |
| Removal by sync                  | n/a                                                                    | Archives that task only, link `removed` | Never         |

Context is each task's own. A local subtask made without a project, a link or a due date takes its parent's, each where the `tasks.subtaskInheritanceRules` setting says so (all three by default; `createSubtask` also takes them as options, null for none). A demoted task keeps its own project and link, and takes the new parent's only where it has none, by the same setting; its subtasks are left as they are. After that they are the subtask's own: `updateProject` and `updateLinks` change just that task, so a local subtree can span projects and links, as a Linear one can (and a detached one may already). A synced task carries its own: the project is Linear's for that issue (so a sub-issue can sit in a different project from its parent, and never in a local or detached one), and its note and event links are set per task. Due dates are optional for every kind.

**Read-only enforcement.** Enforced in the service layer, not only the UI.

| Operation on a `synced` task                                                                           | Result                            |
| ------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `updateTask`, `updateTaskStatus`, `updateTaskProject`, `promoteSubtask`, `demoteTask`, `createSubtask` | Throws `ExternalReadOnlyError`    |
| `updateTaskLinks` (note or event)                                                                      | Allowed. Links are DevBrain-owned |
| Attach a task note, favourite                                                                          | Allowed                           |
| `archiveTask`                                                                                          | Rejected. Detach first            |

Local and external subtasks alike carry their own links.

**Description.** Linear descriptions are Markdown and are stored as is. They render read-only. DevBrain-only syntax such as local links is never sent anywhere, which is one reason write-back is out of scope.

**Detach and reattach**

- **Detach** sets the link state to `detached`. The row becomes a normal local task: editable, archivable, skipped by sync. The badge changes to "Detached from ENG-123". Detaching a parent detaches its subtree.
- **Reattach** sets the state back to `synced` and forces a refresh of that one issue. Local edits to provider-owned fields are overwritten, after a confirmation. Links and the task note are kept.
- A detached task stays in its mirrored project and counts as a reason to keep that project.
- Reattach fails with a clear message if the issue was deleted ("because it was deleted"), archived while open ("because it was archived": see "Where an item is"), is no longer assigned to the user, or the integration is gone. A completed issue Linear archived can be reattached, as sync keeps it.

## External events

Google Calendar events are mirrored as `events` rows for the calendars the user selects, from 30 days back with no forward limit. Older history is fetched on demand, outside sync runs: reading a range that starts before what a calendar has (`events.listForCalendar`) lists the gap from Google (`timeMin` to `timeMax`, no sync token), saves it as sync saves a page, and records it in `calendars.historyLoadedFrom` (see `fetchEventHistory`, `core/sync/history.ts`).

**Event types.** Only `default`, `focusTime`, `outOfOffice` and `fromGmail` events are mirrored, through the `eventTypes` request filter. `workingLocation` (a daily all-day marker, not an event) and `birthday` (generated from contacts) are left out. The type is kept as `events.kind` so the calendar can show focus time and time off apart from meetings. A sync token belongs to the query it was issued for, so changing the list later means a full resync of every calendar.

**Why events differ from tasks.** Relevance is by time window and calendar, not by assignee. Google also provides a true incremental feed (sync tokens), so no `updatedAt` cursor or reconcile pass is needed.

**Calendar selection.** Every calendar operation that needs the provider or sync's writes happens in a sync run; the calendars area's functions only read and write the `calendars` table. Connecting stores no calendars, so a provider or a source that is never switched on makes no calendar request.

`EventSyncer` starts every run of an events source, resumed runs included, by listing the account's calendars (`CalendarSource.listCalendars`) and working out which to sync: the selected ones the account still lists, or on a source's first listing its primary calendar. A calendar a disconnect left without a source counts by the selection it kept, so connecting an account again syncs every calendar it had selected in its first run. A selected calendar the account no longer lists keeps its row and is left out. Starting writes nothing. The run's calendar work is written with its first page, in the same transaction as the page and its cursor:

1. **Clean-up.** The events of calendars the user deselected are removed by the removal rule. Their progress goes with them: `EventSyncer` keeps cursor entries only for the calendars of the run, so the page's next cursor, saved in this transaction, no longer has it, and selecting one again is a full pass that brings its events back.
2. **Listing.** The calendars are stored as rows by `applyCalendarList`: new ones inserted, name, colour, zone and primary flag kept current, selection and visibility never touched. A source's first listing selects its primary calendar; one that appears later starts unselected. The run's result has `'calendar'` in `changed` when a row changed.

The user chooses with `setCalendarSelected(ws, id, selected)`, which only flips the column and sends `selection_changed` on the workspace's changes; a local calendar always syncs and is refused. The open workspace hears it and asks the scheduler for a run of the source (the `connected` trigger): a selected calendar gets a full pass of its own, a deselected one's events go with that run's first page. Until then, a deselected calendar's events stay; so they do after a run that is skipped (the integration disabled or needing reauth) or fails before its first page (offline). A run syncs the calendars it chose when it started, so a selection changed during a run takes effect at the next one. Refreshing the picker is a sync run too. An events source stores no config.

**Field mapping**

| Google                                  | DevBrain                                             | Notes                                                                  |
| --------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------- |
| `summary`                               | `title`                                              | "(No title)" when empty                                                |
| `description`                           | `description`                                        | Google sends HTML; convert to Markdown on the way in                   |
| `start`, `end`                          | `startAt`, `endAt`, `allDay`, `startDate`, `endDate` | Date-only values set `allDay` and the dates                            |
| `start.timeZone`                        | `timeZone`                                           | Or the calendar's zone                                                 |
| `location`                              | `location`                                           |                                                                        |
| `recurrence`                            | `recurrenceRule`                                     | Lines joined with newlines, unchanged                                  |
| `recurringEventId`, `originalStartTime` | `seriesId`, `originalStartAt`                        | On a moved or edited occurrence                                        |
| `status`                                | `status`                                             | `cancelled` removes instead                                            |
| `eventType`                             | `kind`                                               | `focusTime`, `outOfOffice`; the rest `default`                         |
| `hangoutLink` or conference entry point | `meetingUrl`                                         |                                                                        |
| `colorId`                               | `color`                                              | The event's own only; without one it is drawn in the calendar's colour |
| `created`                               | `createdAt`                                          |                                                                        |
| `htmlLink`                              | `external_links.externalUrl`                         |                                                                        |
| Own attendee response                   | `response`                                           | Declined events are mirrored and shown dimmed                          |

**Recurring events.** Sync requests series, not expanded instances. One row per series keeps storage small and matches `listForCalendar`, which returns recurring rows unexpanded.

- A series is one row with its rule, exactly as Google sent it.
- A cancelled single occurrence is an `event_exceptions` row of the series.
- A modified single occurrence becomes its own row, an override, with `seriesId` and `originalStartAt`. The link's metadata records the series' external id, so an override that arrives before its series is adopted when the series does.
- A cancelled occurrence whose series is not mirrored yet is parked in `external_event_exceptions`, and moved to `event_exceptions` when the series arrives.
- What a series no longer has (its cancelled occurrences and its overrides' original starts) is read back as the series' `exdates`. Nothing edits the rule, so a series rewritten by a later sync keeps its cancelled occurrences and overrides.

**Time zones.** Timed events are stored as instants, as today. All-day events are stored as their dates (`startDate`, `endDate`), with `allDay = true` and their instants at local midnight. Recurring series also need the event's original time zone for correct expansion across daylight-saving changes; it is stored in `events.timeZone`.

**Read-only.** `updateEvent` and `deleteEvent` throw `ExternalReadOnlyError` for synced events. Linking a note or tasks to a synced event is allowed, which is the main use: meeting notes.

**Removal.** `events` has no `archivedAt` and deleting a row would null out a linked note's `linkedEventId`. So a cancelled or deleted Google event with local links is kept and its link is marked `removed`; the calendar hides it and the note can still resolve it. Without local links, the row is deleted. The note's and tasks' pills show such an event dimmed with their title struck through, and open it read-only (docs/calendar/occurrence-links.md, "Renderer"). (A local event deleted in DevBrain is different: its links are cleared.)

**Detach** is not offered for events in v1. Copying an event locally is a simple "duplicate" action instead.

## Sync engine

Sync is a pull loop in the main process: fetch a page, apply it in one SQLite transaction, save the cursor in that same transaction, repeat. A crash at any point resumes from the last committed page.

**Runs and syncers.** `runSource` and `reconcileSource` (`core/sync/run.ts`) do the parts every source shares: the gate (a source or integration that is off, needs reauth or is rate limited is skipped), the mode, one page loop, the commit of each page with its cursor, and recording the outcome. Nothing in them is specific to a type or a provider. What differs by source type is in a `Syncer`, picked from a table by the source's type and built on the provider's source:

```ts
interface Syncer {
  // how this type's cursor is stored; the syncer owns its shape
  cursorSchema: z.ZodType<SyncCursor>;
  // gets ready for one run (reads, and calls the provider where the run needs it first) and
  // starts it; writes nothing, and throws to fail the run
  start(ws: SyncWrite, context: RunContext): Promise<ActiveSync>;
  // a reconcile pass, for a type whose pages cannot see everything: reads only, and returns the
  // pass's writes for the run to apply in one transaction; absent means no reconcile
  reconcile?(ws: SyncWrite, context: ReconcileContext): Promise<PendingReconcile | null>;
}

// the run once started: the cursor it begins from, and how it pulls and applies each page
interface ActiveSync {
  cursor: SyncCursor | null;
  pull(cursor: SyncCursor | null): Promise<SyncPage>;
  // every write of the run, inside the run's transaction (the `db` of `ws`), which then saves page.nextCursor;
  // null writes nothing and ends the run
  apply(ws: SyncWrite, page: SyncPage): SyncSummary | null;
}
```

`RunContext` carries the source id, its stored target, auth and the stored cursor. Every write of a run happens in `apply`, in the transaction that saves the page's cursor, so a run's writes and its cursor never get out of step; a run that fails before its first page has written nothing. A run keeps its source's cursor and outcome in `core/sync/state.ts`. A syncer holds no database: it reads and writes through the slice of the scope (`SyncWrite`: `db` and `now`) each call is given.

A run is a job keyed `sync:<sourceId>`. While it is under way, a second run of the source is skipped (`already_running`); one that was aborted holds the key until it has settled. A run reports on the workspace's changes (`area: 'sync'`): `progress` after each committed page, and `status_changed` once its outcome is recorded.

- `TaskSyncer` owns the task cursor (`core/sync/task-cursor.ts`) and its modes: an initial walk asks the source for open tasks and those closed within the window (`closedSince`), an incremental one for tasks changed since the cursor (`changedSince`), and each page's `latestChange` becomes the next cursor, minus the overlap. It applies pages with `applyTaskPage`. Its `reconcile` hands the pass to `reconcileTasks`.
- `core/sync/reconcile.ts` holds what pages cannot see: the reconcile pass (`listOpenAssignedTaskIds`, then `resolveTasks` and `resolveProjects`) and reattach, which `core/integrations/detach.ts` calls. Reattach is not a run, so it reaches the provider through the gate (`withSource`), which checks the source and, on rejected credentials, moves the integration to `needs_reauth`, as a run's would be.
- `EventSyncer` owns the events cursor (`core/sync/event-cursor.ts`), the queue of calendars and a run's calendar work; see "Calendar selection". Which calendars a run syncs is a pure rule (`calendarsToSync`, `core/sync/calendar-selection.ts`) over the rows `readSelections` reads.

**Triggers**

| Trigger                             | Behaviour                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| Source enabled for the first time   | Initial sync starts immediately                                                       |
| Source or integration enabled again | Syncs immediately from the saved cursor; also runs the reconcile pass                 |
| Reconnect                           | Same as enabled again; also resets the backoff, and waits for a provider's retry time |
| Workspace opened                    | Sync every enabled source                                                             |
| Interval                            | Every 5 minutes while the workspace is open                                           |
| Window focus                        | Sync if the last run finished more than 60 seconds ago                                |
| System resume or network back       | Same rule as focus                                                                    |
| "Sync now"                          | Always runs; also runs the reconcile pass                                             |

Recommendation on "3 or 5 minutes": use 5. The focus trigger covers the case that matters, which is returning to the app after changing something in Linear. A shorter interval mostly adds requests while nobody is looking. The interval is a constant per source type, so it is cheap to tune later.

**Scheduler rules**

- One run per source at a time. A trigger during a run is coalesced into at most one follow-up run.
- Sources sync independently; a Google failure does not delay Linear.
- Failures back off exponentially from 1 minute to 30 minutes. A manual sync or a reconnect resets the backoff. A reconnect resets it because the failures were most likely the credentials it replaced; keeping the backoff would hold back the sync the user just asked for by fixing them.
- A 401 moves the integration to `needs_reauth` and stops scheduling it. A reconnect syncs its enabled sources at once, rather than waiting for the next interval or focus.
- A source that starts syncing again after finishing its first sync (switched back on, its integration enabled or reconnected) also runs the reconcile pass. Its incremental run picks up from the saved cursor, and that query cannot see what changed while the source was not syncing: issues reassigned away, deleted or restored from the trash. The source may have been off for days, and the 30-minute reconcile tick is shared by all sources, so without this pass those issues could stay wrong for up to 30 minutes after the user turned syncing back on. A source that has never finished a first sync gets the full initial pass instead, which sees everything, so a reconcile straight after it would only repeat that work.
- A rate-limited response waits for the provider's stated retry time before the next attempt.
- Timers stop when the workspace closes. An in-flight run is aborted through an `AbortSignal`; its uncommitted page is discarded.

**Initial sync (Linear)**

1. Query issues assigned to the viewer that are open, or closed within the last 30 days. Page size 50, ordered by `updatedAt`.
2. Each page carries the issue's project, parent id, state, priority and dates, so no follow-up request per issue is needed.
3. Apply each page: projects first, then issues in parent-before-child order.
4. After the last page, set `initialSyncCompletedAt` and store the highest `updatedAt` seen as the cursor.

The UI shows "Syncing Linear, 150 issues so far" during the first pass. Items appear page by page.

**Incremental sync (Linear)**

One query per run: issues assigned to the viewer with `updatedAt` or `archivedAt` greater than the cursor, archived ones included. It catches new assignments, edits, completions, deletions and archiving; deleting (trashing) or archiving sets `archivedAt` without changing `updatedAt`, so the `archivedAt` check is what sees them. A deleted issue comes back flagged `trashed` and is removed; an archived one comes back `hidden`, and is removed while open and kept once closed ("Where an item is"). The walk's last page then retires the projects its pages left empty. The cursor is stored with a 60-second overlap; upserts are idempotent, so re-reading a few items is harmless.

This query cannot see an issue that was reassigned away or deleted, because such an issue no longer matches the assignee filter. Nor can it see an issue restored from the trash: restoring clears `archivedAt` and leaves `updatedAt` unchanged, so nothing about the issue is newer than the cursor. Those are found by the reconcile pass below, not by querying mirrored ids on every run. An id list sent every 5 minutes would grow with the user's history.

**Watched set.** Only some links are checked for removal, which keeps the work tied to current workload. A link is watched when it is `synced`, not settled, and its task is open locally (neither completed nor cancelled):

- `detached` and `removed` links are never checked.
- A task that is closed locally is not checked, however recently it closed. The snapshot reconcile compares against holds open issues only, so every closed issue would be missing from it; checking them would mean resolving each one by id on every pass.
- A completed or cancelled issue older than 30 days is marked settled (`settledAt` on the link). It stays mirrored. Settling does not change what is checked, as a closed task is already unwatched, but it marks the task as one the mirror no longer vouches for.
- The UI must show that a task is settled, because a settled issue may since have been reassigned or deleted in Linear without DevBrain noticing.
- A settled issue that is reopened while still assigned to the user comes back through the incremental query, which clears `settledAt`.

The watched set is therefore the open assigned issues DevBrain mirrors. Issues closed in the last 30 days are mirrored (the initial sync fetches them, and the incremental query keeps them current while they stay assigned) but are not watched.

**Consequence: closed history is frozen against removal until it settles.** A closed issue that is reassigned to someone else or deleted in Linear is not noticed: incremental cannot see it (it no longer matches the assignee filter) and reconcile does not check it. Its task stays as it was last seen, closed, and settles after 30 days like any other. Changes to a closed issue that stays assigned (edits, reopening, trashing) still arrive through the incremental query. So between closing and settling, the mirror vouches for a closed task's content but not for its still being the user's or still existing. Watching closed issues too is possible (resolve the watched closed ids on each reconcile pass, at one request per 100 ids); it is an open choice, not current behaviour.

**Reconcile (Linear).** Removals are found by diffing against a snapshot of current assignments:

1. Page through the ids of open issues assigned to the viewer, requesting the `id` field only.
2. Compare with the watched links: `synced`, not settled, and open locally. Closed tasks are never compared, even those closed in the last 30 days. A watched link missing from the snapshot is a candidate. In the other direction, a snapshot id with no `synced` link (its link is `removed`, or it has none) is a returning issue, such as one restored from the trash. `detached` links are skipped either way.
3. Fetch the candidates and returning issues by id, in batches of 100, including archived issues.
4. Fetch the source's mirrored projects by id, in batches of 100, on every pass. Incremental sync queries issues only and sees a project only inside a changed issue, so this is what brings in a project renamed, given a new status or dates, or deleted while its issues stay the same.
5. Apply the result: completed or cancelled issues are updated, reassigned ones and open ones archived (hidden) are removed, ids that no longer resolve or come back trashed were deleted and are removed, and returning issues are upserted, which restores a `removed` link. Fetched projects are updated.
6. Mark closed issues past the 30-day window as settled, then retire projects: those that no longer resolve or come back trashed (`retireGoneProjects`), then those with no synced issues left (`retireEmptyProjects`, which the incremental run also does).

Cost scales with the number of open assigned issues and mirrored projects, not with everything ever mirrored. Most passes find no candidates, so after the snapshot they make one request, for the projects, and none for a source that mirrors no projects.

| Linear run  | When                                                                              | Catches                                                                                                                        |
| ----------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Incremental | Every 5 minutes, on focus                                                         | New assignments, edits, completions, deletions and archiving; projects left empty                                              |
| Reconcile   | Every 30 minutes, on workspace open, on "Sync now", when a source resumes syncing | Open issues reassigned away, deleted or archived; restored from the trash; project edits and deletions; the rest as a backstop |

The trade-off: an issue reassigned to someone else can stay in the list for up to 30 minutes, and an issue restored from the trash can take as long to reappear. "Sync now" closes the gap on demand, and so does a source resuming after being switched off or reconnected, when the gap can be much longer than 30 minutes. A project edited in Linear while its issues stay the same also shows within 30 minutes. A deleted one usually leaves with its issues, in the run that sees them archived; one deleted while its issues somehow keep it waits for the reconcile pass's gone check.

**Initial and incremental sync (Google Calendar)**

1. Per selected calendar, list events from 30 days ago onward, paging to the end. The final page returns a sync token.
2. Each later run sends only the sync token and receives changed and cancelled events since.
3. If Google answers 410 (token expired; the source throws `ChangeTokenExpiredError`), `EventSyncer` clears the calendar's token and that calendar is fully resynced, in the same pull; a second 410 in a row fails the run. Existing rows are matched by external id, so nothing is duplicated and local links survive.
4. A full pass reports no deletions, so it removes what it does not list. It records when it started (`startedAt`, kept in the cursor while it pages), and every page moves `lastSyncedAt` on the links of the events it lists, unchanged ones included, to that time or later; an event Google listed but DevBrain could not read counts as listed, so its synced copy stays. The last page then removes, by the removal rule, the calendar's synced events in the pass's window whose links are still older than the start. The times commit with each page, so a pass resumed after a restart keeps those of its earlier pages; a pass cut short (an abort, a failure, the page cap) removes nothing until a run reaches its end. A page never writes a time before the pass's start, so a clock set back meanwhile cannot make a listed event look unlisted. The window starts a day after `timeMin`, since Google reads an all-day event's days from midnight in the calendar's zone, so older events stay; an all-day event is looked at by its end date (`endsAfter`). Not covered: an event moved to before the window is removed as if deleted, and cancelled occurrences are left as recorded (see `docs/follow-ups.md`).

How a run walks the calendars: each `pull` asks the source for one page of one calendar (`getEventPage`), and the run commits it with the cursor after it, as for tasks. The cursor keeps, per calendar, its change token and, while a pass is part-way, its page token and the pass's fixed `timeMin` and start; at the top, `pending` lists the calendars the run still has to visit. `EventSyncer` lists the account's calendars at the start of the run and walks the chosen ones in turn, each to the end of its pass, and is done after the last. One page per pull, rather than a whole calendar, keeps each transaction short on the synchronous main process and lets a run cut short (often the first sync, when the app closes) resume at the page it stopped on. The cost is that a cancelled occurrence or an override of a series can arrive a page before the series, which `external_event_exceptions` covers. `EventSyncer` has the details and a worked example.

**Applying an item (`core/sync/write`)**

| Link found? | Link state                 | Action                                             |
| ----------- | -------------------------- | -------------------------------------------------- |
| No          |                            | Insert the entity and the link. Index for search.  |
| Yes         | `synced`, remote unchanged | Update `lastSyncedAt` only                         |
| Yes         | `synced`, remote changed   | Update provider-owned fields only. Re-index.       |
| Yes         | `detached`                 | Skip                                               |
| Yes         | `removed`                  | Restore: state back to `synced`, unarchive, update |

"Unchanged" is decided by comparing `externalUpdatedAt`. This keeps `updatedAt` stable, so "recently updated" sorting is not flooded every 5 minutes. `createdAt` is set from the provider's creation time.

**Where an item is**

Providers name the ways an item leaves differently: Linear archives closed issues itself and calls a deletion "delete", Trello archives a card by hand, GitHub has no archive at all. So each provider maps its own flags to four states, and sync applies one table to them, whatever the provider calls them (`keepsTask` in `core/sync/presence.ts`).

| State       | Meaning                                 | Open                  | Closed                |
| ----------- | --------------------------------------- | --------------------- | --------------------- |
| **live**    | Active, and assigned to the user        | synced                | synced                |
| **hidden**  | Put away by the provider but kept       | out: trash, `removed` | kept, as last seen    |
| **deleted** | In the provider's trash, restorable     | out: trash, `removed` | out: trash, `removed` |
| **gone**    | Permanently deleted: no longer returned | out: trash, `removed` | out: trash, `removed` |

A task no longer assigned to the user is out too, whatever its state. A hidden open item was put away on purpose: in Linear, its project was deleted, which archives the project's issues. A hidden closed one was tidied away by the provider's own schedule (Linear's auto-archive), and stays as the user's record of finished work: sync sees it archived and keeps it as last seen. A deletion is always the user's intent, so a deleted item goes whatever its status.

What a provider reports for each:

- **hidden**: listed and resolved like a live task, with `ExternalTask.hidden` set. `listOpenAssignedTaskIds` leaves hidden tasks out, so reconcile looks up a watched one that became hidden and takes it out.
- **deleted**: its id in a page's `trashedIds` or a lookup's `gone`.
- **gone**: not returned, so in a lookup's `gone`.

For Linear: `trashed` is deleted, `archivedAt` without `trashed` is hidden, and an id the API leaves out is gone. Projects follow the same rule through `resolveProjects`: a trashed or missing project is gone, and an archived one is found. Linear only archives closed projects, so none is ever hidden while open. Reattach refuses a task that is hidden while open ("because it was archived") as it refuses a deleted one ("because it was deleted"), and leaves such descendants detached.

**Removal policy**

| Entity  | Has local links or a task note | Action                                                                                                |
| ------- | ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Task    | Either                         | Archive (`archivedAt`), link state `removed`. Never purged in v1; it stays in the archive as history. |
| Project | Either                         | Archive, link state `removed`                                                                         |
| Event   | Yes                            | Keep the row, link state `removed`, hidden from the calendar                                          |
| Event   | No                             | Delete the row                                                                                        |

Archiving instead of deleting means an issue that is briefly unassigned and reassigned comes back with its notes intact.

**Telling the UI.** Each committed page reports the entity types it changed, which reach the renderer in a `db.changes` event, batched with the other changes of the same event-loop turn; the renderer refetches the queries that read them. A `sync.progress` event carries the source, phase and items applied for a status indicator, and `sources.changed` says a run recorded how it ended, so the settings page refetches `sync.status`. See `docs/ipc/design.md`.

**Database concurrency.** `better-sqlite3` is synchronous, so each page's transaction blocks the main process for as long as it runs. These are the budgets for one source of 5,000 items, with the time measured by `src/main/core/tests/sync/performance.test.ts` (`DEVBRAIN_PERF=1 npm test -- src/main/core/tests/sync/performance.test.ts`; in-memory database, Node 22, SQLite 3.53). A write that goes over its budget, or one whose time grows with the number of mirrored items, is a bug.

| Synchronous write                                         | Measured            | Budget |
| --------------------------------------------------------- | ------------------- | ------ |
| Tasks page, 50 new issues (initial import)                | 10–15 ms, flat      | 30 ms  |
| Tasks page, 50 changed issues                             | about 25 ms         | 50 ms  |
| Events page, 250 new events (initial import)              | about 33 ms, flat   | 75 ms  |
| Reconcile with nothing to resolve: plan reads, then apply | about 30 ms + 6 ms  | 75 ms  |
| Reconcile resolving 200 issues: plan reads, then apply    | about 30 ms + 60 ms | 150 ms |
| Cancelling 49 series with their occurrences               | about 30 ms         | 75 ms  |
| Disconnect preview                                        | about 20 ms         | 50 ms  |
| Disconnect keeping local copies                           | about 45 ms         | 100 ms |
| Disconnect removing synced items (5,000 deletes)          | 200–250 ms          | 500 ms |

Two things keep a page's cost flat as the table grows. A page writes its new rows with one multi-row `INSERT` per table rather than one per row. A parent issue or series that arrives after its children adopts them in one statement per page. That statement reads the parent ids from the source's link metadata, which no index covers, so it still reads every link of the source once a page: about 1.6 ms at 5,000 links and 6.5 ms at 20,000. Before, it read them once per new task. An indexed parent column would only pay for its migration well past those sizes. Changed rows are still updated one at a time, which is most of a changed page's cost. Indexing a page in search deletes its rows' old entries first, and `search_index.entity_id` has no index, so that reads the whole search index: about 1 ms at 5,000 entries. On disk, each commit also waits on the file system: with WAL, as `core/workspace/connection.ts` opens the database, a page of 50 new tasks measured about 20 ms, flat, through 5,000 tasks. At 20,000 it rises to about 35 ms by the end of the import (25 ms in memory), the adoption read growing with the links.

## Managing integrations

A workspace settings page lists each provider with its account, its sources, last sync time and any error. Each action has a defined effect on mirrored data.

| Action                  | Credentials                           | Syncing                       | Mirrored data                                    |
| ----------------------- | ------------------------------------- | ----------------------------- | ------------------------------------------------ |
| Disable a source        | Kept                                  | Stops for that source         | Stays, frozen, with a "paused" hint on the badge |
| Enable a source         | Kept                                  | Resumes from the saved cursor | Catches up                                       |
| Disable the integration | Kept                                  | Stops for all its sources     | Stays, frozen                                    |
| Enable the integration  | Kept                                  | Resumes for chosen sources    | Catches up                                       |
| Disconnect              | Revoked at the provider, then deleted | Stops                         | User chooses, below                              |

**One switch that counts.** Disabling an integration also switches off each of its sources, so a disabled integration never has a source that looks on, and a source syncs exactly when it is enabled and its integration is not in `needs_reauth`. Enabling the integration switches its sources back on: the types the caller chooses, all of them by default. A source of a disabled integration can't be switched on by itself. Connecting takes the same choice of source types, and leaves the others created but off. Sources of other integrations are never touched, so several providers can serve the same source type at once.

**Disconnect choices**

- **Remove synced items** (default). Synced tasks, projects and events are deleted. Items with local links or a task note, and mirrored projects that hold local tasks, are converted to detached local copies instead, so no note loses its target silently. The dialog states both counts before confirming.
- **Keep everything as local copies.** Every link becomes `detached`. `external_links.sourceId` goes null; the provider name and URL stay for the badge.

Reconnecting the same account later re-matches detached and removed links by `externalId` rather than creating duplicates.

**Kept copies.** A disconnect marks each task link it detaches (`keptByDisconnect` in the link's metadata), so connecting the same account again can tell the tasks it kept from those the user detached. A project comes back synced by itself, and so does an event: events are detached only by a disconnect and are read-only while synced, so the first page that lists a kept one writes it as the provider has it and marks its link `synced` again (`upsertEvents`), a series with its changed and cancelled occurrences. What the user did to the copy's occurrences while it was theirs is dropped then (`dropOwnOccurrences`: the ones they cancelled, and the rows of the ones they changed), and a cancelled occurrence listed before its kept series is parked until the series syncs again. A kept event the provider no longer lists is never matched, and stays the user's own. A task stays detached, as it may hold edits made since. Once the new connection's sync has matched them, `keptCopies` counts them and the Integrations page offers to reattach them: `reattachKept` reattaches each kept task whose parent is not kept too, with its subtasks, after a confirmation that local edits are replaced. It checks each as `reattachTask` does, then hands them all to `reattachGroups`: one provider lookup for every task (split into lookups of `LOOKUP_BATCH_SIZE`), then a write per top-level task in its own transaction. A task the provider refuses stays local and is reported; one refused for good (its issue gone, or assigned to someone else) also loses the marker, so it is no longer offered. A provider failure, rejected credentials included, throws before anything is written. "Keep Local" (`keepKeptLocal`) drops the marker, after which they are the user's like any detached task. Any write of the link's metadata (a reattach) drops the marker too.

**Connected but not a source.** An integration with all sources disabled is valid. It holds a working connection and syncs nothing. This is the state a future GitHub connection is in when used for version control only.

**Re-authentication.** In `needs_reauth`, the settings page and the status indicator show a "Reconnect" action that reruns the OAuth flow, or asks for a new API key, and keeps the same integration row, sources and cursors. If the returned account id differs, the reconnect is rejected. A connected integration can be reconnected too, to replace an API key before it fails or to switch from an API key to OAuth.

While a reconnect runs (the account query for an API key, the whole browser flow for OAuth), the integration can't be switched: enabling or disabling it, switching one of its sources, or reconnecting it again throws `integration_busy`. The reconnect writes the status when it ends, choosing it from the row as it is in that write's transaction: disabled stays disabled, anything else becomes connected, and the event's `previous` is that row's status.

A successful reconnect syncs the enabled sources at once, with the reconcile pass and the backoff reset (see the scheduler rules). Waiting for the next interval would leave the stale data and the old auth error on screen after the user has fixed the cause. A source rate limited before the reconnect still waits for the provider's retry time.

**Deleting a workspace.** `deleteWorkspace` revokes that workspace's tokens before removing the directory. Revocation is best effort; the delete proceeds if the network call fails.

## Core types and rules

These are the shapes and rules every module shares. They belong in `core/integrations/types.ts` and `core/sync/types.ts`.

**Normalised items.** What a provider's sources return. Sources map into these; sync's writes only ever see these.

```ts
interface ExternalTask {
  externalId: string; // provider's stable id
  key: string | null; // "ENG-123"
  url: string;
  title: string;
  description: string | null; // Markdown
  status: TaskStatus; // already mapped
  priority: TaskPriority; // already mapped
  statusLabel: string | null; // "In Review"
  priorityLabel: string | null; // "Urgent"
  startDate: Date | null;
  dueDate: Date | null;
  completedAt: Date | null; // set only when status is COMPLETED
  createdAt: Date;
  updatedAt: Date; // drives the unchanged check
  parentExternalId: string | null;
  parentKey: string | null; // kept for display when the parent is not mirrored
  parentTitle: string | null;
  projectExternalId: string | null;
  assignedToViewer: boolean; // false in a resolved task means "remove"
  hidden: boolean; // put away by the provider but kept (Linear: archived); see "Where an item is"
}

interface ExternalProject {
  externalId: string;
  url: string;
  title: string;
  description: string | null;
  status: ProjectStatus; // already mapped
  statusLabel: string | null;
  startDate: Date | null;
  dueDate: Date | null;
  color: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface ExternalEvent {
  externalId: string; // "<calendarId>:<eventId>"; Google event ids are unique per calendar only
  calendarId: string;
  url: string;
  title: string;
  description: string | null; // Markdown, converted from HTML
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  timeZone: string | null; // IANA zone of the series
  location: string | null;
  recurrenceRule: string | null; // RFC 5545 lines joined with \n
  recurringEventExternalId: string | null; // set on a modified instance
  originalStartAt: Date | null; // the occurrence this instance replaces
  meetingUrl: string | null;
  color: string | null;
  response: 'accepted' | 'declined' | 'tentative' | 'needsAction' | null;
  cancelled: boolean;
  updatedAt: Date;
}
```

**Cursors and config.** Cursors are stored as JSON in `external_sources`, owned by the syncers (`core/sync/task-cursor.ts`, `core/sync/event-cursor.ts`), not the providers. Validate with zod on read; an unreadable cursor is treated as null and triggers a fresh initial sync. They kept the shape of the Linear and Google cursors they replaced, so stored cursors still parse.

```ts
type TaskCursor =
  | { mode: 'initial'; after: string | null; maxUpdatedAt: string | null } // after: the page token
  | { mode: 'incremental'; updatedSince: string }; // ISO time, already minus the 60 s overlap

interface EventCursor {
  // keyed by calendarId; only the calendars of the last run, so a deselected calendar's progress
  // goes with the page that removes its events
  calendars: Record<
    string,
    {
      syncToken: string | null; // the change token; null until the first full pass ends
      pageToken: string | null; // resume point inside a pass
      timeMin?: string; // a full pass's lower bound, fixed when it starts and kept while it pages
      startedAt?: string; // when a full pass started, set and kept with timeMin; what it leaves older goes
    }
  >;
  // the calendars the current run still has to visit, in order; absent between runs, so a run
  // cut short resumes at the calendar it was on
  pending?: string[];
}

type TaskConfig = Record<string, never>; // nothing in v1, and not read yet: every assigned task
// is synced. A choice such as Linear teams would go here; TaskSyncer would parse it when a run
// starts and pass it on in AssignedTasksQuery.
// An events source stores no config: what it syncs is the calendars selected in the calendars
// table, which EventSyncer reads at the start of each run
```

**Link metadata.** The JSON in `external_links.metadata`, by entity type.

| Entity  | Keys                                                                                          |
| ------- | --------------------------------------------------------------------------------------------- |
| Task    | `statusLabel`, `priorityLabel`, `parentExternalId`, `parentKey`, `parentTitle`                |
| Project | `statusLabel`                                                                                 |
| Event   | `calendarId` (the provider's), `recurringEventExternalId`; the rest is in columns on `events` |

**Identity rules**

- **Linear account id** is `<organizationId>:<userId>`. An API key or token belongs to one Linear workspace, and the same person can be in several. The label is "name, organisation".
- **Google account id** is the account's stable subject id, read from the OpenID Connect userinfo endpoint (which is why `openid` is requested); the label is the email, read as the primary calendar's id.
- **Date-only values** (a Linear issue's due date, a Linear project's start and target dates, a Google all-day event) are stored as the days they are, YYYY-MM-DD, as DevBrain stores its own task and project dates and all-day events' dates. A Linear issue's start date is the day its `startedAt` instant falls on in the system zone.

**Integration status transitions**

| From           | Event                                 | To             |
| -------------- | ------------------------------------- | -------------- |
| (none)         | Connect succeeds                      | `connected`    |
| `connected`    | User disables                         | `disabled`     |
| `disabled`     | User enables                          | `connected`    |
| `connected`    | Auth rejected, or token refresh fails | `needs_reauth` |
| `needs_reauth` | Reconnect with the same account       | `connected`    |
| `connected`    | Reconnect with the same account       | `connected`    |
| any            | Disconnect                            | row deleted    |

**Link state transitions**

| From       | Event                                                                               | To         |
| ---------- | ----------------------------------------------------------------------------------- | ---------- |
| (none)     | Item first seen                                                                     | `synced`   |
| `synced`   | User detaches a task; disconnect keeping copies; project left with only local tasks | `detached` |
| `synced`   | Item left scope (reassigned, deleted, cancelled event)                              | `removed`  |
| `detached` | User reattaches a task; a detached project returns to scope                         | `synced`   |
| `removed`  | Item returns to scope                                                               | `synced`   |

A `detached` task never moves to `removed`; sync ignores it entirely.

**Error handling**

| Failure                                | Class                             | Engine response                                                |
| -------------------------------------- | --------------------------------- | -------------------------------------------------------------- |
| Credentials rejected, refresh fails    | `IntegrationAuthError`            | Integration to `needs_reauth`; stop scheduling; keep data      |
| Rate limited                           | `RateLimitError` with `retryAt`   | End the run; next attempt no earlier than `retryAt`            |
| Network failure, timeout, provider 5xx | `ProviderUnavailableError`        | End the run; exponential backoff                               |
| One item fails to map or validate      | logged, not thrown                | Skip that item, continue the page, count it in the run summary |
| Database error while applying a page   | rethrown                          | Page rolls back; run ends; backoff                             |
| Google sync token expired (410)        | handled in `EventSyncer`          | Clear that calendar's token; full resync of that calendar      |
| Encryption unavailable                 | `IntegrationAuthError` at connect | Connect refused with a message                                 |

Every HTTP request has a 30-second timeout through `AbortSignal`. Mutations rejected on synced rows throw `ExternalReadOnlyError`.

**Constants.** One file, `core/sync/constants.ts`, so they are easy to tune.

| Constant                                  | Value                                |
| ----------------------------------------- | ------------------------------------ |
| Incremental interval                      | 5 minutes                            |
| Reconcile interval (Linear)               | 30 minutes                           |
| Minimum gap for focus and resume triggers | 60 seconds                           |
| Page size                                 | 50                                   |
| Lookup batch size                         | 100 ids                              |
| Closed-issue window and settle age        | 30 days                              |
| Event history window                      | 30 days back                         |
| Cursor overlap                            | 60 seconds                           |
| Backoff                                   | 1 minute doubling to a 30-minute cap |
| HTTP timeout                              | 30 seconds                           |
| OAuth callback timeout                    | 5 minutes                            |
| Token refresh margin                      | 60 seconds before expiry             |

**Logging.** Use `electron-log` as the rest of the app does. Log one line per run: source, mode, pages, counts of inserted, updated, removed and skipped, duration, and outcome. Never log credentials, authorization headers, the API key argument of `integrations:connect`, or item titles and descriptions.

## Provider reference

Checked against each provider's documentation on 6 October 2026. Items marked "from memory" were not on the pages read and must be confirmed against the live schema or console.

### Linear

| Topic                 | Fact                                                                                                                                                                                                                                                                                                                                                                          | Source                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Endpoint              | `https://api.linear.app/graphql`                                                                                                                                                                                                                                                                                                                                              | [Getting started](https://linear.app/developers/graphql)            |
| API key header        | `Authorization: <API_KEY>`, with no `Bearer` prefix                                                                                                                                                                                                                                                                                                                           | [Getting started](https://linear.app/developers/graphql)            |
| OAuth token header    | `Authorization: Bearer <ACCESS_TOKEN>`                                                                                                                                                                                                                                                                                                                                        | [OAuth 2.0](https://linear.app/developers/oauth-2-0-authentication) |
| Account query         | `viewer { id name email }`                                                                                                                                                                                                                                                                                                                                                    | [Getting started](https://linear.app/developers/graphql)            |
| Request limit         | 2,500 per hour with an API key; 5,000 per hour with OAuth                                                                                                                                                                                                                                                                                                                     | [Rate limiting](https://linear.app/developers/rate-limiting)        |
| Complexity limit      | 3,000,000 points per hour with an API key; 2,000,000 per hour with OAuth; 10,000 points for one query                                                                                                                                                                                                                                                                         | [Rate limiting](https://linear.app/developers/rate-limiting)        |
| Rate-limited response | HTTP 429 with a GraphQL error whose `extensions.code` is `RATELIMITED`, and a `Retry-After` header giving the seconds to wait. Limits are leaky buckets that refill steadily, so requests succeed again well before a window resets                                                                                                                                           | [Rate limiting](https://linear.app/developers/rate-limiting)        |
| Rate-limit headers    | `Retry-After` on a rate-limited response. On every response `X-RateLimit-Requests-Limit`, `-Remaining` and `-Reset`, and `X-Complexity`, `X-RateLimit-Complexity-Limit`, `-Remaining` and `-Reset`. Endpoints with their own lower limit add `X-RateLimit-Endpoint-Requests-Limit`, `-Remaining`, `-Reset` and `X-RateLimit-Endpoint-Name`. Resets are UTC epoch milliseconds | [Rate limiting](https://linear.app/developers/rate-limiting)        |
| Pagination            | `first` and `after`; `pageInfo { hasNextPage endCursor }`; default page size 50                                                                                                                                                                                                                                                                                               | [Pagination](https://linear.app/developers/pagination)              |
| Ordering              | `orderBy: updatedAt` or `createdAt` (default)                                                                                                                                                                                                                                                                                                                                 | [Pagination](https://linear.app/developers/pagination)              |
| Archived items        | Hidden unless `includeArchived: true` is passed                                                                                                                                                                                                                                                                                                                               | [Getting started](https://linear.app/developers/graphql)            |
| Archive and delete    | Linear archives closed issues itself, after the team's period, and a deleted project's issues, open ones too, dropping the project from them; nothing can be archived by hand. Deleting an issue or project puts it in Recently deleted for 30 days (`trashed`, with `archivedAt` set), then removes it for good. See "Where an item is"                                      |
| Filters               | `state: { type: { in: [...] } }`, `updatedAt: { gt: "<ISO>" }`, `id: { in: [...] }`, `or: [...]`; several fields in one filter are combined with AND                                                                                                                                                                                                                          | [Filtering](https://linear.app/developers/filtering)                |
| Relative dates        | ISO 8601 durations, such as `completedAt: { gt: "-P30D" }`                                                                                                                                                                                                                                                                                                                    | [Filtering](https://linear.app/developers/filtering)                |
| OAuth endpoints       | Authorize `https://linear.app/oauth/authorize`; token `https://api.linear.app/oauth/token`; revoke `https://api.linear.app/oauth/revoke`                                                                                                                                                                                                                                      | [OAuth 2.0](https://linear.app/developers/oauth-2-0-authentication) |
| OAuth details         | PKCE supported, client secret optional with PKCE; scopes comma-separated, `read` is the default; access tokens last 24 hours; each refresh token lasts 30 days and a refresh replaces it; `prompt=consent` shows the workspace picker on every sign-in                                                                                                                        | [OAuth 2.0](https://linear.app/developers/oauth-2-0-authentication) |

**What this changes in the design**

- The Linear client detects rate limiting from the `RATELIMITED` error code or a 429. It takes the retry time from `Retry-After`, which is relative and so unaffected by clock skew. Without it, it uses the reset of the limit whose `Remaining` header is 0 (endpoint, then requests, then complexity), else the earliest reset sent, else a short default. Waiting for a full window to reset would over-wait, since the buckets refill continuously.
- Request budget: 12 incremental runs and 2 reconcile passes an hour is under 20 requests an hour against a limit of 2,500.
- Linear's documentation discourages polling and recommends webhooks. Webhooks need a public endpoint, which a local-first desktop app does not have, so v1 polls lightly and filters by `updatedAt` as the same page advises.
- Linear's OAuth scopes are comma-separated and Google's are space-separated, which is why `OAuthConfig` carries a scope separator.

**Query shape for the incremental pull.** Field names in the selection are from memory; confirm each in Linear's schema explorer and capture the result as a fixture.

```graphql
query AssignedIssues($after: String, $since: DateTimeOrDuration) {
  viewer {
    assignedIssues(
      first: 50
      after: $after
      orderBy: updatedAt
      includeArchived: true
      filter: { updatedAt: { gt: $since } }
    ) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        id
        identifier
        url
        title
        description
        priority
        priorityLabel
        dueDate
        startedAt
        completedAt
        canceledAt
        createdAt
        updatedAt
        archivedAt
        trashed
        state {
          name
          type
        }
        parent {
          id
          identifier
          title
        }
        project {
          id
          name
          description
          url
          state
          startDate
          targetDate
          color
          updatedAt
        }
      }
    }
  }
}
```

- **Initial pull:** the same query with the filter `or: [{ state: { type: { nin: ["completed", "canceled"] } } }, { completedAt: { gt: "-P30D" } }, { canceledAt: { gt: "-P30D" } }]`.
- **Assignment snapshot:** `viewer.assignedIssues` selecting `id` only, filtered to open state types.
- **Lookup:** `issues(filter: { id: { in: [...] } }, includeArchived: true)` selecting the same fields plus `assignee { id }`.

**From memory, to confirm:** state types are `triage`, `backlog`, `unstarted`, `started`, `completed`, `canceled`; priority numbers are 0 none, 1 urgent, 2 high, 3 medium, 4 low; project states are `backlog`, `planned`, `started`, `paused`, `completed`, `canceled`; `dueDate` is a date-only string.

### Google Calendar

| Topic            | Fact                                                                                                                                                                            | Source                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| OAuth endpoints  | Authorize `https://accounts.google.com/o/oauth2/v2/auth`; token `https://oauth2.googleapis.com/token`; revoke `https://oauth2.googleapis.com/revoke`                            | [OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app) |
| Redirect         | `http://127.0.0.1:<port>` on any free port; a path is optional                                                                                                                  | [OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app) |
| PKCE             | `code_challenge` with `code_challenge_method=S256`, recommended                                                                                                                 | [OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app) |
| Client secret    | Required in the token exchange for desktop clients, even with PKCE (`invalid_request: client_secret is missing` without it, seen when connecting); not treated as confidential  | [OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app) |
| Refresh tokens   | Always returned for installed applications; refresh with `grant_type=refresh_token`                                                                                             | [OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app) |
| Scopes           | `calendar.calendarlist.readonly` to list calendars and `calendar.events.readonly` to read events. Both are narrower than `calendar.readonly`. Plus `openid`, for the subject id | [Calendar API scopes](https://developers.google.com/workspace/calendar/api/auth)             |
| Initial sync     | A list request may be restricted, for example with `timeMin`. `nextSyncToken` arrives on the last page only                                                                     | [Synchronize resources](https://developers.google.com/workspace/calendar/api/guides/sync)    |
| Incremental sync | Send the stored `syncToken`. Keep the other query parameters the same as the initial request                                                                                    | [Synchronize resources](https://developers.google.com/workspace/calendar/api/guides/sync)    |
| Deletions        | Incremental responses always include deleted entries                                                                                                                            | [Synchronize resources](https://developers.google.com/workspace/calendar/api/guides/sync)    |
| Expired token    | HTTP 410. Wipe that calendar's stored state and run a full sync                                                                                                                 | [Synchronize resources](https://developers.google.com/workspace/calendar/api/guides/sync)    |

**What this changes in the design**

- Use the two narrow scopes, not `calendar.readonly`, plus `openid` so the account can be identified by its subject id. The authentication table above is superseded on this point.
- The 30-day lower bound on the initial events request is supported.
- `timeMin` is sent only on a full sync, and `syncToken` only on an incremental one. Every other parameter (`singleEvents=false`, `showDeleted`, page size) must be identical on both, so build both requests from one function.

**Request shapes**

- **Calendar list:** `GET https://www.googleapis.com/calendar/v3/users/me/calendarList`.
- **Full sync:** `GET .../calendars/{calendarId}/events?singleEvents=false&maxResults=250&timeMin=<now minus 30 days>`, following `nextPageToken` to the end.
- **Incremental:** the same request with `syncToken=<stored>` and no `timeMin`.

Paths and parameter names here are from memory of the v3 API; confirm against the events reference when writing the client.

**From memory, to confirm:** whether these scopes are classed as sensitive and so need app verification; whether refresh tokens expire after 7 days while the OAuth consent screen is in testing status; the `status: "cancelled"` marker and the `recurringEventId` and `originalStartTime` fields on instances.

## Changes required

Most work is new code. Changes to existing files are small but touch every entity service.

**New**

| Path                                                    | Contents                                                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `src/main/db/schema/integrations.ts`                    | `integrations`, `external_sources`, `external_links`                                                   |
| `src/main/db/migrations/0016_*`                         | New tables; rebuild of `tasks` and `projects` for nullable `dueDate`                                   |
| `src/main/core/integrations/`                           | `service.ts`, `types.ts`, `auth.ts`, `credentials.ts`, `oauth/pkce.ts`, `oauth/loopback.ts`            |
| `src/main/core/integrations/providers/linear/`          | `client.ts` (GraphQL over `fetch`), `mapper.ts`, `provider.ts`                                         |
| `src/main/core/integrations/providers/google-calendar/` | `client.ts`, `mapper.ts`, `provider.ts`                                                                |
| `src/main/core/sync/`                                   | `engine.ts`, `syncer.ts`, `task-syncer.ts`, `event-syncer.ts`, `writer.ts`, `scheduler.ts`, `types.ts` |
| `src/main/core/tests/integrations/`, `.../sync/`        | Tests and provider fixtures                                                                            |

**Modified**

| File                                                          | Change                                                                                                                                                                                                     |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/common/ids.ts`                                           | Add `integration`, `externalSource`, `externalLink` entity types and prefixes                                                                                                                              |
| `core/shared/errors.ts`                                       | Add `ExternalReadOnlyError`, `IntegrationAuthError`                                                                                                                                                        |
| `db/schema/tasks.ts`, `projects.ts`                           | `dueDate` nullable                                                                                                                                                                                         |
| `core/tasks/types.ts`, `projects/types.ts`, `events/types.ts` | `dueDate: Date \| null`; optional `external: ExternalRef`; `origin` filter                                                                                                                                 |
| `core/tasks/service.ts`                                       | Read-only guards on mutations; depth guards scoped to local tasks; ref lookup for `external`; null due dates sort last; CANCELLED status in filters and sorting; local tasks allowed in mirrored projects  |
| `core/projects/service.ts`                                    | Read-only guards; ref lookup; overdue stats ignore null due dates; cancelled tasks counted separately                                                                                                      |
| `core/events/service.ts`                                      | Read-only guards; ref lookup; `listForCalendar` hides `removed`                                                                                                                                            |
| `core/archive/commands.ts`, `queries.ts`                      | Reject archiving synced items; `listArchived` labels removed external items                                                                                                                                |
| `core/search/service.ts`                                      | Add removal from the index by entity id, if not already present                                                                                                                                            |
| `core/workspace/connection.ts`                                | Construct `IntegrationService` and `SyncScheduler`; enable WAL; stop the scheduler in `close()`                                                                                                            |
| `core/workspace/commands.ts`                                  | Revoke tokens on workspace delete                                                                                                                                                                          |
| `core/settings/schema.ts`                                     | No change. Integration state is per workspace, not global settings                                                                                                                                         |
| `src/main/index.ts`                                           | Pass `safeStorage`, `fetch` and `shell.openExternal` into core; forward window focus and `powerMonitor` resume to the scheduler; attach the IPC router and the `ChangeTracker`, which forwards sync events |
| `src/preload/index.ts`                                        | Expose the generic IPC bridge, with an event subscription                                                                                                                                                  |
| `src/common/ipc`, `src/common/ipc/app-events.ts`              | The shared IPC contract (request, envelope, error codes) and the push events, imported by main, preload and renderer                                                                                       |
| `.env.template`                                               | `DEV_LINEAR_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `LINEAR_CLIENT_ID`                                                                                                                       |

**IPC.** Built as the typed tRPC layer described in `docs/ipc/design.md`. The integration operations are routes in `src/main/ipc/routers`: `integrations` (`list`, `get`, `connect`, `reconnect`, `cancelConnect`, `setEnabled`, `previewDisconnect`, `disconnect`, `keptCopies`, `reattachKept`, `keepKeptLocal`), `sources` (`setEnabled`), `calendars` (`list`, `setVisible`, `setSelected`), `sync` (`now`, `status`), and `tasks.detach` and `tasks.reattach`. Each returns what the core service returns, which never holds credentials.

Main pushes the events in `AppEvents` (`src/common/ipc/app-events.ts`). Each is a delta carrying ids, not a snapshot; the renderer refetches what it shows:

- `db.changes`: the entity types changed outside a mutation's response, such as by a sync page.
- `sync.progress`: `sourceId`, `phase` and `itemsApplied`, after each committed page.
- `integrations.changed`: `integrationId` and the change's `type`.
- `sources.changed`: `sourceId`, when a source is switched on or off or a run records how it ended.
- `workspace.changed`: the open workspace's id, or `null`, and the one opening, or `null`.

**UI (deferred).** Not part of the current build. What the views will need once they exist:

- Settings: integrations page with connect, reconnect, enable, disable, disconnect and calendar selection.
- Task and project lists: provider icon and key on external rows, a filter for origin, disabled edit controls with an "Open in Linear" action.
- Task detail: read-only fields, Linear's own status and priority labels, detach and reattach.
- Calendar: synced events styled by calendar colour, declined events dimmed.
- Global: a small sync status indicator with last sync time, errors and "Sync now".

## Alternatives and trade-offs

Each decision below lists the chosen option first.

**1. Where external items are stored**

| Option                                             | Pros                                                                                  | Cons                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Mirror into `tasks`, `projects`, `events` (chosen) | One list query, one search index, existing links and foreign keys work, fully offline | Existing constraints must loosen (`dueDate`, subtask depth); every mutation needs a read-only guard    |
| Separate `external_tasks` tables                   | Local schema untouched; no guards needed                                              | Every view unions two tables; notes need a second link column; search and project stats are duplicated |
| Fetch live, store nothing                          | No sync engine, never stale                                                           | No offline use, no linking, no search, slow lists, rate-limit exposure                                 |

**2. Where external identity lives**

| Option                               | Pros                                                                                                                     | Cons                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `external_links` side table (chosen) | Entity tables stay clean; one place for sync state; one lookup path for the writer; new entity types need no new columns | A join on every list read; polymorphic row needs a `CHECK`                                        |
| Columns on each entity table         | No join; simple filters                                                                                                  | Six or more columns repeated on three tables; three table rebuilds; local rows carry dead columns |

**3. Where integrations are stored**

| Option                                        | Pros                                                                                       | Cons                                                                                              |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Workspace `db.sqlite` (chosen)                | Scoping is automatic; deleting a workspace deletes its integrations; foreign keys to links | Ciphertext is copied into `db.sqlite.backup`; a workspace moved to another machine must reconnect |
| Global `electron-store` keyed by workspace id | Credentials stay out of workspace files                                                    | Two stores to keep consistent; orphaned entries when a workspace is deleted; no foreign keys      |

**4. Credential protection**

| Option                                           | Pros                                                             | Cons                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `safeStorage` ciphertext in SQLite (chosen)      | Built into Electron; OS keychain holds the key; no native module | Weaker on Linux without a keyring; tied to the machine and OS user                    |
| OS keychain entry per integration (keytar-style) | Secrets never touch the database                                 | Extra native dependency to rebuild alongside `better-sqlite3`; keytar is unmaintained |
| Plain text in the database                       | Trivial                                                          | Any copy of the file leaks tokens                                                     |

**5. Linear authentication for v1**

| Option                               | Pros                                                                | Cons                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| API key now, OAuth deferred (chosen) | Sync work starts now; no app registration or fixed ports needed yet | Poor onboarding; keys are long-lived and carry the user's full access, not just read |
| OAuth only                           | One path; read-only scope; better UX                                | Blocks on registering the app and confirming PKCE and loopback rules                 |

**6. Change detection**

| Option                        | Pros                                                          | Cons                                                                           |
| ----------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Polling with cursors (chosen) | Works from a desktop app with no server; simple failure model | Up to 5 minutes stale; needs extra queries to see removals                     |
| Webhooks                      | Near real time                                                | Needs a public endpoint, so a hosted relay; out of scope for a local-first app |
| Full refetch every run        | No cursor logic                                               | Wasteful; hits rate limits on large accounts                                   |

**7. Recurring Google events**

| Option                           | Pros                                                                                    | Cons                                                                                                   |
| -------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Store series with rules (chosen) | One row per series; matches the existing column and query; infinite series cost nothing | Exceptions need `EXDATE` handling; time-zone care in expansion                                         |
| Store expanded instances         | Each row is a plain event; simpler rendering and linking per occurrence                 | Needs a forward window that must be rolled; many rows; a note links to one instance only by convention |

**8. Statuses and priorities**

| Option                                                             | Pros                                                                                                                | Cons                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Map to DevBrain enums, keep raw label, add CANCELLED only (chosen) | Sorting, grouping and stats keep working; cancelled work is not shown as done; the user still sees Linear's wording | "Urgent" and "High" sort together; a new status touches local task views, filters and stats |
| Map to the existing three statuses                                 | No change to local tasks                                                                                            | Canceled issues count as completed and inflate progress                                     |
| Also add URGENT                                                    | More faithful priorities                                                                                            | Changes local priority settings and defaults for little gain                                |
| Per-source custom status tables                                    | Fully faithful                                                                                                      | Large UI and query cost for v1                                                              |

**9. Removed items**

| Option                              | Pros                                                             | Cons                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Archive and mark `removed` (chosen) | Reversible; notes keep their target; survives brief reassignment | Archive view gains external items; the archive grows until a later version adds cleanup |
| Hard delete                         | Mirror is always exact                                           | Linked notes lose their target silently; no undo                                        |

## Risks, security and privacy

The two risks most likely to cost time are Google's OAuth verification and the `dueDate` migration.

| Risk                                                    | Impact                                                                                       | Mitigation                                                                                                          |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Google treats calendar read access as a sensitive scope | Unverified apps show a warning screen and are capped on user count; verification takes weeks | Start the consent-screen and verification process in phase 1, not at launch. Use test users until then.             |
| Nullable `dueDate` breaks assumptions                   | Sorting, `dueOn` filters, overdue stats and any UI that formats the date                     | Change the TypeScript type first and let the compiler find every use. Add tests for null ordering.                  |
| Table rebuild migration on real workspaces              | Data loss if the rebuild fails midway                                                        | `connectWorkspace` already backs up before migrating. Add a migration test against a seeded database.               |
| Linear OAuth cannot use a random loopback port          | Port clash blocks login                                                                      | Register three fixed ports and try each in turn.                                                                    |
| Credentials at rest                                     | Token theft from a copied database                                                           | `safeStorage`; refuse to connect when encryption is unavailable; never log tokens or auth headers.                  |
| Malicious local process hits the loopback listener      | Forged callback                                                                              | Bind to `127.0.0.1`; verify `state`; PKCE makes a stolen code useless; single-use listener with a timeout.          |
| Remote content rendered in the app                      | Script injection through a Linear description or Google event HTML                           | Convert Google HTML to Markdown and sanitise on render. The renderer already runs sandboxed with context isolation. |
| Rate limits on large accounts                           | Initial sync stalls                                                                          | Page size 50, sequential pages, honour retry headers, resume from the committed cursor.                             |
| Sync writes block the main process                      | UI jank during initial sync                                                                  | Small page transactions; WAL; yield between pages. Move to a worker thread only if measured.                        |
| Stale data shown as current                             | User acts on outdated status                                                                 | Last-synced time on the indicator; clear "paused" and "reconnect" states.                                           |
| Private work data stored locally                        | Mirrored issues and meetings sit in the workspace folder                                     | State it in the connect dialog. Disconnect offers full removal.                                                     |
| API key grants more than read                           | A leaked key can write to Linear                                                             | Label the API key path as temporary; push users to OAuth once it ships.                                             |

## Implementation plan

Six phases, each mergeable and tested by itself. Phases 1 to 3 need no UI and follow the repo's current service-plus-tests pattern.

The step-by-step breakdown of every feature is in Implementation breakdown.

1. **Foundations.** Schema and migration for the three tables. Nullable `dueDate` with every caller fixed. New id prefixes and errors. `ExternalRef` on read models. Read-only guards in the task, project, event and archive services. Enable WAL.
2. **Integrations and credentials.** `IntegrationService`, `CredentialStore` with the injected cipher, Linear API key connect and validation, enable, disable, disconnect.
3. **Sync engine with Linear tasks.** Linear client and mapper, `SyncWriter`, `SyncEngine`, initial and incremental sync, reconcile, removal policy, search indexing, detach and reattach.
4. **Scheduler and app wiring.** `SyncScheduler`, focus and resume triggers in `src/main/index.ts`. Renderer events and the IPC routes came with the typed IPC layer (`docs/ipc/implementation-plan.md`).
5. **OAuth and Google Calendar.** PKCE and loopback module, Google provider with calendar selection, sync tokens and recurring events. Linear OAuth is deferred.
6. **UI.** Integrations settings page, badges and read-only states, sync indicator, disconnect dialog.

Phases 1 to 5 are built, and the IPC layer with them. Phase 6 waits for the UI.

Start Google's OAuth verification during phase 1; it is the only item with an external lead time.

**Testing**

- **Mappers**: unit tests against recorded Linear and Google payloads, covering every state type, priority, all-day events and recurrence exceptions.
- **Sync's writes**: in-memory SQLite, as the existing service tests do. Cases: insert, unchanged skip, update preserves links, detached skip, remove, restore, parent-before-child, project move.
- **Runs**: a fake provider scripted with pages and failures. Cases: crash between pages resumes, 401, rate limiting, expired Google token.
- **Scheduler**: Vitest fake timers for interval, focus debounce, coalescing and backoff.
- **Guards**: each mutation on a synced row throws; the same call on a detached row succeeds.
- **Migration**: run against a seeded pre-migration database and compare row counts and indexes.
- **OAuth loopback**: real listener on a test port; cases for wrong state, timeout and happy path, the Finishing page's status request (held until `finish`, a wrong token, never finished), and the page itself in Playwright's Chromium.
- **Manual**: one end-to-end pass against a real Linear workspace and Google account before each release.

## Open questions

**Product decisions**

None open.

**Decided on 2 October 2026**

| Question                               | Decision                                                                                     |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| Canceled Linear issues                 | Shown with a new CANCELLED task status                                                       |
| Separate "Urgent" priority             | No. Urgent groups with High                                                                  |
| Sub-issue whose parent is not mirrored | Shown as a top-level task                                                                    |
| Declined calendar events               | Shown dimmed                                                                                 |
| Hiding a synced task without detaching | Not in v1                                                                                    |
| Local tasks in mirrored projects       | Allowed. They stay local and are never synced back                                           |
| Purge window for removed items         | Never in v1. Removed items stay archived as history; cleanup is revisited in a later version |
| `tasks.pullRequestUrl`                 | Kept. Local tasks can carry a URL with no integration                                        |
| Required due date for local items      | No. Optional for local tasks, subtasks and projects, as for synced ones                      |

**To verify against provider documentation before building**

- [ ] Linear: the exact field names in the issue and project selections, the state type and priority values, and whether `dueDate` is date-only. Confirm in the schema explorer while recording fixtures.
- [ ] Linear (only when OAuth is picked up): are `http://127.0.0.1:<port>` redirect URIs accepted, and must the port match a registered URI exactly?
- [ ] Google: are `calendar.events.readonly` and `calendar.calendarlist.readonly` classed as sensitive, and what verification does that require?
- [ ] Google: do refresh tokens expire after 7 days while the consent screen is in testing status?
- [ ] Google: the cancelled-instance marker and the fields that tie a modified instance to its series.

Resolved on 6 October 2026 and recorded in the provider reference: Linear PKCE, token lifetime, rate limits and filter syntax; Google's time bound on the first sync and its narrower scopes.

**Engineering**

- [ ] Does background sync need to continue when the window is closed but the app is running (macOS)?
- [ ] Add a time-zone column to `events` now, or keep the series time zone in link metadata for v1?
- [x] A local subtask copies its parent's project and links once, at creation (by the `tasks.subtaskInheritanceRules` setting); `updateProject` and `updateLinks` on the parent leave existing subtasks as they were, and each subtask changes its own. Decided: a parent's change does not carry to its subtasks.

* [ ] Revisit later: redact secrets by type. Credentials are plain objects today, so logging one prints its tokens; the only guard is the rule never to log them. A `Secret` class would hold each value in a `#private` field, expose it only through `reveal()`, and return `[redacted]` from `toJSON` and the `util.inspect` hook. Credential fields and `Auth.authorization` would be typed `Secret`, so `JSON.stringify`, `util.inspect`, spreads and `structuredClone` can never print a token, and every read of a raw value is an explicit, greppable `reveal()`. Patching `toJSON` onto plain objects was tried in feature 6 and dropped: it is invisible in the types and lost on any copy.
* [ ] Revisit later: sync writes entity tables directly, alongside the task and archive commands. Should row writes be unified, through per-entity stores or service-owned row writers?
