# Typed IPC layer: design

How the renderer reaches core, and how it stays current when core changes data. This is the
reference for the layer as built. The plan it was built from, with notes on what changed along the
way, is [implementation-plan.md](implementation-plan.md); why the renderer stays fresh the way it
does is [change-propagation-research.md](change-propagation-research.md).

The layer is a thin shell. Handlers call core's services and return what they return. Core's own
`onChange` events say what changed, and main turns them into the kinds of rows the renderer
refetches.

## The pieces

| Process  | Files                                                                                  | Role                                                                  |
| -------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| shared   | [`src/common/ipc`](../../src/common/ipc)                                               | Channel names, `IpcRequest`, `IpcResult`, `IpcErrorCode`, `IpcBridge` |
| shared   | [`src/common/ipc/changes.ts`](../../src/common/ipc/changes.ts)                         | `ChangedEntity`, the kinds of rows a change is reported as            |
| shared   | [`src/common/ipc/app-events.ts`](../../src/common/ipc/app-events.ts)                   | `AppEvents`, the push events main sends                               |
| shared   | [`src/common/types`](../../src/common/types)                                           | What routes return (`Task`, `Page<T>`, …), their enums, `AppSettings` |
| main     | [`src/main/ipc/router.ts`](../../src/main/ipc/router.ts)                               | `appRouter` and its type `AppRouter`, built from `routers/`           |
| main     | [`src/main/ipc/server.ts`](../../src/main/ipc/server.ts)                               | `attachRouter`: the transport over `ipcMain`                          |
| main     | [`src/main/ipc/changes.ts`](../../src/main/ipc/changes.ts)                             | `ChangeTracker`: core's changes to `changed` and push events          |
| preload  | [`src/preload/index.ts`](../../src/preload/index.ts)                                   | A generic bridge, `window.ipcBridge`, with nothing in it per route    |
| renderer | [`src/renderer/ipc/link.ts`](../../src/renderer/ipc/link.ts)                           | `ipcLink`, tRPC's transport over the bridge                           |
| renderer | [`src/renderer/ipc/query-invalidator.ts`](../../src/renderer/ipc/query-invalidator.ts) | `ENTITIES_READ_BY_ROUTE` and the invalidation it drives               |
| renderer | [`src/renderer/ipc/index.ts`](../../src/renderer/ipc/index.ts)                         | `queryClient`, `ipc`, `trpc`, `events`, `queryInvalidator`            |

The renderer imports `AppRouter` as a type only, so the client is typed from the router without
bundling any of main. An ESLint rule rejects a value import from `src/main` in the renderer.
Anything the renderer needs at runtime (enums, error codes, schemas) lives in `src/common`.

The types routes take and return (the DTOs: `Task`, `TaskListItem`, `Project`, `Event`,
`Integration`, `Page<T>`, the summaries, `AppSettings`, …) and the enums they use (`TaskStatus`,
`ProjectStatus`, `EventKind`, …) live in [`src/common/types`](../../src/common/types), one file per
feature, imported from `@common/types`. Core imports them from there too, so each has one home, and
the renderer and its components take them directly (a `Pick` of `TaskListItem`, say). What only
core uses stays in core: database row types, service options, sync cursors and the provider shapes.
`src/common` imports nothing from `src/main`, Drizzle, Electron or Node, since the renderer bundles
it; an ESLint rule enforces that.

## How a call travels

```
renderer                      preload                main                               core
trpc.tasks.updateStatus  ──►  ipcBridge.invoke  ──►  'ipc:call' handler (attachRouter)
  → ipcLink                   { path, type, input,     createContext
                                workspaceId }
                                                       mutation → ChangeTracker.trackMutation
                                                         tRPC: input schema → middleware
                                                           → resolver                    ──►  updateTaskStatus(ctx.ws, …)
                                                                                              emits { area: 'task', type: 'updated' }
                                                         tracker hears it → ['task']   ◄──
ipcLink ◄────────────────────────────────────────────  { ok, data, changed: ['task'] }
  queryInvalidator.onChanged(['task'])  → refetch mounted queries
  → the call resolves
```

1. **Renderer.** A component calls through `trpc` (React Query's options) or `ipc` (the plain
   client). [`ipcLink`](../../src/renderer/ipc/link.ts) sends `{ path, type, input, workspaceId }`
   through the bridge: `workspaceId` is [the workspace the call is for](#the-workspace-a-call-is-for). Subscriptions are refused: they don't run over IPC.
2. **Preload.** [`createBridge`](../../src/preload/index.ts) forwards the request with
   `ipcRenderer.invoke` on `ipc:call`. It checks nothing; main trusts nothing from the renderer.
3. **Main.** [`attachRouter`](../../src/main/ipc/server.ts) registers the one `ipc:call` handler.
   It refuses anything but a query or a mutation, builds the call's context, and runs the
   procedure with tRPC's `callTRPCProcedure`, which finds the path, validates the input and runs
   the middleware and the resolver. An unknown path, or a type that isn't the procedure's, fails.
   A mutation runs inside the `ChangeTracker` (see below); a query runs untracked.
4. **Core.** The resolver calls one of core's functions with `ctx.ws` or `ctx.app` and returns what it
   returns. Database calls are synchronous, so most resolvers are one line with no `await`.
5. **Back.** Main answers with an `IpcResult`. The link hands `changed` to
   `queryInvalidator.onChanged`, waits for the mounted queries reading those entities to refetch,
   and only then resolves the call or throws. So a mutation's caller never sees stale data after it
   settles.

The context ([`context.ts`](../../src/main/ipc/context.ts)) is built fresh for every call:
`{ event, app, workspaceOptions, workspaceId, desktop, updates, log }`. `app` is the app's scope
(`AppScope`), `null` when DevBrain could not be loaded. `workspaceOptions` is what a workspace is
built with, which [only three routes see](#base-procedures-and-middleware). `desktop` ([`desktop.ts`](../../src/main/ipc/desktop.ts))
is the file manager and the system dialogs, built over Electron's `shell` and `dialog`
([`runtime/desktop.ts`](../../src/main/runtime/desktop.ts)) with each dialog modal to the calling
window; tests pass a fake. `workspaceId` is the workspace the call names, `null` for none, which
`wsProcedure` looks up. [`src/main/index.ts`](../../src/main/index.ts) loads DevBrain and attaches the router
and the tracker before it creates the window, so a call never arrives before DevBrain is ready. No
workspace is open yet: the window opens on the last workspace's route, and the renderer opens the
workspace its route names with `workspaces.open` ([routing.md](../renderer/routing.md)).

### The workspace a call is for

Every call's envelope names the workspace it is for (`IpcRequest.workspaceId`), so no route lists it
as an input, and main runs a route on a workspace's data **against that workspace or not at all**.

- **A workspace's client names it on every call**, whatever the URL says: `createWorkspaceApi(id)`
  (`src/renderer/ipc`), `trpc` and `ipc` bound to one workspace. A client holds nothing, so any two for a workspace are
  interchangeable, and none is kept in a module. Only the workspace's route makes one
  (`enterWorkspace`, its `beforeLoad`), into its context: a loader has it there, a component takes
  its page's with `useWorkspaceApi()` (the context's when the page mounted, kept by
  `WorkspaceApiProvider` while it is), a query helper takes
  it as its first argument, and `useModals` gives a dialog the client of the page that opened it. So
  a page's last saves reach its own workspace, and nothing it sends once hidden or gone reaches another.
- **The app's client names none** (`trpc` and `ipc` from `@renderer/ipc`). It is for what belongs to
  no workspace: the settings, the workspaces, the app and its updates, the notifications (`APP_ROUTERS`), and its types
  have no other router, so a workspace's data can't be read or written with it. A workspace's client
  has only the other routers: a workspace's page reads a setting with the app's client,
  through the helpers in `shared/api/app.ts` (`settingsQuery`, `readSettings`, `readOpenWorkspace`,
  `showFile`) and the hooks over them (`useSettings`, `useOpenWorkspace`), so `trpc` and `ipc` in a
  workspace's code are always its workspace's.
- **Each workspace's queries are its own in the cache.** A workspace's client puts its id at the start
  of every query and mutation key (`[['wsp_…'], ['tasks', 'list'], { input, type }]`), so no page
  shares a read, or its failure, with another workspace's. What belongs to no workspace keeps the
  app's keys, so it is cached once. Code that looks through the cache rather than for one key reads
  keys with `readRouteKey` ([`query-keys.ts`](../../src/renderer/ipc/query-keys.ts)), never by position.
- **Main looks it up** among the open ones (`app.open.get(workspaceId)`) and fails with
  `workspace_not_open` when the call names none or one that isn't open. A call never opens a
  workspace: only `workspaces.open` does.

### The envelope and errors

Every call answers with an `IpcResult` ([`types.ts`](../../src/common/ipc/types.ts)):

```ts
{ ok: true; data: T; changed: ChangedEntity[] }
{ ok: false; error: IpcErrorShape; changed: ChangedEntity[] }
```

`changed` is filled on failure too: a mutation that committed one write and then threw still
reports it, so the renderer refetches whatever did commit.

A failure reaches the renderer as a `TRPCClientError` whose `data` is a `SerializedError`:
`{ code, message, data }`. Switch on `err.data.code`, typed as `IpcErrorCode`:

- **Core's codes** (`CoreErrorCode` in [`src/common/errors.ts`](../../src/common/errors.ts)):
  `not_found`, `external_read_only`, `rate_limited`, `cancelled`, and the rest. A `CoreError`
  keeps its message, and its own fields go into `data` (a `RateLimitError`'s `retryAt`, an
  `IntegrationAlreadyConnectedError`'s `integrationId`).
- **`invalid_input`** for an input that fails its schema, with the issues (`message`, `path`) in
  `data`. It is core's code, so the renderer handles both sources the same way.
- **`workspace_not_open`** when the call names no workspace, or one that isn't open. It is core's
  code too (deleting a workspace that isn't open): both say the same to the user, so the layer has
  no code of its own for it.
- **The layer's own code:** `devbrain_unavailable` (DevBrain could not be loaded).
- **`internal`** for anything else, including an unknown path or a malformed request. Its message
  is always "Something went wrong": the original may name files or SQL. Main logs the original.

[`serializeError`](../../src/main/ipc/errors.ts) makes this choice, and the router's
`errorFormatter` ([`trpc.ts`](../../src/main/ipc/trpc.ts)) puts the result in tRPC's error shape.
Each failure is logged once, by the `onError` that `src/main/index.ts` passes to `attachRouter`:
a warning with the code for an expected one, an error with the original for `internal`.

## Base procedures and middleware

Routes never use `t.procedure`. They start from one of four base procedures
([`procedures.ts`](../../src/main/ipc/procedures.ts)), each usable for a query or a mutation:

| Procedure                    | Middleware ([`middleware.ts`](../../src/main/ipc/middleware.ts)) | Context it guarantees                | Used by                                        |
| ---------------------------- | ---------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------- |
| `publicProcedure`            | `logging`                                                        | nothing                              | `app`, `updates`                               |
| `appProcedure`               | `logging`, `requireApp`                                          | `ctx.app`                            | `workspaces`, `settings`                       |
| `workspaceBuildingProcedure` | `logging`, `requireApp`                                          | `ctx.app`, `ctx.workspaceOptions`    | `workspaces.open`, `create` and `importFolder` |
| `wsProcedure`                | `logging`, `requireWorkspace`                                    | `ctx.app`, `ctx.workspace`, `ctx.ws` | every route on a workspace's data              |

- `logging` writes each call's type, path and duration at debug level, never its input (which can
  be a note's content or an API key).
- `requireApp` fails with `devbrain_unavailable`; `requireWorkspace` with that or
  `workspace_not_open`, unless the workspace the call names is open. Each narrows the context type, so a resolver reads `ctx.workspace` without
  a null check.

`ctx.ws` is that workspace's scope (`WorkspaceScope`, `src/main/core/scope.ts`): what core's
functions take. A route calls one with it,
`setCalendarVisible(ctx.ws, input.id, input.visible)`, or with `ctx.ws.db` for a read that needs only
the database. `ctx.workspace` is the `OpenWorkspace` itself, for the few that need its scheduler (`ctx.workspace.sync`).

`ctx.app` is the app's scope (`AppScope`, in the same file), for what is outside any workspace: the settings routes
call `getSetting(ctx.app, 'settings')` and `setSetting(ctx.app, path, value)`, the workspaces ones
`listWorkspaces(ctx.app, input)`.

`ctx.workspaceOptions` (core's `WorkspaceOptions`) holds the keychain, the network and the
migrations folder: what opening, creating or importing a workspace takes as an argument. Every base
procedure but `workspaceBuildingProcedure` takes it off the context (`withoutWorkspaceOptions`), so
no other route can reach a provider or a credential except through its workspace's scope.

Shared input schemas are in [`zod.ts`](../../src/main/ipc/zod.ts): `zId(entity)` checks an id's
prefix and gives the resolver a branded id; `zPage` and `zPageFields` are core's page options, with
`cursor` at the top of the input as `infiniteQueryOptions` expects. Routes reuse core's own schemas
where they exist (`appSettingsSchema`, `safeUrlSchema`, `hexColorSchema`, `timeZoneSchema`).

Main answers only the app's own page: `attachRouter`'s `isTrustedSender` (`isAppSender` in
`src/main/runtime/security.ts`) refuses a call from any other frame before it reaches the router,
and the initial load context answers one `null`. The window also denies new windows, webviews and
navigation ([security/electron.md](../security/electron.md)), so nothing else should get to try.

## The routers

[`router.ts`](../../src/main/ipc/router.ts) merges one router per feature, in
[`src/main/ipc/routers`](../../src/main/ipc/routers): `app`, `workspaces`, `workspace`, `settings`,
`tasks`, `timeBlocks`, `archive`, `calendars`, `integrations`, `sources`, `sync`, `notes`, `projects`, `events`,
`favorites`, `recents`, `search`, `mentions` and `transfer`. Each file's comments say what its procedures do. A few points that are
not obvious from one file:

- **`setFavorite`** (tasks, projects, notes, events) takes the state wanted, not a toggle, so a
  double click or a stale view can't flip it back. Core's favorite functions are idempotent and emit
  nothing for a repeat, which returns `changed: []`.
- **`favorites.list`** and **`recents.list`** return each entry's whole entity under `entity`, as
  its own router's `get` would, narrowed by `entityType`: what a row draws (a task's status, a
  project's colour, an event's colour and calendar) is all there. Core picks the page in one query
  and reads each entity type on it in one batched lookup, so a longer page costs no more queries.
- **`mentions.list`** takes any task, project, note or event id (`targetId`), and for one
  occurrence of a series its `originalStart`, and returns what mentions it, as core's
  `listMentions` does: each source with the fields its row draws (a series source with the
  occurrence it opens on), most recently changed first, trashed ones left out; for an occurrence,
  what mentions it (and its series, in a link written before mentions named an occurrence). A save that adds or removes a link reports `mention`; a source
  renamed, re-statused or trashed reports its own kind, which the route reads too.
- **`recents.recordView`** takes any task, project, note or event id and stamps it as viewed now;
  the renderer calls it when a page or a sheet for one opens. It reports `changed: ['recent']`, never the
  entity's own kind, so a view refetches the recents list and not every list of that entity.
- **`workspaces`** returns `WorkspaceInfo`, never an `OpenWorkspace`. `create` doesn't open the new
  workspace; `open` closes the open one first and remembers the new one for the next launch, when
  main opens the window on its route. The renderer calls `open` when its route names a workspace
  that isn't open, never on a reload ([routing.md](../renderer/routing.md)); no route opens "the
  last one".
- **Which workspace a `workspaces` or `workspace` route is about.** Every `workspaces` route is an
  `appProcedure` (or a `workspaceBuildingProcedure`): it is about the registry, or a workspace that may be closed or not be the
  page's, so `get`, `open`, `update` and `delete` take its id as input. `current` takes none and
  can't be a `wsProcedure`, as it is what says which one is open: `/app/$workspaceId` asks it
  whether to open its own. The `workspace` routes (`setSetting`, `showInFolder`, `openUrl`) act for
  the page's workspace, so each is a `wsProcedure` and the call names it.
- **`settings.set`** writes one setting by its dot path (`{ path: 'settings.general.timeFormat',
value: '24' }`), or one group (`settings.calendar`), checking the value against that path's part
  of `appSettingsSchema`, so two quick edits to different settings can't undo each other as two
  `settings.update` calls (each sending every setting) can. Only paths under `settings` are
  accepted. `settings.reset` puts every setting back to its default and keeps the app state (the
  last workspace). Both return every setting.
- **Long-running mutations.** `integrations.connect` with OAuth resolves when the browser flow ends;
  `integrations.cancelConnect` aborts it, and the waiting call fails with `cancelled`. `sync.now`
  resolves once its runs have ended, so what they wrote comes back in its `changed`.
- **Work left running.** The first sync after `integrations.connect`, `sources.setEnabled` or
  `calendars.setSelected` goes on after the response. What it writes reaches the renderer as
  `db.changes`.
- **`tasks.delete`, `projects.delete`, `notes.delete`** delete an archived item for good and refuse an
  active one with `not_archived`: the UI calls the archive "Trash", and only the Trash page offers
  delete. Each returns the ids it removed (a task's
  whole subtree) and those of the rows that only lost a link to it. Asking the user to confirm
  (`general.confirmBeforeDeleting`) is the renderer's; core never reads that setting. See
  [docs/deleting.md](../deleting.md).
- **`archive.emptyTrash`** deletes every archived task, project and note in one transaction
  (`emptyTrash`, `core/archive`), then the notes' files, and returns the ids removed, the archived tasks
  it had to keep (`keptTaskIds`) and the notes whose file could not be removed
  (`filesNotRemoved`); its `changed` names each kind removed or unlinked.
- **Dialogs and the file manager.** `transfer` (import and export, see
  [import-export.md](../import-export.md)) asks for a file or folder through `ctx.desktop`, then
  makes one call to `core/transfer`; a cancelled dialog returns `null`.
  `settings.showDataFolder` and `workspace.showInFolder` open `app.rootPath` and the open
  workspace's folder; `notes.showInFolder({ id })` shows the note's markdown file selected in its
  folder (Electron's `shell.showItemInFolder`), at the path `filePathOfNote` gives, or
  shows the notes folder, selected in its own, when the file is missing (revealed too, never
  opened: `shell.openPath` runs what it is given). A path handed to the desktop comes from main's
  state or a dialog, never from the renderer's input, with one exception: `app.showFile({ path })` shows any file or folder selected
  in the file manager (an export toast's Show in Finder passes the path its export route
  returned). It only reveals the path (`shell.showItemInFolder`), never opens or reads it, and
  takes an absolute path only.
- **`app.showLogFile`** shows the log file in the file manager (`ctx.desktop.showLogFile`). It is
  public, as the renderer offers it when DevBrain couldn't open its data folder, the one time no
  other route runs.
- **`app.showMenu`** pops up the app menu at a point in the window, through `ctx.desktop`, for
  the Windows title bar's menu button: the page draws the title bar there and Windows shows no
  menu bar (`src/main/runtime/window-chrome.ts`). It resolves once the menu closes; a command the
  menu runs reports its own changes.
- **`search.search`** returns the only HTML core produces: escaped text with matches in `<b>`
  (see [untrusted-content.md](../security/untrusted-content.md)). Each match also carries the
  entity it found, as that entity's list returns it (`entity`: a `TaskListItem`, `NoteListItem`,
  `ProjectListItem` or `Event`, by `entityType`), read with one query per type after the matches
  are ranked and cut; anything else a caller draws comes from `entity`.

## How changes reach the renderer

### The ChangeTracker

[`ChangeTracker`](../../src/main/ipc/changes.ts) listens to the open workspace's
`scope.changes`, where everything in a workspace sends its changes (`tasks`, `notes`, `events`,
`integrations`, `sync`, …), and to the app's `app.changes`, where the settings and the workspaces send theirs. It maps each change to `ChangedEntity[]` and decides where those go:

```
            a core command emits a change
                        │
                        ▼
          mapped to ChangedEntity[] (task, note, …)
                        │
      emitted while a mutation runs and hasn't answered?
          │ yes                               │ no
          ▼                                   ▼
  into that mutation's `changed`;      into this turn's background batch;
  once it answers, to the other        one `db.changes` to every window
  windows as `db.changes`              when the event-loop turn ends
```

The rules that shape it:

- **Only mutations are tracked.** `attachRouter` passes each mutation to `trackMutation`, which
  runs it in an `AsyncLocalStorage` scope. A query changes nothing; if one ever wrote, its change
  would go out in the background batch.
- **Changes come only from core's services.** Procedures have no way to report a change. A write the
  renderer must hear about is announced by the service that makes it, through `ChangeListeners`
  (see `CLAUDE.md`, "Change events").
- **Attribution through async context.** `ChangeListeners.emit` runs listeners synchronously, in
  the async context of the code that made the change, so the tracker finds the mutation
  responsible, even after an `await` (a note's file write).
- **Work a mutation left running** keeps the mutation's async context, but once the mutation has
  answered its changes go into the background batch instead of being lost.
- **One `db.changes` per event-loop turn.** One write often emits several events in a row (a sync
  page's progress, then the run's status). The first background change of a turn schedules the
  send with `setImmediate`, so the turn's changes go out together and the renderer refetches once.
- **Changes emitted inside a transaction** (archive, disconnect) are safe to send: main is
  single-threaded and the transaction synchronous, so nothing reaches the renderer before the
  commit.
- **Over-reporting is safe.** It only costs a refetch, so a mapping returns more when in doubt.

| Core change                                             | `ChangedEntity[]`                                                                                                                                    |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TaskChange`, `NoteChange`, `ProjectChange`             | `task`, `note`, `project`; a `deleted` one also names the kinds that lost a link to it (a task's notes, a project's tasks and notes, a note's tasks) |
| `EventChange`, `CalendarChange`                         | `event`, `calendar`; an event's `links_changed`, `note` and `task`, each when it has ids                                                             |
| `ArchiveChange`                                         | each of `task`, `project`, `note` whose id list is not empty; for `emptied`, also those of the rows that lost a link                                 |
| `FavoriteChange`                                        | the favorited entity's type                                                                                                                          |
| `RecentChange` (a view recorded)                        | `recent`                                                                                                                                             |
| `MentionChange` (what links to items)                   | `mention`, when its `targetIds` is not empty                                                                                                         |
| `TaskLinkChange` (detach, reattach, copies kept local)  | `task` plus its `changed`                                                                                                                            |
| `IntegrationChange`                                     | `integration`, `externalSource`, plus `changed` on `disconnected`                                                                                    |
| `SyncChange`, `progress` (a committed page)             | its `summary.changed`                                                                                                                                |
| `SyncChange`, `run_started` (a source began syncing)    | `externalSource`                                                                                                                                     |
| `SyncChange`, `status_changed` (a run recorded its end) | `externalSource`                                                                                                                                     |
| `WorkspaceChange`                                       | `workspace`                                                                                                                                          |
| `SettingsChange`                                        | `settings`                                                                                                                                           |

### Push events

Main pushes the events in [`AppEvents`](../../src/common/ipc/app-events.ts), each on
`ipc-event:<name>`. The renderer subscribes with `events.on(name, listener)`
([`events.ts`](../../src/renderer/ipc/events.ts)), which returns the function that unsubscribes;
the preload passes the payload only. Every event is a delta: it says what changed, carries ids,
never a snapshot and never credentials, and the renderer refetches what it shows.

| Event                  | Payload                              | Sent                                                                                   |
| ---------------------- | ------------------------------------ | -------------------------------------------------------------------------------------- |
| `db.changes`           | `entities`                           | Background changes, once per turn, to every window; a mutation's, to the other windows |
| `workspace.changed`    | `id` (open, or `null`) and `opening` | On every step of an open and on a close, to every window, the one that switched too    |
| `sync.progress`        | `sourceId`, `phase`, `itemsApplied`  | After each page a sync run commits                                                     |
| `integrations.changed` | `integrationId`, `type`              | On every `IntegrationChange`                                                           |
| `sources.changed`      | `sourceId`                           | When a source is switched on or off, or a run records how it ended                     |
| `app.command`          | `command`, `workspaceId`             | An app menu item that runs a window command (New Task, Go to, Export), to that window  |

`db.changes` and `workspace.changed` keep data fresh, and the query invalidator follows them. The
next three are for a status UI (a sync indicator, the integrations page). They are sent at once,
to every window, beside the entities their change maps to, so a view refetching on `changed` or
`db.changes` doesn't need them.

The last comes from the app menu (`src/main/runtime/menu.ts`), not the tracker, and goes to the
focused window only. It names a command in the window's registry (`MenuCommandId`: `task.new`,
`note.new`, `search.open`, `nav.<page>`, and the `transfer.*` imports and exports), which the
workspace layout runs as the command's keys or buttons would (`useMenuCommands`), so the menu and
the window can't drift apart: an import from the menu is the Settings page's import, route and
all. It carries the workspace main had open, and a window showing another drops it. It doesn't
carry the location: Go to names a page, and the renderer navigates within its own workspace.

### The initial load context

The one synchronous message. As the preload runs, before any page script, it sends
`ipc:initial-load-context` with `ipcRenderer.sendSync` and puts the answer on the bridge as the
value `initialLoadContext` (`null` when the read fails). `readInitialLoadContext` (in
[`src/renderer/ipc/initial-load-context.ts`](../../src/renderer/ipc/initial-load-context.ts)) reads
that value. Main answers with an `InitialLoadContext`
([`src/main/ipc/initial-load-context.ts`](../../src/main/ipc/initial-load-context.ts)), built fresh
for each load: `{ devBrainAvailable, current, workspaces, settings }`, workspace info and the
settings (`settings.get`'s answer, `null` without DevBrain). The theme setting is applied to the
page before the first render (`src/renderer/app/theme.tsx`), which then follows `settings.get`. When building it throws, main
logs the error and answers `null`, so the page never waits forever.

`seedQueryCache` puts `current`, `workspaces` and `settings` in the cache as `workspaces.current`,
`workspaces.list` and `settings.get` before the first render: on a reload the route's workspace is
known to be open at once, so nothing reopens it, onboarding lists the workspaces without a call,
and the index route reads the landing page setting without one. The `workspaces` router's queries
and `settings.get` get `staleTime: Infinity`: main reports every change to them (`workspace` and
`settings` entities, and `workspace.changed`), so they need no refetch on mount. They also get
`gcTime: Infinity`: they are small and drawn app-wide, and a part that draws them again after
nothing has for a while (the sidebar's workspace menu, back from Settings) must have them on its
first frame, never a placeholder name. With no initial load context, they fetch as usual.

`initialLoadContext` is the bridge's one route-specific member, and fixed for the page load: it
seeds the first render, and later changes arrive as events. Keep it to what the first render needs,
read from memory and the registry file: the page does not load while main builds it. Nothing is seen
during that wait, as the window is shown only after the first paint (`ready-to-show`). Main must
always answer, as `sendSync` has no timeout: the listener is attached before the window is created,
and answers `null` when building the context throws.

### Invalidation in the renderer

Main says which entities changed, but React Query caches by route (and workspace), and many views read entities
other than their own. [`ENTITIES_READ_BY_ROUTE`](../../src/renderer/ipc/query-invalidator.ts)
maps one to the other: the entities each router's queries read, keyed by router, or by full path
to override its router (`integrations.previewDisconnect`, which counts synced rows of every kind). An entry can be a function
of the route's input, for a route that reads an entity only for some (`events.listMeetings` reads
notes only when it leaves out the meetings that have one).
Its keys are typed by `RoutePath`, every path in `AppRouter`, so a key naming no route fails to
compile. Read the file for the current table.

Two routes read nothing. `integrations.providers`, how each provider can be connected, is fixed by
the build. `notes.readContent` is a note's markdown: its editor is the only thing that
rewrites an existing note's markdown, and writes each save into the cache itself, so a save never
reads the file back ([editor.md](../editor.md#saves-and-changes-from-outside)). A core path that
comes to rewrite a note's markdown from outside its editor must change that line.

`onChanged(entities)` makes one `invalidateQueries` call whose predicate matches every cached
query whose route reads one of the entities. React Query refetches the mounted ones and marks the
rest stale; the promise resolves once the refetches have landed. A route missing from the table
is refetched on **every** change, so a new route is never stale: a line in the table only makes it
cheaper.

The renderer neither batches nor defers: main already batches background changes, and a
mutation's own changes are refetched before it resolves. `main.tsx` calls
`queryInvalidator.listen(events)` once, which follows `db.changes` and `workspace.changed`.

### A workspace switch

The renderer starts a switch by navigating to a page of the other workspace; its
`/app/$workspaceId` route calls `workspaces.open` ([routing.md](../renderer/routing.md)).

1. `workspaces.open` opens the workspace through core's
   `openWorkspace`, closing the open one first, if any. Core sends `opening` first, before
   anything closes, then the old one's `closed` once it has closed, then `opened` once the new one
   is current, or `openFailed` when it could not be opened (nothing is open then). The tracker
   stops listening to the old workspace's changes on `closed` and starts on the new one's on
   `opened`, and for each sends `workspace.changed` to every window: `{ id, opening }`, the
   workspace open and the one opening. A switch sends three: `{ old, new }`, `{ null, new }`,
   `{ new, null }`.
2. `workspace.changed` is sent while the mutation runs, so it reaches the switching window before
   the response. It says which workspace is open, and which is opening: it marks
   `workspaces.current` stale in the renderer's cache, and a change no navigation made (a delete,
   another window) moves the window to onboarding or to the workspace now open. The splash is up
   from just after the open starts until the new page has loaded, over the old page (mounted,
   hidden), so the moment with nothing open is the splash, never an empty or failing screen.
3. When the id differs from the workspace whose data is cached, the invalidator drops every query
   outside `app`, `settings` and `workspaces` (cancels what is in flight and removes it, refetching
   nothing: a page still mounted is the old workspace's, and the next page's loaders fetch its
   data), and refetches the `workspaces` queries. From `opening` until the switch ends, events
   refetch only queries outside a workspace: core lets go of the old workspace before its sync
   runs settle, and their last `db.changes`, `sources.changed` and `integrations.changed` would
   otherwise refetch the hidden old page's queries and fail with `workspace_not_open`.
4. The old page's client goes on naming the old workspace: its last saves reach it before it closes,
   and what it sends later is refused. The
   refusal stays under the old workspace's keys, so the new page never shares it.
5. The mutation's response carries `changed: ['workspace']`, which only refetches the workspace
   list. Creating, renaming or recolouring a workspace (`workspaces.update`), or adding one from a
   folder (`workspaces.importFolder`, see
   [moving between computers](../workspaces/moving-between-computers.md)), reports the same,
   without `workspace.changed`: `workspaces.current` reads `workspace` too, so the open
   workspace's new name and colour refetch with the list.

## Testing

- **Routes** are tested end to end through `attachRouter` and a real `ChangeTracker` over a
  temporary DevBrain folder, with the Electron mock: see
  [`src/main/tests/ipc`](../../src/main/tests/ipc) and its `helpers.ts` (`tempDevBrain`,
  `testContext`, `call`, which names the open workspace unless told another). Each checks a successful call, a core error code that reaches the
  renderer, and the expected `changed`.
- **The workspace a call names** is tested in `workspace-by-call.test.ts` in main (the old id after a
  switch, the new one before it is open, either during one), and in `switching.test.ts` in
  [`src/renderer/tests/routing`](../../src/renderer/tests/routing), whose fake main refuses such calls
  as main does.
- **The tracker** is tested in `changes.test.ts`, **the transport** in `server.test.ts`.
  `app-events.test.ts` is a type test: it fails when core adds a sync phase or integration change
  type that `AppEvents` doesn't carry, since `src/common` restates core's values.
- **The renderer side** is tested in [`src/renderer/tests/ipc`](../../src/renderer/tests/ipc):
  the link and client in `client.test.ts`, invalidation over a real `QueryClient` in
  `query-invalidator.test.ts`.

## Adding a route

1. **Add the procedure** to its feature router in `src/main/ipc/routers`, starting from
   `wsProcedure` (or `appProcedure` for app-wide data), with an input schema: `zId` for ids,
   `zPage`/`zPageFields` for lists, and core's own schemas where they exist.
2. **Return what core returns.** No reshaping, no extra lookups, no credentials (core's types
   already hold none). A new type a route returns goes in `src/common/types`, not in core.
3. **If core announces nothing for the write,** make its command emit on `ws.changes`, following
   `CLAUDE.md`'s "Change events", not the route. A new change type also needs its mapping in
   the `ChangeTracker`, and a new kind of row a new `ChangedEntity`. A write that rewrites an
   existing note's markdown must also make `notes.readContent` read its entity, which it doesn't
   today (see [Invalidation in the renderer](#invalidation-in-the-renderer)).
4. **Add the router to `ENTITIES_READ_BY_ROUTE`** with the entities its queries read, including
   other entities they show (a project's stats count tasks). A full path overrides its router for
   one query that reads more.
5. **Add an end-to-end test through `attachRouter`** in `src/main/tests/ipc` that checks the call's
   `changed`.
