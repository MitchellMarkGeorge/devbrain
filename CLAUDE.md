# DevBrain

## Database migrations

Migrations live in `src/main/db/migrations` and are generated from the schema in
`src/main/db/schema` with `npm run db:generate-migrations` (drizzle-kit). drizzle-kit only diffs
schemas: it knows nothing about the data already in a table.

**Rule: a generated migration is never edited by hand. Data changes go in their own custom
migration.** Split a schema change that drizzle-kit cannot carry out on its own into steps,
generating each from an intermediate schema:

1. **Add** (generated): new tables, renamed columns, and new columns without a foreign key or a
   CHECK. drizzle-kit emits plain `ALTER TABLE … ADD`/`RENAME COLUMN`, which keeps every row.
2. **Data** (custom, `npm run db:generate-migrations -- --custom --name=<what it does>`): seed rows,
   fill and convert values, so every row satisfies the constraints added next. SQL only, no schema
   changes.
3. **Constrain** (generated, from the final schema): foreign keys, CHECKs, and other changes
   SQLite can only make by rebuilding the table. Every column already exists, so drizzle-kit's
   copy of the rows into the rebuilt table is correct as generated.

Skip the steps a change does not need. Why: SQLite cannot add a foreign key or a CHECK to an
existing table, so drizzle-kit rebuilds it, and the rebuild copies every column of the new table
from the old one, failing on columns the old table does not have. It also cannot know how to fill
a new column from existing data. 0019–0021 (calendars and the event model) are an example.

Other points:

- Give each migration a name saying what it does (`--name=…`).
- drizzle-kit asks whether a new column is created or renamed, and needs a TTY to ask. Answer
  "rename" only for a real rename.
- After generating, run `npm run db:generate-migrations` again: it must report no schema changes.
- An unmerged branch's own migrations can be deleted (the `.sql`, its snapshot and its
  `_journal.json` entry) and generated again; a merged migration is never changed.
- Cover a migration that changes existing rows in `src/main/core/tests/db/migrations.test.ts`,
  seeding a database at the migration before it.

## Main layout

`src/main` is four layers: `runtime` (Electron: the window, menus, the keychain, logging;
`index.ts` starts them in order) → `ipc` (the typed router) → `core` (the app's logic, plain Node)
→ `db` (the schema and its migrations). Core never imports `ipc`, `runtime` or Electron, and `ipc`
never imports `db` or `runtime`. ESLint enforces both.

`core` has one folder per area (`tasks`, `notes`, `events`, `sync`, …). What its files hold:

- `queries.ts`, `commands.ts` and `index.ts`: its reads, its writes and what others import (below).
- `types.ts`: the options its functions take, and its `*Change` union.
- `details.ts`: rows as the read model core returns (`with*Details`), each lookup one query for a
  whole page.
- `filter.ts`: a list's conditions and its pager.
- Its tests are in `core/tests/<area>/`.

Core is functions over a scope (`docs/core/redesign.md`), and no area is a service class. The classes
left are `SyncScheduler`, which holds timers and what each source's runs have done, the generic tools
in `core/shared` (`ChangeListeners`, `Jobs`), and what sync and the providers are built from (a
provider's client, a syncer, `PageWrite`). Write a new area this way:

- `queries.ts`: reads, as functions taking a `Db` (`listCalendars(db)`), or a slice of the scope when
  they need more than it.
- `commands.ts`: writes, as functions taking the slice of the workspace's scope they use
  (`Pick<WorkspaceScope, 'db' | 'changes'>`; `src/main/core/scope.ts`), which send what they changed
  on `ws.changes` with their `area`.
- `index.ts`: what other areas and `ipc` import from it.
- Work that outlives the call that started it is a job (`ws.jobs`, `core/shared/jobs.ts`), which
  closing the workspace waits for. A job with a key says what is running (`isRunning`), so an area
  keeps no flag or queue of its own.
- A read that may have to ask a provider first is a use case in `sync` over the area's plain query
  (`readCalendarRange`, `core/sync/history.ts`): sync imports the areas it writes, never the other
  way.
- An open workspace is an `OpenWorkspace` (`core/scope.ts`): its `scope`, its scheduler (`sync`) and
  `close`. `ctx.ws` is a route's workspace's scope; a test builds one with `testScope(db)`
  (`core/tests/utils.ts`).
- `core/workspace` opens, imports, updates, deletes and closes them one at a time, in the order asked
  (`inWorkspaceOrder`), and one is open at most. `app.open` says which: `app.open.get(id)`, or
  `currentWorkspace(app)` for whichever is. Its `connection.ts` alone holds a SQLite connection, and
  nothing outside the area imports it.
- What a workspace is built with (`WorkspaceOptions`: the keychain, the network, the migrations) is
  an argument of what opens, creates or imports one, never on `AppScope`, which most commands take. In
  IPC only `workspaceBuildingProcedure`'s routes see it.
- The time is `ws.now()` (`app.now()` outside a workspace, the same clock), which a test fixes
  (`testScope(db, { now })`, `testAppScope({ now })`): never `new Date()` or
  `Date.now()`, nor a `now` option of a function's own. A command reads it once for all it stamps. A
  query that needs it takes a slice with `db` and `now` (`TaskRead`), and a pure function or a helper
  takes the time. What stays outside it is in `docs/core/redesign.md` ("The clock").
- Anything that talks to a provider goes through the gate (`core/integrations/gate.ts`:
  `withSource`, `forEachSource`, `withProvider`) and takes `ProviderAccess`. Only `core/integrations`
  reads `ws.integrations`.
- What is outside any workspace takes the app's scope instead (`AppScope`, in the same file:
  `getSetting(app, path)`, `openWorkspace(app, workspaceOptions, id)`), and announces on
  `app.changes`. The updates take a scope of their own (`UpdateScope`, `core/updates`): it reaches the
  network, which `AppScope` never does, and is there when DevBrain could not be loaded. It shares the
  app's changes, jobs and clock. `openApp` returns it for the DevBrain folder. It is `ctx.app` in a route, `ws.app` in a workspace's function and `testAppScope()` in a test.

`core/shared` holds what several areas use (`Db`, errors, change listeners, pagination, dates);
`core/local` reads and writes files on disk.

## Database access

better-sqlite3 is synchronous: every query runs on the main process and returns when it is done.
Awaiting one blocks just as long, and only opens a gap where other work can run between a check
and the write after it.

- End every Drizzle query with `.all()`, `.get()` or `.run()`; never `await` one. Put writes that
  must commit together in a `db.transaction`, which is synchronous too.
- A method returns a Promise only when it does real async work: file I/O (note files), the network
  (providers, OAuth) or encryption. One that only reads or writes rows is synchronous.
- Drizzle's types stay in `src/main/db/schema`. A signature elsewhere never names a row type
  (`typeof tasks.$inferSelect`, or an alias of one): it uses a type from `@common/types`, or one
  core names (an interface of the columns it reads, which it then selects). It takes the database
  or a transaction as `Db` (`src/main/core/shared/db.ts`). A helper takes a query type (`SQL`,
  a table) only when it builds part of a query other queries use, such as `isLinked`.

## Change events

An area tells other code what it changed on its workspace's one stream, `ws.changes`
(`ChangeListeners`, `src/main/core/shared/changes.ts`), and the app's areas on `app.changes`. Never a
listener set or a callback option of its own:

- A command emits where it is, once its rows are written, in a transaction or not:
  `ws.changes.emit({ area: 'task', type: 'created', task })`.
- An area's changes are a discriminated union with a `type`, in its `types.ts`, added to `Change`
  with its `area` (`src/main/core/scope.ts`). They carry ids and rows, never credentials.
- A listener only reports (the `ChangeTracker`) or starts work of its own (the sync scheduler). What
  must happen because of a write is a direct call in the command, such as removing deleted items
  from search in the same transaction.
- A listener that throws is logged by its error class only and never fails the call.
- Nothing in core exposes listeners but `ws.changes` and `app.changes`. A listener of either checks the
  `area` it is for: every area's changes reach it.
  `{ logger }` sends a throwing listener's line to that logger, and `{ report }` replaces the line with
  one that adds context (an open workspace's names a sync change's source).

## Design system

**The code is the design system's single source of truth.** That is, in this repo:

- `docs/design-system/tokens.json`: every token (generated into `src/renderer/styles/tokens.css`,
  and its spacing and sizes as pixel numbers into `src/renderer/styles/tokens.ts`, with
  `npm run tokens`; never edit either).
- `src/renderer/components/`: the components (conventions in its `README.md`), with their
  Storybook stories as the browsable catalogue (`npm run storybook`; `Screens/*` rebuild the
  designed screens).
- `src/renderer/components/ui/icons.ts`: every icon the app draws, under DevBrain's names
  (`Tasks`, `Filter`, `Delete`). Code imports icons from it, never from the icon set (`@hugeicons/core-free-icons`;
  ESLint enforces it); a new icon is added there.
- `docs/design-system/README.md` and `docs/design-system/components/<Name>.md`: the rules and each
  component's guide, describing what the code does.

A design change lands in all three in the same change: the component, its stories and its guide
(and `tokens.json` for a token). Everything else follows the code and is not authoritative:

- The Figma file (key `w9WtYAUXkkzqKIMAzFo08I`) is where new designs start. Once built, the code
  wins; where they disagree, update Figma, not the code (unless the change is a deliberate redesign,
  which then lands in the code and its guide).
- The Claude design-system page (https://claude.ai/artifact/9ZGwb8KzWqLyDsnPnoTLav) is a published
  copy, to be synced from the code. It currently predates the Figma audit (Nov 2026) and is out of
  date.
- `docs/design-system/reference/` (the stand-in bundle behind that page) is superseded by the
  components and Storybook and out of date; don't build from it.
- `docs/design-system/archive/` holds superseded systems; don't build from them.

## Copy

`docs/copy.md` is the guide to every word the app shows: straight quotes (`'` and `"`, never
curly ones: a test holds the code and the website to it), sentence case, one name per thing ("Move to trash",
"Delete forever", "Favorite"), "Couldn't <verb> the <thing>" for a failed write and "<Things>
couldn't be loaded" for a failed read, and when a toast is the right feedback (`Toast.md`, "When
to toast": only for what the user can't see). New copy follows it, in the voice under "Website ›
Voice"; a new term or pattern is added to it.

## Rich text

Every place the user writes or reads markdown uses `RichTextEditor` (`src/renderer/editor`), TipTap
with markdown in and out. Pages and design-system components render it directly: the app's actions
("@" search, opening links and items, Turn into task) reach every editor through
`EditorHostProvider`, which the workspace's route fills for its pages, and `useModals` for their dialogs
(`WorkspaceEditorHostProvider`, `src/renderer/shared/components`); an editor's own props say what
is its own (`ownerId`, `newTaskOptions`, the "/task" opener `openNewTaskDialog`) and draw its pills
(`entityPill`: pages pass `WorkspaceEntityPill`, and a component that draws an editor takes it as
a prop). Storybook
and the editor's tests provide a fake host. `docs/editor.md` says what it reads and writes, what a save changes, and
how to add an element. A new element needs a round trip case in
`src/renderer/tests/editor/markdown.test.ts`. Before changing how markdown is read or written
(`src/renderer/editor/markdown`), read `docs/editor/markdown-layer-maintenance.md`: what the layer
promises, and the checks to run.

## Loading data in components

A component draws something. Never write one that renders nothing (or only its children) to load
data or run an effect, and passes what it got up through a callback or an effect: the parent then
holds a copy of the data that lags the cache by a render, and draws a frame without it.

- Load data with hooks in the component that draws it: `useQuery`, `useInfiniteQuery`, or a
  custom hook wrapping them.
- For a list of queries whose length varies (one per group, per column), use `useQueries` in the
  parent. It has no infinite form: page by giving each query the number of pages to load, not by
  mounting a component per query. A grouped list does this through `useGroupedPages`
  (`shared/hooks`), as the tasks, notes and projects group views do.
- An effect tied to something drawn (a heading coming into view) goes in the component that draws
  it, not in a wrapper around it.
- Draw an item from a read of that item, never by finding it in a list read for something else.
  A list is paged, so the item may be on a page not loaded, and the list may not be loaded yet,
  which draws a placeholder ("Workspace", the default colour) for a frame. The open workspace is
  `workspaces.current`, any other `workspaces.get`. What an item shows of a related one comes with
  it, as a task carries its `project` and an event its `calendar`. Finding a row in the list you
  draw (a picker's options, a row's menu) is fine.
- Never load every page of a list. A part shows the pages it has and loads the next as it is
  reached; what it needs beyond them it reads by id (a filter's chosen projects, `projects.get`), asks core to
  search (a picker's `search.search`), or asks core to filter (the group view's project groups,
  `withTasks`).
- A loader's priming is gone once nothing has drawn the query for `gcTime` (5 minutes), and a
  route already shown reruns its loader in the background, without waiting. Small queries drawn
  app-wide that a part draws again on mounting (the workspaces, the settings) are kept for good:
  `seedQueryCache` gives them `gcTime: Infinity`.

## Dialogs

A page shows a dialog with `useModals().open((props) => <MyDialog {...props} />)`
(`src/renderer/app/modals.tsx`), not with open state of its own or a callback passed up to whoever
renders it. The dialog spreads `props` onto `Dialog` or `AlertDialog`, closes with
`props.onOpenChange(false)`, and is removed once its closing animation ends. The root layout holds
them, inside the router and the query client, and drops them all when a workspace switch starts.
Opening one closes the sidebar's drawer (`useModalShown`, in `AppLayout`).
Components in `src/renderer/components` stay controlled (`open`, `onOpenChange`); `useModals` is
for pages.

## Sheets

A page shows a task, a note or an event beside itself with `useSheet`
(`src/renderer/sheets/use-sheet.tsx`). The page defines the params, as it does its others,
and the hook does the rest. `docs/renderer/routing.md` ("Sheets") is the design note.

- The URL's `sheet` param holds the item's id, and the prefix says its kind. The route's schema
  lists the kinds its page shows (`sheet: sheetParam(KINDS)`); don't add another param for a sheet.
  The calendar's `originalStart` (the occurrence of a series shown) is the only companion.
- The page gives the hook what its schema read, `useSheet({ id: search.sheet, kinds: KINDS })`,
  opens an item with `sheet.show(id)` and draws `{sheet.render()}`. It imports no sheet component
  and navigates nowhere itself.
- Showing an item, showing another and closing each push a history entry. Never go Back to close
  one, and keep nothing about a sheet in the history's state.
- A page that can't show a sheet doesn't read the param (it is left out of the schema, or of what
  the page resolves); nothing navigates to remove it.
- Everything about sheets lives in `src/renderer/sheets`, not in a feature, as several features'
  pages show them; the param's schema helper is `shared/lib/sheet.ts`.
- A sheet's content (`TaskSheet`, `NoteSheet`, `EventSheet`) draws a `SheetHeader` and a
  `SheetBody`, loads its own data, and opens a linked item in the same sheet through its `sheet`
  prop (`show`, `close`, `accepts`), passed down as a prop, not through a context. `EntitySheet`
  picks the content by the id's prefix: a new kind of sheet is added there.
- The page's loader reads the sheet's item: `sheet` is in the route's `loaderDeps`, and the
  loader gives `loadPage` `primeSheet` (`sheets/load-sheet.ts`) beside its own reads, which primes
  what the item's sheet draws from. The router keeps the page as it was until then (100ms at
  most), so a sheet usually draws whole on its first frame, with no skeleton and no section
  arriving late; slower, it opens on its own loading state. A query a sheet's section adds is added
  to `primeSheet` too; the content still reads its own data, with the same queries.
- An event is saved explicitly: its changes are a draft held by `useSheet` (`eventDraft`,
  `features/calendar/lib/event-draft.ts`) until Save, which writes them as one edit. A new editable
  field of an event goes in `EventFields`, never a save of its own. Leaving a draft asks, through
  the hook's one `useBlocker`.
- A change to how sheets behave is covered in `src/renderer/tests/routing` (×, Esc, Back after a
  close, another item, a link-opened sheet).

## Settings

A setting is stored in one of two files, each with its own schema in `src/common/types`, defaults,
a typed write by dot path and a change event. It lives in exactly one of them: a global setting is
never overridden per workspace.

- **The settings file** (`settings.json` in the DevBrain folder; `appSettingsSchema`,
  `getSetting`/`setSetting` in `core/settings`, over the app's scope; `settings.get`/`settings.set`,
  `useSetSetting`): how DevBrain behaves in every workspace (theme, time format, default views).
  Shown in Settings under **All workspaces**. A workspace's function reads one with
  `getSetting(ws.app, …)`.
- **The workspace's manifest** (`workspace.json` in its folder; `core/workspace`,
  `workspaces.current`): the workspace's identity (name, colour) and its own `settings`
  (`workspaceSettingsSchema`, `setWorkspaceSetting`, `workspace.setSetting`,
  `useSetWorkspaceSetting`), such as whether its calendar shows tasks. They move with the folder.

Choosing where a new one goes:

- It depends on the workspace's content (what shows, its accounts): the workspace's settings. It
  is how the user likes the app anywhere: the settings file.
- One set once goes in Settings, under **Current workspace** or **All workspaces**. One changed
  while looking at a page (a Filter's tick) is changed on that page, and need not be listed in
  Settings.
- A property of one row (a calendar's visibility) stays a column on that row.
- A manifest value added after version 1 is optional when read and falls back to its default; a
  wrong one never costs the workspace its name (`settingsOf` in `manifest.ts`).

## IPC

The renderer reaches core through the typed tRPC router in `src/main/ipc`, run over Electron IPC.
`docs/ipc/design.md` describes it and ends with a checklist for adding a route.

- Core never imports from `src/main/ipc`: the IPC layer depends on core, not the other way round.
- Main answers only the app's own page: a new `ipcMain` handler checks `isAppSender`
  (`src/main/runtime/security.ts`) first, as `attachRouter` does. `docs/security/electron.md` maps
  Electron's security checklist to the code; a change to the window's defences updates it.
- The renderer imports from `src/main` as a type only (`import type { AppRouter }`); ESLint
  rejects a value import. Runtime values both sides need (enums, error codes, schemas) live in
  `src/common`.
- What a route takes or returns (`Task`, `Page<T>`, `AppSettings`, …) and the enums it uses are
  defined once, in `src/common/types`, and imported from `@common/types` by core and the renderer
  alike. Database rows, service options and sync's provider shapes stay in core. `src/common`
  never imports `src/main`, Drizzle, Electron or Node (ESLint enforces it).
- Every call names the workspace it is for in its envelope, so no route on a workspace's data lists it
  as an input. Code for a workspace's data calls with its client, which names it on every call:
  `useWorkspaceApi()` in a component or hook, the route's context in a loader, the first argument of a
  query helper. The app's client (`@renderer/ipc`'s `trpc` and `ipc`) is only for what belongs to no
  workspace: the settings, the workspaces, the app and its updates, the notifications check, in a workspace's page too
  through `shared/api/app.ts` (`settingsQuery`, `readSettings`, `readOpenWorkspace`) and the hooks
  over it (`useSettings`, `useOpenWorkspace`), as a workspace's client has no router of those. A workspace's
  query keys start with its id: read a cached query's key with `readRouteKey`
  (`src/renderer/ipc/query-keys.ts`), never by position. A page's loader takes a `WorkspaceContext`. `wsProcedure` runs the route against that
  workspace or fails with `workspace_not_open`; a call never opens one, and a route on a
  workspace's data never reads `currentWorkspace(ctx.app)` in its place.
- Handlers return core's data as it is: one call to a function of core's, with an input schema, and
  no reshaping or extra lookups.
- A write the renderer must hear about is announced by core (`ws.changes` or `app.changes`),
  never by a route: the `ChangeTracker` (`src/main/ipc/changes.ts`) only hears core's events.
- A new core change type must be mapped to its `ChangedEntity` list in the `ChangeTracker`
  (`entitiesOfChange`, or `entitiesOfAppChange` for one on `app.changes`), and a new router added to
  `ENTITIES_READ_BY_ROUTE` (`src/renderer/ipc/query-invalidator.ts`).

## Renderer layout

`src/renderer` is organised by feature, with code used by several features in `shared`:

- `app/`: what starts the window and holds every page: the router (`router.tsx`), the root
  layout, splash and error pages, `theme.tsx`, `modals.tsx`, `workspace-route.ts`.
- `layouts/workspace/`: the shell around a workspace's pages (`AppLayout`, the sidebar, the
  workspace menu, the app-wide commands).
- `features/<feature>/`: one per area (tasks, notes, projects, calendar, home, search, settings,
  integrations, trash, onboarding, workspaces), each split the same way:
  - `api/`: `queries.ts` (query options and keys), `loaders.ts`, `search.ts` (search params),
    `route-api.ts`;
  - `page/`: the page components a route renders (`TasksPage`, `TaskPage`), and a style module
    only they use;
  - `hooks/`: its `use-*` hooks;
  - `components/`: the pieces of its pages: dialogs, menus and views, in subfolders by
    part (`create/`, `detail/`, `menus/`, `views/`);
  - `lib/`: plain functions with no React (grouping, ranges, parsing).
    A feature may import another's `api`, `hooks` or `components` (tasks' menus are used across
    pages); when something is used by many, move it to `shared` instead.
- `sheets/`: the sheets beside a page, which several features' pages show: `useSheet`,
  `EntitySheet`, and the content for each kind (`TaskSheet`, `NoteSheet`, `EventSheet` and their
  pieces). Like a layout it builds on the features, so it may import their `api`, `hooks`,
  `components` and `lib`; `shared` never imports it or a feature (ESLint enforces it).
- `shared/`: `hooks/`, `lib/` (including `workspace/` and `calendar/`), `components/` (app
  components that need IPC or the router; plain UI goes in `src/renderer/components`) and `api/`.
- `components/`, `editor/`, `keyboard/`, `ipc/`, `routes/`, `styles/`, `assets/`: as described in
  their own sections.
- `tests/`: mirrors the folders above (`tests/features/<feature>`, `tests/shared`, `tests/app`);
  `tests/routing` holds the route tests and their fake main.

Import across folders with the `@renderer/*` alias (`@renderer/shared/hooks/use-confirm`); within
one feature (or within `shared`, `app`, a layout) import relatively.

## Routing

The renderer routes with TanStack Router: file routes in `src/renderer/routes`, generated into
`src/renderer/routeTree.gen.ts` (checked in; `npm run routes` regenerates it), pages in
`src/renderer/features` (see "Renderer layout"). `docs/renderer/routing.md` is the design note.

- **The URL names the workspace.** Every page in a workspace is under `/app/$workspaceId/…`; add new
  pages there (`routes/app/$workspaceId/<page>.tsx`; a folder's layout is its `route.tsx`), never
  at `/app/<page>`. Link with
  `params: { workspaceId }`. The only pages outside one are onboarding (`/onboarding/*`) and Create
  workspace (`/workspaces/new`), drawn in an `AppShell`; inside a workspace it is a `WorkspaceShell`.
- **Only `/app/$workspaceId` opens a workspace** (its `beforeLoad`, `openWorkspaceOf`). Nothing else
  calls `workspaces.open`: to switch, navigate to the workspace's link (`/app/<id>`). The renderer
  never chooses a workspace on its own; main picks the window's first URL (`initialRoute`).
- **Loaders read the open workspace.** A page's loader only primes React Query
  (`queryClient.query({ ...options, staleTime: 'static' })`) and runs after the workspace is open;
  it never opens one, and needs no check of its own: a preload into another workspace is stopped
  before it runs.
  - `ensureQueryData`, `fetchQuery` and `prefetchQuery` are deprecated. To start a read without
    waiting, use `query(…).catch(noop)`.
  - A query that changes with no navigation and can be off screen when it does (the workspace
    lists) is primed with `staleTime: Infinity`: `'static'` would draw it as it was after it was
    marked out of date.
- **One loading rule for every page.** Its loader is `loadPage` (`shared/api/loaders.ts`): it
  starts the page's reads (and its sheet's, `primeSheet`) and waits for them `PAGE_LOAD_WAIT_MS`
  (100ms) at most, never failing. Then the page draws itself: its frame at once, and whatever
  hasn't arrived in its own loading state, from its components' skeletons. No route has a pending
  page but the workspace's splash. A page suspends only on what is always there, through the hooks
  that say so: `useSettings` and `useOpenWorkspace` (`shared/hooks`). Anything else it reads with a plain query, and a detail page
  shows its own not-found. `tests/routing/pending.test.ts` holds
  every page to it; `docs/renderer/routing.md` ("Loading") is the design note.
- **Errors follow the same rule.** A read that fails shows its error where what it read would have
  drawn (`LoadError`, `shared/components`), with Retry reading that again, and the page's frame
  stays; a page never throws a failed read to the route. `RouteErrorPage` is only the safety net
  for a render that throws. `tests/routing/errors.test.ts` covers it; `docs/renderer/routing.md`
  ("Errors") is the design note.
- **One router**, made once in `main.tsx` (`createAppRouter`), never made again or unmounted. Tests
  make one per test over memory history and the fake main (`src/renderer/tests/routing`).
- **One splash**: `/app/$workspaceId`'s pending component, shown while it opens a workspace
  (`SPLASH_DELAY_MS` in, so a load that opens nothing never flashes it). The old workspace's page
  stays mounted under it, hidden, and the route remounts on a new workspace (`remountDeps`). Don't
  add a second loading screen for a switch, and keep the root free of a `beforeLoad`: one there
  stops the splash showing at startup.
- **A saved page names its workspace** (`lastPageSchema`); main keeps one per workspace. Don't send
  the location over IPC.
- **Each page declares its own title and actions.** A page component renders a `Page`
  (`src/renderer/components`) with its `title` ("Tasks", the task's title, "Settings › General"),
  shown in the title bar's search field and, after the workspace's name ("Acme › Tasks", from the
  shell's `workspaceName`), as the window's title, and its `actions` (a detail page's star and "…"),
  or none. There are no breadcrumbs. The workspace layout holds nothing of the page's; `Page` itself puts both in the
  window's title bar (`WorkspaceShell`'s `locationContainer` and `titleBarContainer`), so a page
  never fills a slot of its own.
- **Settings has its own sidebar.** Under `/app/$workspaceId/settings/…` the workspace layout gives
  the shell `SettingsSidebar` (Back to app, then a page per section) in place of `AppSidebar`. List
  a new setting under **Current workspace** when the workspace stores it (its database, its
  accounts) and under **All workspaces** when the settings file does, so it is clear which one it
  changes.
- Route files stay thin (`params`, `validateSearch`, `beforeLoad`, `loader`, a page component).
  `src/renderer/components` stays the design system: its components never import IPC, the router,
  React Query or app code themselves, nor does the editor (ESLint enforces both). Behaviour that needs
  the workspace reaches them through a context the app provides, at its root or around a workspace's pages, as the date formats
  (`FormatProvider`), the pills' hover cards (`PillHoverCardsProvider`) and the editor's host
  (`EditorHostProvider`) do, so a component renders the editor itself rather than taking it as a
  slot.
- When a TanStack upgrade fails `src/renderer/tests/routing/tanstack-behaviour.test.ts`, the
  routing note says which part of the design relied on it.

## Releasing and updates

`docs/releasing.md` is the single description of how a version is numbered, built, signed,
published and updated to; change it with anything below.

- A release is `npm version` and a pushed tag: `.github/workflows/release.yml` builds every
  platform, checks each packaged app and drafts the GitHub release, which the owner publishes.
  Never push a version tag or publish a release without the owner's go-ahead; run the workflow by
  hand for a dry run.
- `electron-builder.yml` says what ships. A dependency Vite leaves external
  (`vite/main.config.ts`) needs its line in `files`, or the packaged app fails to start:
  `npm run smoke:packaged` (after `npm run compile`) checks the packaged app, as CI does.
- `artifactName` there is a contract with `website/src/lib/releases.ts`, and the app's id and
  name (`appId`, `productName`) never change after a release.
- Installed copies update through `core/updates` (its checks on the schedule of
  `src/main/runtime/updates`), over
  electron-updater and the repository's GitHub releases. A change to when it checks, what it
  sends or what the user is told updates the privacy policy and the install docs too.
  `npm run test:update` tests an update end to end on Linux.
- The icons in `build/` are drawn by `npm run icons`; never add hand-made artwork.

## Website

`website/` is the public site (home, download, changelog, user docs, privacy policy, terms, 404): Astro
with Starlight, its own npm package and lockfile, hosted as a static site. `website/README.md`
covers building, hosting and how releases reach it.

- It imports the app's `tokens.css` and logomark rather than copying them: style it with the
  theme variables, and a token change reaches it through `tokens.json` like any other.
- Installers stay on GitHub Releases; the site reads them when it's built. A change to
  `artifactName` in `electron-builder.yml` needs one in `website/src/lib/releases.ts`.
- Its docs are for users (what the app does, in the UI's words); `docs/` stays the design notes for
  building DevBrain.
- Its screenshots of the app are taken from the built app by `npm run website:screenshots`, over
  the hand-written showcase workspace (`scripts/setup_showcase_workspace.mts`), never by hand.

### Voice

Copy on the site (and in the app's own words to users) follows what DevBrain is: **a local-first,
personal second brain for developers.**

- **Personal, not collaborative.** It's one developer's tool for their own work: "your tasks",
  "your notes". Never teams, sharing or collaboration.
- **What it's for:** a clear picture of what you're working on and when, and being able to pick
  your work back up ("If you woke up tomorrow with no memory of your work, could you ramp back
  up?"). Easy to put things in, easier to find them and to take them out.
- **Quiet and direct,** like the app: short sentences, plain words, no hype or exclamation marks.
  Say what it does, then stop.
- **Its ideas, not their jargon.** It draws on Getting Things Done and the second-brain method;
  "second brain" is ours to use, but don't lean on GTD terms (contexts, inboxes, PARA).
- **Privacy is a fact, not a slogan:** local, offline, plain Markdown on disk, no account, no
  server. Never imply sync or backup DevBrain doesn't do, or integrations it doesn't have (Linear
  and Google Calendar today, not "all your dev tools").
- **No AI claims.** DevBrain surfaces things from the connections you make (Home, Up next, a
  project's health); don't describe that as AI.

### Keeping it in step with the app

The site describes the app, so a change users can see lands with its website changes **in the same
pull request**, as a design change lands with its stories and guide. Before finishing an app change,
go through this list:

- **UI on a page the screenshots show** (`PAGES` in `e2e/screenshots/website.screens.ts`: the pages
  the home page and the docs show, from Home and the task list to search, settings and integrations): run
  `npm run website:screenshots`, look at the new captures and commit them. Check that the home page's
  close-ups (`crop` in `website/src/pages/index.astro`) still frame what their text describes, and
  move a crop that doesn't. If the change needs data the showcase workspace lacks, or makes it look
  wrong, change the showcase workspace, not the capture.
- **A feature added, changed or removed, or its UI text renamed:** update the user docs
  (`website/src/content/docs/docs/`) and any copy on the home page that describes it (the tour, the
  close-ups, the feature cards and the integrations card's drawn rows). The site never claims what
  the app doesn't do: check a claim against the code.
- **What the app sends over the network or stores** (a new integration, an OAuth scope, a host it
  contacts, telemetry, crash reports, update checks, remote content): update the privacy policy
  (`website/src/pages/privacy.md`) and its `updated` date before the change ships. A Google scope
  goes in its table of permissions and must keep to Google's Limited Use rules. A new third-party
  service also goes in the terms (`website/src/pages/terms.md`).
- **An integration's logo or the app's brand assets:** two of the site's marks are copies of the
  app's in `src/renderer/components/entities/ProviderLogo/marks.tsx`: Google Calendar's logo
  (`website/src/assets/brand/google-calendar.svg`) and GitHub's mark
  (`website/src/components/GitHubMark.astro`); change both. The home page's drawn rows also copy two app glyphs: the in-progress circle
  (`website/src/components/InProgressIcon.astro`, from `CoreCircle`) and the priority gauge
  (`website/src/components/PriorityIcon.astro`, from `PriorityIcon`); change those with the app's too.
  The home page also draws the ⌘K search (`.palette` in `website/src/pages/index.astro`, from
  `ui/Command`'s `CommandDialog`): restyle it when the palette's look changes. The logomark and Linear's mark are read
  from the app. Other icons are Hugeicons', from `@hugeicons/core-free-icons` at the app's version
  (upgrade the two together), listed in `website/src/lib/icons.ts` under the app's names and drawn
  by `Icon.astro`: a name both have points at the glyph `src/renderer/components/ui/icons.ts`
  gives it, so a change of glyph there lands in both.
- **Platforms, installers or how DevBrain is installed and updated:** update the download page, the
  install docs and `releases.ts`.

Then run `npm run check` and `npm run build` in `website/`. After a release, rebuild the site by
hand (`website/README.md`).
