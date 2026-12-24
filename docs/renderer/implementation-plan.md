# Renderer: implementation plan

The design system (`src/renderer/components`, with every designed screen rebuilt in Storybook under
`Screens/*`) and the main process (core services, the typed IPC router, change propagation) are
done. This plan turns the renderer from the test bench in `src/renderer/App.tsx` into the app:
routing with TanStack Router, a page per route wired to the IPC router, and the flows between them.
It also lists what main has to add or change for those pages (§ Main-process changes).

Sources: the Figma file (`w9WtYAUXkkzqKIMAzFo08I`, page "v2 Screens", node ids cited as `7158:6266`),
the `Screens/*` stories, `docs/design-system/README.md`, `docs/ipc/design.md` and
`docs/follow-ups.md`. Where Figma and the code disagree, the code wins (see `CLAUDE.md`).

> **Status:** milestones 1 (router foundation) and 2 (onboarding) are built, and milestone 3's
> app pieces (the keyboard layer mounted with the list keys as commands, `useOpenEntity`,
> `useRecordView`, `useMutationErrorToast`, `useConfirm`, `useMoveToTrash` with its Undo toast,
> Recents, Favorites and sync in the sidebar, the page header slot, `FormatProvider`) and
> milestone 4 (Tasks: list, group and board views, the task sheet, the task page, Create task and
> Create subtask), milestone 5 (Notes: list and cards, the note page with autosave and its tasks,
> `useEntityResolver`), milestone 6 (Projects: list and cards, the project page with its tabs,
> Create project), milestone 7 (Calendar: week, day and month from the URL, the visibility filter,
> the right panel, the event sheet with occurrence editing, Create event), milestone 8 (Home),
> milestone 9 (⌘K search, with R1) and milestone 10 (Trash, Integrations, Settings) are built, with
> the
> **URL-driven workspace model** ([routing.md](routing.md)): every page in a workspace is under
> `/app/<its id>/…`, main picks the window's first URL, and switching is navigating. Revised after
> review (Nov 6 2026): FullCalendar for the calendar, `/app/trash`, a create-workspace dialog
> inside the app, no Help link yet, and a keyboard layer built for the coming Vim mode. Where this
> plan writes `/app/tasks`, read `/app/$workspaceId/tasks`.

### How this plan was made

The plan came out of one exploration session
([session link](https://claude.ai/code/cshk_01P34MGc8FA2hC6HZwUZeYmjY3M4bEESad8nCgnjXMDDFx)), which
surveyed three things in parallel and checked the claims the plan rests on against the code:

- **The renderer**: every component and its props, the `Screens/*` stories and which frames they
  use, `src/renderer/ipc`, the editor, and the tests. Finding: no router, and components take
  display props, not core rows.
- **Main and IPC**: every procedure in `src/main/ipc/routers`, the core services behind them, the
  workspace lifecycle, settings, and the open items in `docs/follow-ups.md`. Finding: no route reads
  a note's content (`NoteService.readContent` is unexposed), `state.lastPage` is never used, and
  `tasks.create` requires a due date.
- **Figma** (read only): every frame on "v2 Screens", with node ids, and the flows they imply (which
  details are pages, sheets or dialogs; the shortcuts sheet; the Vim mock).

## Contents

1. [Decisions](#decisions)
2. [Where things stand](#where-things-stand)
3. [Route tree](#route-tree)
4. [Router setup](#router-setup)
5. [Search params](#search-params)
6. [Data: queries, lists, components](#data-queries-lists-components)
7. [App-wide pieces](#app-wide-pieces)
8. [Pages and flows](#pages-and-flows)
9. [Main-process changes](#main-process-changes)
10. [Milestones and PR breakdown](#milestones-and-pr-breakdown)
11. [Testing](#testing)
12. [Open questions](#open-questions)
13. [Out of scope](#out-of-scope)

## Decisions

| Area                               | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router                             | `@tanstack/react-router` with file-based routes (`@tanstack/router-plugin/vite`) in `src/renderer/routes`, generating `src/renderer/routeTree.gen.ts`, which is checked in, formatted and linted as generated. No automatic code splitting: the bundle loads from disk, so splitting only adds work.                                                                                                                                                                                                                                                                                                                                                                                              |
| History                            | **Hash history** (`createHashHistory`). The production page is one file (`index.html`, at `devbrainapp://app/`), where browser history paths don't resolve on reload; the hash keeps the location across a reload (⌘R, a crash restore) and in devtools. Memory history would lose it.                                                                                                                                                                                                                                                                                                                                                                                                            |
| Paths                              | Snake case, as the project uses elsewhere, with the spelling fixed: `/onboarding`, `/onboarding/choose_workspace`, `/workspaces/new`, `/app/...`. Path params use the entity's prefixed id (`tsk_…`, `prj_…`, `nte_…`), validated with the same prefixes `zId` checks.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Param values                       | Snake case too (`data_storage`, `not_started`, `in_progress`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Search params                      | Validated per route with Zod v4 (already a dependency; TanStack Router accepts Standard Schema), each field `.optional().catch(undefined)`. Without the `catch`, one bad value (a link saved before a param's values changed, a typo, a removed option) makes `validateSearch` throw, and the whole page renders the error screen. With it, that one field falls back to its default and the rest of the URL still applies. The fallback is `undefined` rather than a literal default because a missing param means "the setting's default" (e.g. `tasks.defaultView`), read at render: so a default is never written into the URL, and changing the setting changes every URL without the param. |
| Data                               | React Query stays the cache, through `trpc.*.queryOptions()` as today. Route loaders only _prime_ that cache (`queryClient.query({ ...options, staleTime: 'static' })`: the cached data if there is any, else a fetch), so a page renders with its data on the first frame and a missing entity becomes the route's not-found. The router keeps no cache of its own (`defaultPreloadStaleTime: 0`). Freshness stays with the query invalidator: nothing in a route invalidates by hand.                                                                                                                                                                                                           |
| Router context                     | `{ queryClient, trpc, ipc }`, typed with `createRootRouteWithContext`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Entity components                  | The entity and list components take **core's own shapes**: a `TaskListItem` goes straight into `TaskRow`, with no mapping step. Each component's props are a `Pick` of the shared type it draws (`Pick<TaskListItem, 'title' \| 'status' \| …>`), and it derives and formats what it draws (overdue, "Today", 10:30 AM) from a `FormatProvider` that supplies `now` and the time format. Needs the shared types and enums moved to `src/common` (X1). See [Entity components take core's shapes](#entity-components-take-cores-shapes).                                                                                                                                                           |
| Dates                              | **luxon**, already a dependency and what core uses: relative and calendar dates, locale formats, 12/24 hour. No hand-written date formatting.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Virtualization                     | Every list and grid that can grow is virtualized with **`@tanstack/react-virtual`**: tasks (list, group, board columns), notes, projects, trash, search results. See [Virtualized lists](#virtualized-lists).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Detail presentation                | As designed: tasks, projects and notes are pages; a task opened from the board and an event opened from the calendar show in the docked `Sheet` beside their list, addressed by the `sheet` search param (routing.md, "Sheets"). On their pages, a task's note and a note's tasks open in the same docked sheet, by the same param.                                                                                                                                                                                                                                                                                                                                                               |
| Workspaces in the URL              | **Built (milestones 1–2).** Every page in a workspace is under `/app/$workspaceId`, and `/app/$workspaceId` opens the workspace its URL names when it isn't open. Main picks the window's first URL (the last workspace, or its last page); the renderer never decides which workspace to open. Switching is navigating; Back and Forward across workspaces reopen them. See [routing.md](routing.md).                                                                                                                                                                                                                                                                                            |
| Splash                             | **Built.** `/app/$workspaceId`'s pending component, shown `SPLASH_DELAY_MS` (50ms) into an open: at startup and on a switch, never for a load that opens nothing (a reload, onboarding, Back from Create workspace). The open takes 600ms at least, so a quick one doesn't flicker. The old page stays mounted, hidden, under it; its queries don't refetch, as the invalidator removes their data; the route remounts on a new workspace (`remountDeps`). No boot route: startup is the same flow on the first load.                                                                                                                                                                             |
| Not in the route list but designed | `/app/integrations` (in the sidebar nav, Figma `7164:13117`). ⌘K is a dialog, not a route. The sidebar's Help item opens the keyboard shortcuts; Welcome's "What's a workspace?" link has nothing behind it yet and is drawn disabled.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Trash                              | The route is **`/app/trash`**, matching the UI and `docs/deleting.md`. Core still says archive (`archive` router, `listArchived`); the code rename is its own follow-up (E2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| New workspace                      | Create workspace is a page of its own, `/workspaces/new` (an `AppShell`, no sidebar), from Welcome and from the app's workspace menu, where the open workspace stays open behind it until the new one is created. It replaced the in-app dialog (Figma `7760:61527`, now out of date). See routing.md, "Create workspace".                                                                                                                                                                                                                                                                                                                                                                        |
| Calendar rendering                 | **FullCalendar 7** (`@fullcalendar/react` with its `timegrid`, `daygrid` and `interaction` plugins, and `@fullcalendar/rrule`), mapped per `docs/calendar/fullcalendar-adapter.md`. `TimeGrid` and `MonthGrid` are the visual spec: FullCalendar is themed to match them with tokens and draws `EventBlock`/`AllDayEvent` through its content hooks. See [Calendar](#calendar-appcalendar).                                                                                                                                                                                                                                                                                                       |
| Keyboard                           | One command registry and a keymap dispatcher of our own, with modes and key sequences from the start, so Vim mode is a second keymap rather than a rewrite. See [Keyboard](#keyboard-commands-keymaps-and-vim-mode).                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Where things stand

**Already built, and reused as is:**

- `src/renderer/ipc`: `trpc`, `ipc`, `queryClient`, `events`, `queryInvalidator` (with
  `ENTITIES_READ_BY_ROUTE`), the initial load context and `seedQueryCache`.
- `src/renderer/app/theme.tsx` (`workspace-opening.ts` was replaced by the
  root's splash, drawn in place of the page during a switch.)
- `main.tsx` bootstrap (error catching, invalidator, seeding, theme, `WindowFrameProvider`), now
  also making the one router and following outside changes.
- Every component, including `WorkspaceShell` (its `onBack`/`onForward`/`canGoBack`/`canGoForward`
  props are ready for the router's history) and `SidebarItem` (takes `render={<Link …/>}`).
- `RichTextEditor` with `useWorkspaceEditorHost` (search and `openUrl`), waiting for an
  `onOpenEntity` and a `resolveEntity`.

**Reused, but rebuilt into routes:** `App.tsx`'s splash logic and `WorkspaceMenu`, and the
compositions in `components/screens/*` (not their frames: the Calendar, Tasks and TaskDetail screens
use older hand-made frames; the Shell screens' `ScreenFrame` + `DemoSidebar` is the canonical one).

**Built in milestones 1–2:** the router (`src/renderer/app/router.tsx`, `routes/`, `features/`), with
`ToastProvider` mounted in the root route; `App.tsx` and `workspace-opening.ts` are gone.

**Missing:**

- Mappers from core types to component props.
- A route that reads a note's markdown (see Main-process changes, M1). This blocks the note page.

## Route tree

As built in milestones 1–2 (detail routes and search params come with their milestones):

```
__root                         toasts, splash (in place of the page), DevBrain unavailable, not found
├── /                          redirect: the open workspace, or onboarding
├── /onboarding                layout; with a workspace open, redirects to it
│   ├── /                      Welcome
│   └── /choose_workspace      Choose from all workspaces (paged)
├── /workspaces/new            Create workspace (from Welcome, and from the app over the open one)
└── /app/$workspaceId          opens the workspace its URL names; WorkspaceShell + sidebar + <Outlet/>;
    │                          its errorComponent says why an open failed
    ├── /                      index: redirect to the last page or the landing page
    ├── /home
    ├── /tasks                 ?view=list|group|board, filters, sort, ?sheet=tsk_…
    │   └── /$taskId
    ├── /projects              ?view=list|card, filters, sort
    │   └── /$projectId        ?tab=overview|tasks|notes
    ├── /notes                 ?view=list|card, filters, sort
    │   └── /$noteId
    ├── /calendar              ?view=week|month|day, ?date=YYYY-MM-DD, ?sheet=evt_…|tsk_…|nte_…
    ├── /trash                 ?tab=all|projects|tasks|notes
    ├── /integrations          redirect to /settings/integrations (it was its own page until Nov 2026)
    └── /settings              a page per section, with the settings' own sidebar (routing.md)
        ├── /                  redirect: /general, or an older ?tab=calendar|tasks|data_storage's section
        ├── /general, /integrations, /import-export          Current workspace
        └── /preferences, /tasks, /calendar, /data-storage   All workspaces
```

Files (`src/renderer/routes`), a folder per section. A folder's layout is its `route.tsx`; a
list and its detail are siblings in their folder (`tasks/index.tsx` beside `tasks/$taskId.tsx`,
with no `tasks/route.tsx`), so the detail does not render inside the list's component. The
placeholders are `app/$workspaceId/tasks.tsx` and so on; a milestone that adds a detail page moves
its list to `tasks/index.tsx`:

```
__root.tsx
index.tsx
onboarding/
  route.tsx                            layout
  index.tsx
  choose_workspace.tsx
workspaces/
  new.tsx                              Create workspace
app/$workspaceId/
  route.tsx                            layout
  index.tsx
  home.tsx
  tasks/index.tsx                      (milestone 4; now tasks.tsx)
  tasks/$taskId.tsx
  projects/index.tsx                   (milestone 6)
  projects/$projectId.tsx
  notes/index.tsx                      (milestone 5)
  notes/$noteId.tsx
  calendar.tsx
  trash.tsx
  integrations.tsx
  settings.tsx
```

Route files stay thin: `validateSearch`, `loader`, `beforeLoad`, and a component that composes a
page from `src/renderer/features/<feature>/`. Page pieces that are not routes (toolbars, the task
sheet, the event sheet, dialogs) live under `src/renderer/features/<feature>/` too, so the route
generator never sees them. `src/renderer/components/` stays the design system: presentational, no
IPC, no router (its ESLint layering already enforces no `@main`/`@common` imports there).

## Router setup

Built in milestone 1. [routing.md](routing.md) is the design note: the model, how a switch flows,
and the TanStack Router behaviours it relies on, each checked by a test.

### Install and build

- `@tanstack/react-router` 1.170.46, and as dev dependencies `@tanstack/router-plugin` 1.168.48
  and `@tanstack/react-router-devtools` 1.167.2, pinned exactly. The devtools load only in
  development (`import.meta.env.DEV`), so a production build drops them. Prettier stays pinned at
  3.8.4 (the plugin's install bumps it).
- `vite/renderer.config.ts` runs `tanstackRouter(routerGeneratorConfig)` before the React plugin;
  the config (`vite/router-generator.ts`) has no code splitting. The plugin runs on Vite 8.
- `src/renderer/routeTree.gen.ts` is checked in and ignored by ESLint and Prettier; `npm run
routes` regenerates it without a build.
- Storybook needs no change: the components never import the router.

### `src/renderer/app/router.tsx`

`createAppRouter({ history, context })` makes the router; `main.tsx` calls it once with
`createHashHistory()`, and the tests with memory history. Context:
`{ queryClient, trpc, ipc, splashMinimumMs }`.
Options: `defaultPreload: 'intent'`, `defaultPreloadStaleTime: 0`, no pending pages (every
loader is `loadPage`; routing.md, "Loading"), `NotFoundPage`,
`RouteErrorPage`, `scrollRestoration: true` and
`scrollToTopSelectors` set to the page's scroller on a new page (pages scroll inside `WorkspaceShell`,
not the window: a Home or document page in its `PageContent`, a list page in its list; routing.md,
"Scrolling"). `followOutsideChanges` moves the window on changes to the open workspace that come from
no navigation (a delete or close → `/onboarding`; another workspace opened elsewhere → its link).
`refetchOnWindowFocus` and `retry` are off on the query client: main reports every change, and a
read from main that failed fails again (`src/renderer/ipc/index.ts`).

### Root route (`__root.tsx`)

- `ToastProvider` and the dialogs (`ModalProvider`), around the page.
- **Dialogs dropped as a switch starts** (`useSwitchingWorkspace`). The splash isn't the root's:
  it is `/app/$workspaceId`'s pending component (see routing.md, "How a switch flows"). The root
  has no `beforeLoad`.
- **DevBrain unavailable** isn't a route: when the initial load context says
  `devBrainAvailable: false`, `AppWindow` draws "DevBrain couldn't open its data folder", with Show
  Log File (`app.showLogFile`), in place of the router.

### Boot

There is no boot route. Main opens the window on `#/app/<last workspace>` (or its last page with
"Reopen last page" on), or `#/onboarding` (`initialRoute`, `src/main/runtime/last-page.ts`).
`/app/$workspaceId` opens the workspace under the splash (its pending component); on a reload it
is open already, so nothing reopens and no splash shows. `/` (an empty hash) redirects to the open workspace or
onboarding. `workspaces.openLast` is removed.

The **landing page** is one function, `landingHref(settings, workspace, id)`
(`src/renderer/shared/lib/workspace/landing.ts`), used by `/app/$workspaceId/`: `WorkspaceInfo.lastPage` when
`general.openToLastPage` is on and it is that workspace's page (and not the index itself), else
`/app/<id>/<general.defaultLandingPage>`.

### Guards

- `/app/$workspaceId` `beforeLoad` opens the workspace its URL names (`openWorkspaceOf`)
  rather than guarding: there is no "no workspace open" state in it. Its id is checked as a
  workspace id (anything else is not found). A failed open is its `errorComponent`, by error code,
  with the way back.
- A preload (`preload: true`) into a workspace that isn't open throws `PreloadSkipped`,
  which ends the preload before any page's loader runs: a preload never opens a workspace.
- `/onboarding` `beforeLoad`: with a workspace open (Back from the app's first page), redirect to
  it. The sidebar's "New workspace…" opens the Create workspace dialog instead of navigating here.
- A workspace closed under the page (deleted, or closed elsewhere) arrives as `workspace.changed`,
  and the router sends the window to `/onboarding`.

### Remembering the page

Each workspace remembers its own last page, in its folder's manifest (`workspace.json`), so it
moves with the folder to another computer. Main saves it, and the renderer only reads it back.

- **The page names its workspace:** `/app/wsp_…/tasks?view=board` (`lastPageSchema`,
  `src/common/types/settings.ts`; `workspaceIdOfPage`). `WorkspaceService.setLastPage` refuses
  another workspace's page.
- **Tracking:** main follows the window's navigations (`did-navigate-in-page`) and keeps the last
  page seen **in each workspace**. Per workspace because the URL moves to the next workspace's page
  as a switch starts, before the old one closes.
- **Saving:** when a workspace closes (a switch, a delete, quit), main writes that workspace's own
  page to its manifest (`saveLastPageOnClose`, S2).
- **Reading:** main reads it for the window's first route; the index route reads it from the
  opened workspace's `WorkspaceInfo.lastPage`.
- Nothing goes over IPC as the user navigates, and a crash saves nothing (the page saved at the
  last close stays). Main can't tell a not-found page from a real one, so a deleted entity's page
  can be saved; opening the workspace lands on it and shows not-found, from which Go Home works.

### Back and forward

`WorkspaceShell` gets `onBack={() => router.history.back()}`, `onForward`, and `canGoBack`/`canGoForward`
from `useHistoryPosition` (which reads the browser's Navigation API, `window.navigation`), which
everything that offers Back uses rather than TanStack's experimental `useCanGoBack`. Back and
Forward to another workspace's page open it again under the splash; rapid Back and Forward end with
the last navigation's workspace open (`WorkspaceService` serialises opens, in order). Search-param changes that only reflect UI state (a toolbar value)
navigate with `replace: true`, so Back goes to the previous _page_, not the
previous filter; showing an item in a sheet (`sheet=…`) and closing it both push (routing.md,
"Sheets"), and so does moving through the calendar (‹ and ›, Today, a day picked, Month, Week or Day), so Back returns to the week or
view before.

## Search params

Schemas live beside each route's page in `src/renderer/features/<feature>/api/search.ts`, so a `<Link>`
elsewhere imports the type. Every field is `.optional().catch(undefined)`: a bad value drops that
field back to its default instead of failing the page (see Decisions).

```ts
export const tasksSearch = z.object({
  view: z.enum(['list', 'group', 'board']).optional().catch(undefined),
  sort: z
    .enum(['priority', 'dueDate', 'status', 'createdAt', 'updatedAt'])
    .optional()
    .catch(undefined),
  project: z
    .union([zPrefixedId('prj'), z.literal('none')])
    .optional()
    .catch(undefined),
  // …
});
// at render: const view = search.view ?? settings.tasks.defaultView;
```

### `/app/tasks`

| Param      | Values                                                                                    | Notes                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `view`     | `list` (default) \| `group` \| `board`                                                    | default from `settings.tasks.defaultView`                                                                           |
| `groupBy`  | `project` (default) \| `status` \| `priority` \| `due`                                    | `group` view only ("Group by: Project", `7158:9538`); `focus` on the Focus page only, where it is the default       |
| `sort`     | `priority` \| `dueDate` \| `status` \| `createdAt` \| `updatedAt`                         | default `settings.tasks.defaultSort`                                                                                |
| `dir`      | `asc` \| `desc`                                                                           |                                                                                                                     |
| `status`   | `open` \| `all` (default) \| `not_started` \| `in_progress` \| `completed` \| `cancelled` | "Filter: Open" → `excludeClosed`; `showCompletedTasks` (on by default) decides the default between `open` and `all` |
| `priority` | `low` \| `medium` \| `high`                                                               | single value, as core filters                                                                                       |
| `project`  | `prj_…` \| `none`                                                                         | "Filter by project" menu (`7175:25639`)                                                                             |
| `due`      | `overdue` \| `today` \| `week` \| `none`                                                  | mapped to `dueBefore`/`dueOn`/`dueAfter` at the call                                                                |
| `source`   | `local` \| `external`                                                                     | core's `origin`                                                                                                     |
| `sheet`    | `tsk_…`                                                                                   | the task sheet beside the board (`7175:31599`); read on the board alone                                             |

`priority` and `project` (and the notes page's `project`) hold several values, "any of
these": a list in the URL, or one value alone as older links have it (`multiParam`,
`shared/lib/search-params.ts`), and a list in core's filter (`OneOrMany`). `status`, `due` and
`source` hold one.

### `/app/focus`

The Focus period's tasks, as a page of its own (the sidebar's Focus, `g f`): the open tasks due
within the period, or with time scheduled within it. Each is In progress or To do by its status.
A task due after the period, or with no due date (started or not), is not on the page.
The period decides the page's set: the tasks of the Focus grouping's four groups (In progress,
To do, Overdue and Completed, below). Every view arranges that same set, and the filters and the
sort work on it: another grouping and the board hold the overdue and completed tasks too. The
views read it as a scope (`ResolvedTasksSearch.scope`, set by `useFocusRouteSearch` and the
route's loader), which `taskFilterOf` turns into core's `focus` filter with no `bucket` (any
group), with no status of its own (`resolveTasksSearch` reads the scope as `status: 'all'`). Core
defines the groups in one place (`focusBucketOf`, `src/main/core/tasks/filter.ts`), from a task's
own dates and status: a subtask is on the page when it belongs there itself, under its parent
where the parent is in the same group, and on its own, with its parent's pill, where it is not. The Focus grouping's third
group is Overdue (core's `overdue`), the open tasks, started or not, that were due during the period before and are still
open. The period before is as long as the period and ends yesterday (the 7 or 14 days before
today), or is last week when the period is This week: core works its first day out from the
period (`periodBefore`, `@common/dates`), and the heading says its days (`focusPeriodSince`). A task late by more than that is not on the page.
Overdue's heading has no "Add task" (`TaskGroupDef.noAdd`): no task is added as late. A fourth
group, Completed (core's `completed`), holds the completed tasks that are the period's: due from
its first day (`focusPeriodStart`: today, or the first day of its week; the read's `from`) to its
last, with time scheduled within those days, or completed on or after its first day. Cancelled
tasks are in none. It is collapsed until the user opens it (`TaskGroupDef.startsCollapsed`, until
a choice is stored) and has no "Add task".

Its params are the tasks page's without `status` (the period decides which tasks it holds), with `view` either
absent (the list) or `board`, `groupBy` absent (Focus, this page's own grouping and its
default), one of the tasks page's or `none` (the flat list: `view` holds the board alone, so the
list's grouping stays in `group_by` while the board shows), and `period` absent (the `settings.tasks.focusPeriod`
setting) or a period of its own (`focusSearchSchema`). They are kept apart from the tasks
page's, so a filter set here leaves Tasks as it was. Its loader and page are the tasks page's,
over `focusTasksSearch`. The toolbar starts with the Period chip in the Status chip's place, which
sets `period` (the setting's value leaves the URL) and says the period's days beside it; Display has List or
Board, Group by (Focus first, None last) and the sort. The tasks page and a project's Tasks tab have no Focus
grouping (`tasksPageSearchSchema` drops it).

The period ends on the last day it reaches (the next 7 days, the next
14, or this week by `calendar.firstDayOfWeek`), which the renderer works out (`focusPeriodEnd`)
and gives core as the period's `until`.

Grouped by Focus, the page reads like any other grouping: a `tasks.tree` query per group, each
with `focus.bucket` set to its group, the first ones primed by the loader. A group's query runs
whether it is collapsed or not, so Completed's heading has its count before it is opened, and
drops out when it is empty. The board reads a query per column, as the tasks page does. A task
added under a heading on the page is given today's due date, so it shows there.

### `/app/projects`

`view` (`list` | `card`), `status` (`active` default \| `all` \| `not_started` \| `on_hold` \|
`completed`), `sort` (`dueDate` default \| `createdAt` \| `updatedAt` \| `status`), `dir`, `source`,
`due` (`overdue` \| `week` \| `month` \| `none`, mapped to `dueBefore`/`dueAfter`/`noDueDate` at the call).

### `/app/projects/$projectId`

`tab` (`overview` default \| `tasks` \| `notes`). Figma `7159:12540`, `7159:13218`, `7159:13886`.

### `/app/notes`

`view` (`list` default \| `card`), `sort` (`updatedAt` default, "Last edited" \| `createdAt` \|
`title`), `dir`, `project` (`prj_…` \| `none`), `link` (`event` \| `task` \| `none`: the Type
chip, one value, every type when missing), `edited` (`today` \| `week` \| `month` \| `older`, mapped to
`editedFrom`/`editedBefore` at the call), `tasks` (`with` \| `without`, core's `hasTasks`).

### `/app/calendar`

| Param           | Values                               | Notes                                                                                                                                                                                                                                                                                           |
| --------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `view`          | `week` (default) \| `month` \| `day` | default from `settings.calendar.defaultView`                                                                                                                                                                                                                                                    |
| `date`          | `YYYY-MM-DD`                         | the anchor day, default today. The visible range is derived from `view` + `date` + `firstDayOfWeek`, so month, year and week all come from one param and can never disagree. "Today" removes it.                                                                                                |
| `sheet`         | `evt_…` \| `tsk_…` \| `nte_…`        | the item in the sheet. Ids are prefixed, so one param covers the events, the tasks due that the agenda shows, and an event's note; the sheet picks its content from the prefix.                                                                                                                 |
| `originalStart` | ISO datetime                         | with `sheet=evt_…` of a series: which occurrence was clicked (its `originalStartAt`), needed to edit "this event" vs "all events" (`7424:43188`). Named `occurrence` until meeting links' step 3, which also stopped keeping it with `sheet=nte_…`: a note names its meeting from its own link. |

**Calendar filters are not search params.** "Filter: All calendars" (`7424:42573`) toggles which
calendars show, and core already persists that per calendar (`calendars.setVisible`) and applies
it in `events.listForCalendar`. Storing it in the URL as well would give two sources of truth.

### `/app/trash`

`tab` (`all` default \| `projects` \| `tasks` \| `notes`), `sort` (`trashed` default; only one
sort exists in core, newest first).

### `/app/settings`

A page per section since Nov 2026 (`/settings/general`, …); `/settings` alone opens General. It
still reads the old `tab` (`general` \| `calendar` \| `tasks` \| `data_storage`) to send an older
link (a saved last page) to its section.

## Data: queries, lists, components

### Queries

- Read with `useSuspenseQuery(trpc.x.y.queryOptions(input))` in pages whose loader primed the
  query, and `useQuery` for secondary data (counts, pills' hover cards), so a slow secondary read
  never blocks the page.

### How the infinite lists work

Core's list routes are paged with a cursor (keyset pagination, `core/shared/pagination.ts`):

```ts
tasks.list({ filter: { excludeClosed: true }, sort: { sortBy: 'priority' }, limit: 100, cursor: null })
// → { items: [100 tasks], nextCursor: 'b64…' }
tasks.list({ …same, cursor: 'b64…' })
// → { items: [the next 100], nextCursor: null }   (null: that was the last page)
```

The cursor says "after this row in this sort order", so a page never skips or repeats a row when
rows are added before it, as an offset would.

`useInfiniteQuery(trpc.tasks.list.infiniteQueryOptions(input, { getNextPageParam: (p) =>
p.nextCursor }))` keeps every loaded page in **one** cache entry (`data.pages`), keyed by the
input without the cursor. `fetchNextPage()` asks for the next page with the last `nextCursor`, and
`hasNextPage` turns false when it is `null`. The list scrolls through `data.pages.flatMap((p) =>
p.items)`. It asks for the next page when the virtualizer reaches the last 20 loaded rows (see
below), so a list only loads what has been scrolled near.

**When something changes**, the invalidator marks the entry stale and React Query refetches it by
re-requesting the loaded pages in order, starting again from the first cursor. That keeps pages
consistent with each other, but a list scrolled through five pages refetches five pages (five
IPC calls of 100 rows: a few milliseconds each on SQLite). Every loaded page stays: React Query's
`maxPages` drops the first pages as new ones load, and with no previous-page cursor (and a
virtualizer that would have to keep its place as rows vanish above it) they never came back; the
lists stopped loading at ten pages, so the tasks list ended at 1,000 rows. A list scrolled to the end
of 8,859 tasks refetches 89 pages after a change, about 0.6 s (docs/performance.md).

**The tasks list and group view** read the same way, but through `tasks.tree`: a page is 100
roots, each with its subtasks under it, so a page holds a little over 100 rows
([the task list as a tree](task-tree.md)).

**The board** is three of these, one per column, each with its own input (`filter: { status: 1 }`,
`{ status: 2 }`, `{ status: 3 }`). They're three cache entries, each loading its first page when
the board opens and more as that column scrolls. A task moved from In progress to Completed is
reported as a `task` change, so both columns refetch.

**The group view** works the same way, one infinite query per group:

- **Group by status or priority**: a fixed set of groups (three statuses; three priorities), each
  filtered by that value.
- **Group by project**: the groups come from `projects.list` with `withTasks` (the page's own task
  filter), an infinite query of the projects that have tasks to show, so no group is empty; the
  last group's heading coming into view loads the next page, and "No project" (`projectId: null`)
  follows the last. A group's task query only **mounts while the group is on screen and
  expanded**, because the group view is virtualized. So a workspace with 40 projects runs the
  queries for the five groups in view, not 40. The heading's done/total comes from `projects.stats`
  (one per visible group, or from the list once P1 lands), not from loading the whole group.
- **Group by due date**: fixed buckets (Overdue, Today, This week, Later, Earlier, No date), each a
  `dueBefore`/`dueOn`/`dueAfter` filter. Overdue is open tasks only and Earlier closed ones only
  (`onlyClosed`), both due before today, so every task is in one bucket; Earlier is left out when
  the status filter shows no closed task, and has no "Add task".

A group shows the rows it has loaded, then a "Show more" row while `hasNextPage`. T1 would replace
the per-group queries with one call; it's only worth it if this proves slow.

### Virtualized lists

Every list or grid that can grow renders only the rows in view (plus an overscan of about 10),
with `@tanstack/react-virtual`. A workspace with 5,000 tasks then draws about 30 rows.

- **Where:** `TaskList` (the tasks list, group view, a project's tasks, a note's tasks, subtasks),
  each `BoardColumn`, the notes list and card grid, the projects list and card grid, Trash, and ⌘K's
  results. Not the sidebar's Recents and Favorites (five items each) or Home (three rows).
- **Sizes come from tokens.** Rows are `row-height` (48px, or 40px in the compact density), so
  `estimateSize` is exact for task, note, project and trash rows. Group headings and cards have
  fixed heights too. `measureElement` covers anything that wraps (a board card's pills).
- **Grids** virtualize rows of cards: the column count comes from the width (three, or two in
  compact windows), and each virtual row holds that many cards.
- **The group view is one flat list**: heading rows and task rows in one virtualizer, with the
  current group's heading kept sticky (`rangeExtractor`). Collapsing a group removes its rows from
  the flat list.
- **Loading more** is driven by the virtualizer: when its last rendered index comes within 20 of
  the loaded count, call `fetchNextPage()`.
- **Focus and selection.** A row scrolled out of view unmounts, so `TaskList` keeps the focused row
  and the selection as **ids** in state, never as DOM focus alone. Moving focus to a row off screen
  calls `scrollToIndex` first, then focuses it. Shift-click and Vim's `v` ranges select by id over
  the loaded rows. `gg`, `G` and counts (`5j`) become `scrollToIndex` calls.
- **Accessibility.** The list keeps `aria-rowcount` (the total, when a heading's count gives it)
  and `aria-rowindex` on each rendered row, so a screen reader announces "row 212 of 340" even
  though only 30 rows exist in the DOM.
- **Browser find (⌘F)** only sees rendered rows. That's acceptable: ⌘K searches everything.
- **It's a design-system change.** `TaskList`, `BoardColumn` and `CardGrid` get virtualization
  built in, and their stories add a 1,000-row case. Each lands with its guide, per `CLAUDE.md`.

### Loaders

Each route's `loader` calls `queryClient.query` (or `infiniteQuery`) with `staleTime: 'static'` for what its first
frame needs, from `context.queryClient`, and translates core's `not_found` into `notFound()`:

```ts
loader: async ({ context: { queryClient, trpc }, params }) => {
  const task = await ensureOrNotFound(queryClient, trpc.tasks.get.queryOptions({ id: params.taskId }));
  void queryClient.query(trpc.tasks.subtasks.queryOptions({ id: task.id })).catch(noop);
},
```

`loaderDeps: ({ search }) => pickFilters(search)` on list routes, so a filter change reloads and a
sheet's `open` param does not.

### Mutations

- `useMutation(trpc.x.y.mutationOptions())`. Never invalidate by hand: the call's `changed` is
  refetched before it settles.
- **Optimistic updates** only where a click must feel instant: task status, priority and favorite
  on a row or board card, and dragging a board card across columns. Follow
  `docs/ipc/implementation-plan.md` § Optimistic updates: `cancelQueries`, patch fields in place,
  never add or remove list items, roll back in `onError`. One helper,
  `patchTaskInCaches(queryClient, id, patch)`, walks `tasks.*` and `favorites`/`recents` caches.
- **Errors** go through one `useMutationErrorToast()` that maps `IpcErrorCode` to copy
  (`external_read_only` → "This task is synced from Linear. Change it there, or detach it.",
  `rate_limited` → retry time, `internal` → "Something went wrong").
- **Confirmations** honour `settings.general.confirmBeforeArchiving` and `confirmBeforeDeleting`
  in one `useConfirm()` (ConfirmDialog); core never reads them.
- **Undo**: moving to trash shows the "Moved to trash · Undo" toast (`7175:33810`), whose action
  calls the matching `archive.restore*`.

### Entity components take core's shapes

**Today**, `TaskRow` takes display strings, so every page that draws a task has to prepare them:

```tsx
// in the tasks page, the board, the project page, Home, … (eight places)
<TaskRow
  task={{
    title: item.title,
    status: isOverdue(item, now) ? 'overdue' : STATUS_NAMES[item.status], // 2 → 'in-progress'
    priority: PRIORITY_NAMES[item.priority],
    date: item.dueDate ? formatDue(item.dueDate, now) : undefined, // "Today", "Jul 1"
    dateTone: dueTone(item.dueDate, now),
    project: item.project?.title,
    projectColor: item.project?.color,
    subtasks: item.subtaskProgress.total
      ? [item.subtaskProgress.completed, item.subtaskProgress.total]
      : undefined,
    key: item.external?.key,
    // …
  }}
/>
```

**Instead**, the component reads the row itself, and works out what it draws:

```tsx
// any page
<TaskRow task={item} />;

// TaskRow.tsx
import { TaskStatus, type TaskListItem } from '@common/types/tasks'; // moved there by X1

// the fields TaskRow reads, named once, from the type core returns
export type TaskRowData = Pick<
  TaskListItem,
  | 'id'
  | 'title'
  | 'status'
  | 'priority'
  | 'dueDate'
  | 'subtaskProgress'
  | 'project'
  | 'link'
  | 'parentTask'
  | 'external'
>;

export function TaskRow({ task }: { task: TaskRowData }) {
  const { now, formatDue } = useFormat(); // from <FormatProvider>
  const overdue = isOverdue(task.status, task.dueDate, now);
  const color = resolveColor(task.project?.color); // checks the hex; falls back to the default
  // … draws StatusIcon (flag when overdue), the pills, PriorityIcon, formatDue(task.dueDate)
}
```

- **One type, both sides.** `TaskListItem` lives in `src/common` (X1): core returns it, and
  `TaskRow` takes a `Pick` of it. A field core renames is a type error in the component at once,
  with no type test needed. The `Pick` keeps the prop to what the row reads, so a story's fixture
  only fills those fields.
- **`FormatProvider`** (in `components/lib`) supplies a clock (ticking once a minute, so "In 12m"
  counts down) and `timeFormat` from settings, and wraps luxon (`useFormat()` returns
  `formatDue`, `formatRelative`, `formatTime`). A component reads the clock at the precision it
  needs, `useFormat('day')` (the default) or `useFormat('minute')`, through
  `useSyncExternalStore`, so a task row re-renders at midnight and only the rows showing a relative
  time ("2h ago") re-render each minute. The app mounts it once in `/app`. Storybook mounts
  it in a decorator with a fixed `now` (22 Jun 2026, as the screens use), so stories stay stable.
- **Enums.** `TaskStatus`, `TaskPriority` and `ProjectStatus` move to `src/common` with the types
  (X1). The components' string unions (`'not-started' | …`) go away, and the derived `'overdue'`
  becomes a boolean the row computes.
- **Colours** are checked where they're drawn: `resolveColor` (already in `components/types.ts`)
  validates a hex string with the shared `hexColorSchema` and falls back to the default.

**Which components change:** the ones that draw an entity. `TaskRow`, `BoardCard`, `LinkedTaskRow`,
`NoteRow`, `NoteCard`, `ProjectRow`, `ProjectCard`, `ProjectHeader`, `EventRow`, `HomeRow`'s
meeting form, `CalendarAgendaItem`, `TrashRow`, `EntityPill` and `EntityHoverCard`. Generic `ui/`
components don't change. Each moves with its stories (fixtures become core-shaped rows with real
`Date`s) and its guide, per `CLAUDE.md`. It's a sizeable design-system change, done in milestone 3
before the pages, so every page is written against the new props once.

**What stays outside the components:**

- **Choosing and combining data**, which is the page's job: a task row on Home shows its event pill
  from the task's `link`, and the page picks which query feeds which list.
- **`toEventInputs`**, the FullCalendar adapter. It's a translation to a library's format, not to a
  component's props.
- **Dates use luxon**, and relative times `Intl.RelativeTimeFormat`, wrapped once in `FormatProvider`:
  - due dates: `toRelativeCalendar()` within a week ("Today", "Tomorrow", "Yesterday"), else
    `toLocaleString({ month: 'short', day: 'numeric' })` ("Jul 1");
  - edit times and countdowns: `Intl.RelativeTimeFormat` in its narrow style, in the largest whole
    unit ("2h ago", "In 12m"); luxon's `toRelative` has fixed English ("2 hr. ago");
  - times: `toLocaleString(DateTime.TIME_SIMPLE, { hourCycle: timeFormat === '24' ? 'h23' : 'h12' })`.

  Where luxon's wording differs from a Figma string, the design copy follows luxon rather than the
  app hand-formatting dates.

`toEventInputs(event, calendar, range)` follows the adapter spec: one-offs (and occurrence rows)
map directly; a series is one input per occurrence in the days shown, with an id of its own and no `groupId`,
so a drag moves one occurrence alone.

The expansion is `occurrencesBetween(event, start, end)`, which Home's meeting rows and the
calendar agenda use too, and core checks occurrence edits against, so every place draws the same
occurrences.

### Entities in the editor

Add `useEntityResolver()` beside `useWorkspaceEditorHost` (follow-up "Entity pills and the '@'
menu show default glyphs"): `resolveEntity` reads `tasks.get` / `projects.get` / `notes.get` /
`events.get` from the cache and subscribes so pills re-render when the query settles. Every page
with a `RichTextEditor` passes `onOpenEntity={useOpenEntity()}`, which navigates to `entityLink` (`shared/lib/entities.ts`), by type: task →
`/app/tasks/$id`, project → `/app/projects/$id`, note → `/app/notes/$id`, event →
`/app/calendar?date=…&sheet=evt_…`. The same `useOpenEntity` serves search results and pills;
the sidebar's recents and favorites are links to the same `entityLink`.

## App-wide pieces

### App layout (`/app/$workspaceId`)

`WorkspaceShell` with (built in milestone 1, except where marked):

- **Sidebar header:** `WorkspaceMenu` (`src/renderer/layouts/workspace/WorkspaceMenu.tsx`): picking a
  workspace navigates to its link; "New workspace…" opens the Create workspace dialog, which
  creates it and navigates to it; "Open folder…" calls `workspaces.importFolder`, then navigates
  to the workspace added (errors in the import error dialog); "Show in Finder". Search (⌘K) and New
  task (C) actions (built with milestones 9 and 4).
- **Nav:** Home, Tasks, Projects, Notes, Calendar, Integrations, as `SidebarItem render={<Link
to=… />}` with `active` from `useMatchRoute` (fuzzy, so a detail page keeps its section active).
- **Recents** and **Favorites** (milestone 3): `recents.list({ limit: 5 })`;
  `favorites.list({ limit: 5 })` with "More"; before anything is starred, Favorites keeps its label
  with a `SidebarHint` ("Star a task, note or project to keep it here"). Items are links
  (`SidebarItem render={<Link {...entityLink(…)} />}`). Collapsed sidebar
  shows these as flyouts (`7167:14942`).
- **Footer:** one row: the sync line, then Trash, Settings and Help as icons (Help opens the keyboard shortcuts, `help.shortcuts`, as `?`).
  `SyncStatus` (from `sync.status`, kept fresh by `sources.changed` and `sync.progress` events;
  Retry calls `sync.now`) comes with milestone 3. The keyboard shortcuts dialog opens with `?` and
  from ⌘K.
- **Header:** each page draws its own, in the `Page` it renders: a `PageHeader` with its
  `Breadcrumb` (the section, then the entity's title, built with `useCrumbLink`) and actions, or
  no header at all (Home, the calendar, Settings, Integrations). `Page` shows it in the window's title bar; the
  workspace layout holds nothing of the page's.
- **Pages:** placeholders (`src/renderer/pages/app/placeholders.tsx`) whose loaders prime real
  queries and list what they load, until each page's milestone. Not-found (`NotFoundPage`) and
  error (`RouteErrorPage`, with Retry) pages draw inside the shell; slow pages show `PagePending`.
- **Recording views:** detail routes call `recents.recordView({ id })` once per visit (an effect
  keyed on the id), as the IPC design expects.

### Global dialogs and commands

Shown from anywhere with `useModals().open((props) => <TheDialog {...props} />)`
(`src/renderer/app/modals.tsx`): the root layout's `ModalProvider` draws them, and drops them all when a
workspace switch starts. The keys and commands that open them are app-wide commands (see Keyboard):

- **Search ⌘K** (`7170:15331`; built in milestone 9, `features/search`): `CommandDialog`,
  `search.search` debounced 300ms with the type filter, grouped results with counts, "Recent"
  (from `recents.list`) and "Go to" commands on an empty query. Results' titles and bodies are
  core's escaped HTML with `<b>`; `SearchHighlight` is the one place that renders them, never raw
  `innerHTML` from anywhere else (ESLint's `react/no-danger` holds everywhere else).
- **Create task / subtask / project / event** dialogs (`7175:39512`, `7175:41654`, `7175:42128`,
  `7175:42495`) with "Create more". Defaults from settings (`tasks.defaultPriority`,
  `tasks.defaultDueDate`, `calendar.defaultEventDuration`) and from where it was opened (the
  project page passes `projectId`, a calendar slot its time).
- **Keyboard shortcuts** dialog (`?`, and from ⌘K), generated from the keymap.
- **Menu commands from main** (A2, built in milestone 11): the `app.command` push event runs the
  app menu's New Task, New Note, Settings…, Find… and Go to › a page as commands from the registry
  below (`useMenuCommands` in the workspace layout).

### Keyboard: commands, keymaps and Vim mode

The design has single keys (C, N, S, X, F, 1–3), chords (⌘K, ⌘⇧T), sequences (G H) and a
shortcuts sheet (`7426:43880`). A Vim mode is coming (Figma mock `7702:55372`–`7714:56845`): modes
(Normal, Insert, Visual, a `:` command line), counts (`3j`), operators (`dd`), `gg`/`G`, `f` hints,
and `u` to undo. A `useHotkeys(key, fn)` per component, or a library like tinykeys, handles the
first set and not the second. So the layer is three parts of our own (in
`src/renderer/keyboard/`), and Vim mode adds a keymap and a mode machine to them, not a rewrite.

**1. Commands** are what the app can do, independent of keys:

```ts
type Command = {
  id: string;                       // 'nav.tasks', 'task.setStatus', 'list.down', 'search.open'
  title: string;                    // shown in ⌘K, the shortcuts sheet and later the `:` line
  scope: Scope;                     // where it applies (below)
  run: (ctx: CommandContext, args: { count?: number }) => void | Undoable | Promise<…>;
  enabled?: (ctx: CommandContext) => boolean;
};
```

App-wide commands (navigation, create, search, toggle sidebar) are registered once in `/app`.
Pages and regions register theirs with `useCommands([...])` while mounted, bound to what they show
(the tasks page's `task.setStatus` acts on the focused or selected rows). ⌘K's "Go to" and actions
list, the shortcuts sheet, the menu's push events (A2) and later Vim's `:` line all read this one
registry, so a command can't exist in one and be missing from another.

**2. Scopes** say which commands are live. A `<KeyScope name="list">` wraps a region and is active
while focus is inside it. The active scopes form a stack: `global`, then `page`, then `list` /
`board` / `calendar` / `sheet`, then `dialog` (modal, blocks everything under it), then `editor`.
The innermost binding wins, so `j` can mean "next row" in a list and nothing in a dialog.

**3. Keymaps and the dispatcher.** A keymap is data: `{ scope, mode, keys, command, args }`
entries, e.g. `{ scope: 'global', keys: 'g t', command: 'nav.tasks' }`, `{ scope: 'list', keys:
's', command: 'row.openStatusMenu' }`, `{ scope: 'global', keys: 'mod+k', command: 'search.open'
}` (`mod` is ⌘ or Ctrl from the platform; `formatKeys` already draws it). One `keydown` listener on
the window (capture phase) does the rest:

- It normalises the key and buffers **sequences** (`g t`, later `d d`, `g g`) with a 1s timeout.
- It parses a **count** prefix when the keymap allows one (Vim only).
- It tracks a **mode**. The default keymap has one implicit mode; Vim adds `normal`, `insert`,
  `visual` and `command`, with the mode shown in the status area.
- It skips typing targets (inputs, `contenteditable`, IME composition) unless the binding opts in,
  as `mod+k` does.
- It picks the innermost active scope's binding.

The shortcuts sheet and menu hints render from the active keymap, so the keys shown never drift
from the keys that work.

**What this means now, before Vim:**

- Ship the default keymap: ⌘K, C, N, G H / G T / G P / G N / G C / G I / G S / G X (Integrations,
  Settings, Trash: T is Tasks'), ⌘\ (already in `WorkspaceShell`;
  move it into the keymap), `?`, and the list keys.
- **Move the list keys into the keymap.** `TaskRow` handles S, X and ↵ in its own `onKeyDown`
  today, and `TaskList` handles selection. Vim needs to remap those (`j`/`k` to move, `v` to select
  a range), so their behaviour becomes commands (`list.down`, `list.toggleSelect`,
  `row.openStatusMenu`, `row.open`). The components expose the actions (focus next and previous,
  toggle selection, open the status menu) through props or a ref, and stop binding keys themselves.
  This is a design-system change, so it lands with the component, its stories and its guide, per
  `CLAUDE.md`.
- **Commands that can be undone return an `Undoable`** (`{ label, undo }`): moving to trash returns
  "restore it". One app undo stack holds them. The toast's Undo button pops it now, and Vim's `u`
  pops it later.
- **Leave room for hints.** `f` labels everything clickable on screen. Rows, pills and buttons that
  should be reachable register through `useHintTarget(ref, action)`. The hook can be a no-op until
  Vim mode exists, but adding it while building the pages is cheaper than retrofitting.
- **The editor keeps its keys.** TipTap handles typing and its own shortcuts (⌘B, ⌘K link, `/`).
  The dispatcher only takes bindings marked `allowInEditor` there (⌘\ the sidebar, ⌘⇧F open full
  view). Search's ⌘K is `allowInTyping` (inputs) but not `allowInEditor`, as the shortcuts sheet
  gives ⌘K to Link in the editor. Vim's Normal mode inside the editor will be a ProseMirror plugin,
  not the dispatcher.
- **A setting** chooses the keymap: `general.keyboardMode: 'default' | 'vim'` (S5), off by default,
  as Figma's mock shows (`7704:60566`).

**Wiring it in** (milestone 3; the layer itself is built, in `src/renderer/keyboard/`, with its
`README.md`):

- **`KeyboardProvider` goes in the root layout** (`app/Root.tsx`), around `ModalProvider`.
  Dialogs shown with `useModals` render in the root, outside the page, and the shortcuts dialog
  reads the keymap and the registry, so the provider must be above them. It holds no workspace
  data: the registry empties itself as pages unmount, and its undo stack is cleared when a
  workspace switch starts (`useSwitchingWorkspace`), as an entry would undo a change in the
  workspace being closed.
- **The app-wide commands register in the workspace layout** (`layouts/workspace/AppLayout.tsx`), with
  `useCommands(createAppCommands(actions))`: `goTo` navigates with `params: { workspaceId }`,
  `openShortcuts` is `modals.open((props) => <ShortcutsDialog {...props} />)`, and
  `toggleSidebar` is `AppShell`'s, whose own ⌘\ listener is removed in the same change (or ⌘\
  toggles twice). An action not built yet is left out (`openSearch` until milestone 9, `newTask`
  until milestone 4): its command isn't registered, so its keys go through and the shortcuts dialog
  doesn't list them.
- **Pages register theirs** with `useCommands` inside a `<KeyScope>` as each page's milestone
  builds it (the list keys first, with `TaskRow` and `TaskList`).
- **The toast's Undo** calls `useUndoStack().undo()`.

## Pages and flows

Each page below lists its route, the Figma frames, the components (from the `Screens/*` story that
already composes them), the IPC calls, and the states to handle. Every list has a loading skeleton
(`TaskRowSkeleton`, `NoteCardSkeleton`), an empty state, a "no results for this filter" state with
"Clear filters" (`7175:36459`), and an error state with Retry (`7426:44078`).

### Splash

Built (milestone 1). Figma `7175:19848`: logomark, "DevBrain", a progress bar, "Opening ‹name›…",
the version from `app.version`. See Root route.

### Onboarding (`/onboarding/*`)

Layout: `AppShell` with the window bar (traffic lights or the Windows menu button) and no
sidebar.

**Built in milestone 2** (`src/renderer/features/onboarding`, `features/workspaces`). Each open is a
navigation to the workspace's link (`/app/<id>`), which opens it under the splash.

- **Welcome** (`/onboarding`, `7175:19898`; with workspaces `7285:53770`): with no workspaces,
  "Create Workspace" → `/workspaces/new`, "Open Existing Folder…" → `workspaces.importFolder` then
  the workspace's link, "What's a workspace?" drawn disabled (no help yet). With workspaces, the
  "Recent workspaces" card: the five most recently opened (sorted client side by `lastOpenedAt`),
  each going to its link, "All workspaces" when there are more, then the same two buttons.
- **Create workspace** (`/workspaces/new`, `7175:20087`): `CreateWorkspacePage`, the form on a
  card in an `AppShell`: the live `WorkspaceTile`, a name `Input` and a `SwatchPicker`, then
  "← Back" and Create Workspace in its footer. Submit: `workspaces.create`, then the new
  workspace's link, replacing the form in the history. Back (or Esc) goes back. The same page
  serves the app's "New workspace…", which was a dialog (`7760:61527`) before; why it moved, and
  how going back avoids the splash: routing.md, "Create workspace". The colour is stored as the
  swatch's hex (`SWATCH_HEX`, `src/renderer/shared/lib/workspace/colors.ts`), and a stored colour is drawn as
  the nearest swatch.
- **Choose workspace** (`/onboarding/choose_workspace`): the full `WorkspaceList` (all workspaces,
  `workspaces.list` as an infinite query, 20 a page, "Show More"), for when the Welcome card shows
  only recent ones. Same open flow.
- **Errors** (`7423:37060`–`7423:37281`). From `importFolder`, a dialog where the button was
  (`ImportErrorDialog`), by code: `workspace_import` by its `data.reason` (`not_a_workspace`,
  with "Choose Another Folder"; `already_added`, with "Open It"; `unreadable`) and
  `workspace_too_new`. From an open (`workspace_data_missing`: the folder is missing;
  `workspace_too_new`; `workspace_migration`; `not_found`), the `/app/$workspaceId` route's error
  screen, since an open is a navigation: why, then "Back to ‹the workspace still open›" or "Choose a
  Workspace". Figma's "Locate Folder…" and "Remove from list" have no route behind them yet (see
  Open questions).

### Home (`/app/home`)

Figma `7254:8102` and its variants; composition in `screens/Home/HomeScreens.tsx`.

- **Greeting** by time of day, **without a name**: "Good morning", "Good afternoon", "Good evening";
  "Welcome to ‹workspace name›" in a new workspace. Nothing in DevBrain knows the user's name, and
  each way of getting one costs more than the word is worth:
  - The OS user name (`os.userInfo().username`) is an account name ("mgeorge", "mitchellmarkgeorge"),
    not a name to greet with. The full name lives in different places on each OS and is often blank.
  - A connected account's name (Linear, Google) only exists after connecting, and differs between
    accounts.
  - Asking for it adds a step to onboarding, for a local, single-user app that never shows the name
    anywhere else.

  The summary line under the greeting carries Home's content; the name added nothing to it. The
  design-system README and the Figma Home frames change their copy to match when Home is built.

- **Summary and section choice** are computed in `features/home/lib/summary.ts`, a pure function over:
  today's and tomorrow's events (`events.listForCalendar` for now → end of tomorrow), open tasks
  due by end of today (`tasks.list({ filter: { dueBefore, excludeClosed } })`), projects due in the
  next 7 days (`projects.list`), and recent notes (`recents.list({ entityType: 'notes' })`). It
  follows the README's rules: one section, the soonest trigger wins, "Get started" in an empty
  workspace.
- **Keeping it current costs no polling.** Home's queries refetch only when their data changes:
  the query invalidator refetches mounted queries when a mutation or `db.changes` (sync) reports
  their entities, and React Query refetches stale ones when Home mounts. The one timer,
  `useNow(60_000)`, only re-renders: `summary.ts` recomputes from the cached data with the new
  `now`, so "In 12 min" counts down, the Join button appears, and finished meetings drop off, with
  no IPC call. The only time-driven fetch is at midnight, when "today" moves and the queries'
  date range (and so their key) changes. Turn off React Query's `refetchOnWindowFocus` on the
  `queryClient` too: main already reports every change, and main runs a sync on window focus
  (`runtime/lifecycle.ts`) whose writes arrive as `db.changes`.
- **CaptureBox**: Task / Note / Event. Parse the text for a date (`parseNaturalDate`) and
  `#project` (matched against `projects.list`), shown as highlights and pickers. Enter creates with
  `tasks.create` / `notes.create` (then opens the note) / `events.create`.
- **Footer**: "Press ⌘K to search"; "Google Calendar paused · Reconnect" when an integration is
  `needs_reauth` (Reconnect goes to `/app/integrations`).
- **Get started** rows: Connect Google Calendar / Connect Linear (to `/app/integrations` with the
  connect dialog open), Start a project (create project dialog).

### Tasks (`/app/tasks`)

Figma `7155:5231` (list), `7158:9538` (group), `7158:14338` (board), `7424:38163` (selection);
composition in `screens/Tasks`.

- **Toolbar** (`PageToolbar`): Filter (status, priority, project, due, source as one
  `DropdownMenu` with submenus; the button shows the active value), Sort, view `ToggleGroup`, New
  Task. Changes write search params with `replace`.
- **List**: `TaskList` over the infinite query, top-level tasks only (`excludeSubtasks`), with
  subtasks shown as designed (`subtask` rows under expanded parents through `tasks.subtasks`).
  Row: status click → `tasks.updateStatus` (optimistic); ↵ / click → `/app/tasks/$taskId`; right
  click → the row menu (`7175:24999`): Open, Status ›, Priority ›, Start date ›, Due date ›,
  Favorite, Open parent task, Open project, Move to trash.
- **Group**: `GroupHeading` per group with done/total and "Add task" (opens `QuickAddRow` in the
  group, creating with the group's project or status). Collapsed state per group in
  `localStorage`.
- **Board**: a `BoardColumn` per status (Not started, In progress, Completed; Cancelled hidden
  unless filtered), `BoardCard`s, dashed "Add task". Clicking a card sets `?sheet=tsk_…`, showing
  the **task sheet** (`7175:31599`) docked beside the board (floating in compact windows, as
  the old test bench's `SheetPage` did with `shell.sheetContainer`); its ⤢ goes to `/app/tasks/$taskId`.
  Drag between columns → `tasks.updateStatus` (optimistic), with dnd-kit (`@dnd-kit/core`), by
  pointer or keyboard (Space, ←/→, Space); the card moves to the top of its new column at once.
  No manual order within a column (core has no position; see T4).
- **Selection bar**: Status, Priority, Due date, Move (project), more (Move to trash). Until bulk
  routes exist (T2), run the mutations one after another and report a partial failure.
- **Synced tasks**: `SourcePill`; read-only fields show the provider's labels; editing a mirrored
  field fails with `external_read_only`, so the UI disables those controls up front.

### Task page (`/app/tasks/$taskId`)

Figma `7158:6266` and variants (`7158:7794` subtask, `7158:8195` note, `7158:8645` event,
`7447:79190` PR, `7447:79636` empty, `7175:32210` synced, `7447:80695` detached); composition in
`screens/TaskDetail`.

- `DocumentPage` (720px centred). Title (inline edit → `tasks.update`), `PropertyRow`: Status,
  Priority, `DateRange` (DatePicker/DateRangePicker → `tasks.update`), Project
  (`ProjectPicker` → `tasks.updateProject`), Event or Note (→ `tasks.updateLinks`), Pull request,
  "+ Add" (`TASK_ADD_ITEMS`). Description in `RichTextEditor` (markdown in `description`), saved
  debounced.
- **Subtasks** `DetailSection` with `TaskList subtasks` and "+ Add" (`tasks.createSubtask`);
  promote/demote from the row menu.
- **Task note** card (`TaskNoteCard`) → the note in the docked sheet beside the page
  (`NoteSheet`, `?sheet=nte_…`), its ⤢ the note's page. Figma's task note dialog (`7412:37391`)
  was dropped: editing in a dialog fought its menus. With no note: "+ Add a task note" creates one
  linked to the task and opens it in the sheet.
- **Header**: `PageFavoriteButton` (`tasks.setFavorite`), `PageMenuButton` with the README's order:
  Convert to project (C1), Link to ›, Make subtask of › (`tasks.demote`, picker `7424:38759`),
  Duplicate (C2), Copy as Markdown (C3), and for a Linear task Open in Linear
  (`workspace.openUrl`), Copy Linear URL, Detach (`tasks.detach`, dialog `7175:32683`) or Reattach;
  then Move to trash (`archive.archiveTask`, then navigate back with the Undo toast).
- A subtask shows its parent pill; an archived task (opened from Trash) shows a "In trash ·
  Restore" banner and is read-only.

### Projects (`/app/projects`) and project page (`/app/projects/$projectId`)

Figma `7158:15157` (list), `7158:15487` (cards), `7159:12540` / `7159:13218` / `7159:13886`
(page tabs), `7424:39896` (status menu), `7424:40578` (menu), `7424:41240` (no tasks).

- **List / cards**: `ProjectRow` / `ProjectCard` (in `CardGrid`, 3 columns, 2 in compact). Progress
  comes from each list item's `stats` (P1), with no call per row.
- **Page**: `ProjectHeader` (title, status menu → `projects.updateStatus`, dates, progress,
  description in `RichTextEditor`), `Tabs` Overview / Tasks / Notes in `?tab`:
  - Overview: task groups by status (`GroupHeading` + `TaskList`, collapsible), "+ Add task".
  - Tasks: the tasks list scoped with `projectId` (reuse the tasks page's list component with a
    fixed filter).
  - Notes: `notes.list({ filter: { projectId } })` as cards.
- Menu: New task, New note (both prefilled with the project), Change colour › (`ColourMenu` →
  `projects.update`), Copy as Markdown (C3), Move to trash. A synced (Linear) project is read-only
  where mirrored.

### Notes (`/app/notes`) and note page (`/app/notes/$noteId`)

Figma `7158:11693` (list), `7158:12276` (cards), `7158:16387` / `7158:16863` (editor, linked
tasks), `7158:17380`, `7158:17899`, `7421:36683`, `7527:51820` (menu), `7175:41157` (new empty).

- **List / cards**: `NoteRow` / `NoteCard`; rows have a right-click menu (Open, Favorite, Change
  link ›, Change project ›, Copy as Markdown, Move to trash). "+ New Note" (and the sidebar
  compose, and N) → `notes.create` then navigate to it with the title focused.
- **Page**: `DocumentPage` with `EditorTitle` (→ `notes.update` title), "Edited …", pills (project,
  linked event/task), then `RichTextEditor` with `useWorkspaceEditorHost`, `useEntityResolver` and
  `useOpenEntity`. The loader reads content with `notes.readContent` (N1, done).
- **Saving**: `onChange` → `notes.updateContent` debounced 500ms and flushed on route leave
  (`useBlocker` without a prompt, or the route's `onLeave`) and on window blur. Core serializes
  saves and the last wins; the page ignores the content refetch its own save triggers (the editor
  already ignores a `value` equal to what it last sent).
- **Tasks section** (`DetailSection` "Tasks"): `tasks.list({ filter: { noteId } })`, each task
  opening in the task sheet beside the note (`?sheet=tsk_…`), "Link Task" (picker →
  `tasks.updateLinks`), "+ New Task" (create dialog with `linkedNoteId`). Slash menu
  "Task" creates a linked task too.
- Menu: Link to ›, Change project ›, Duplicate (C2), Show in Finder (C4), Copy as Markdown (C3),
  Move to trash.

### Calendar (`/app/calendar`)

Figma `7158:13273` (week), `7158:13856` (day), `7158:18439` (month), `7175:30140` (event sheet),
`7410:34948` (event note in sheet), `7424:43188` (recurring change), `7424:43411` (delete),
`7424:43620` (Google RSVP), `7424:45312` (focus/tentative/OOO); composition in
`screens/Calendar/CalendarScreen.tsx` (rebuild on `WorkspaceShell`, not its own frame).

- **FullCalendar, drawn as the design system.** FullCalendar 7: `@fullcalendar/react` (views and
  interaction under its subpaths), with `temporal-polyfill`, pinned (see
  the adapter spec). Its CSS is plain files, bundled with the app's.
- **A design-system component wraps it**: `components/calendar/CalendarView`, with a guide and
  stories, per `CLAUDE.md`. It stays presentational. It takes the events as FullCalendar input and
  callbacks, and holds all the theming:
  - Classes for FullCalendar's `…Class` options, set from tokens to match the `TimeGrid` and
    `MonthGrid` guides: 48px hours, the 60px gutter, the red now line and today disc, `border` lines.
  - `eventContent` rendering `EventBlock` (compact under 40px) or `AllDayEvent`.
  - `dayHeaderContent`, `nowIndicatorLineContent` and `moreLinkContent` ("+2 more").
  - `firstDay` from `firstDayOfWeek`, and `slotHeaderContent`/`eventTimeFormat` from `timeFormat`.

  Once it matches them, `TimeGrid` and `MonthGrid` are retired. Their guides fold into
  `CalendarView.md`, and their stories become `CalendarView` stories with the same fixtures, so
  only one implementation is left to drift. `EventBlock`, `AllDayEvent`, the mini
  calendar (`ui/Calendar`) and `CalendarAgenda` stay as they are.

- **Header**: month title, Filter (calendar visibility menu over `calendars.list` →
  `calendars.setVisible`), view `ToggleGroup`, ‹ Today ›, New Event. The page drives FullCalendar
  from the URL: `view` → `timeGridWeek` / `timeGridDay` / `dayGridMonth`, `date` →
  `initialDate`/`gotoDate`; FullCalendar's own header toolbar is off. `datesSet` doesn't write the
  URL back, so the two can't loop.
- **Data**: the page loads the range it shows (`visibleRange`) with hooks, as any page does
  (`useCalendarItems`): one `events.listForCalendar` query per visible calendar in a `useQueries`,
  mapped with `toEventInputs` (coloured by the calendar, as the spec says) and handed to
  `CalendarView` as one `events` array. FullCalendar fetches nothing. The queries have an
  observer, so the invalidator refetches them when core reports `event` or `calendar` changes.
  The read may fetch older Google history first; the page shows the skeleton while it lasts.
- **Right panel** (wide windows only, per the README): mini `Calendar` (sets `date`) and
  `CalendarAgenda` for today and tomorrow, mixing events (`occurrencesBetween`) and tasks due
  (`tasks.list` with `dueOn`).
- **Event sheet** (`?sheet=evt_…`, from `eventClick`; for an expanded occurrence `occurrence` is its
  start): date, time, repeats, calendar, location, meeting link (Join → `workspace.openUrl`),
  description, event note (inline `RichTextEditor` in the sheet, "Open full view" → the note page),
  linked tasks. Edits → `events.update`, or for a series the "This event / This and following / All
  events" dialog → the routes in the adapter spec's table. Google events are read-only
  (`editable: false`) with the RSVP shown (`response`). Events have no page of their own: the sheet
  is the event's detail view.
- **Task sheet** (`?sheet=tsk_…` from the agenda): the same task sheet as the board.
- **Creating**: New Event dialog; `select` on an empty slot (`interaction` plugin) opens it with
  that range, or `defaultEventDuration` for a click.
- **Moving**: local events, time scheduled for a task and a task's due day move and resize on the
  grid (`onEventChange`; the adapter spec's "Moved on the grid"). A series' occurrence asks "This
  event" or "All events", and each move goes on the undo stack.

### Trash (`/app/trash`)

Figma `7159:11875`, `7175:29207` (row menu), `7285:53046` (delete confirm), `7426:43525`
(restored toast), `7175:36899` (empty).

- Tabs (`ToggleGroup`) in `?tab` → `archive.listArchived({ entityType })`, infinite.
- `TrashRow` with Restore (`archive.restore*` + "Restored" toast with "Open") and Delete
  (`ConfirmDialog` when `confirmBeforeDeleting`, saying what happens to linked items, then
  `tasks.delete` / `projects.delete` / `notes.delete`). Clicking a row opens the item's page
  read-only.
- "Empty trash" calls `archive.emptyTrash` (E1), after the confirm when `general.confirmBeforeDeleting` is on.

### Integrations (`/app/integrations`)

Figma `7164:13117`, `7165:13363` (connect menu), `7165:13724` (connect Linear), `7165:14142`
(empty), `7175:34407` (choose calendars), `7175:34542` (Google waiting), `7426:42811` (syncing),
`7426:43169` (key rejected), `7175:34304` (disconnect confirm).

- `IntegrationCard` per `integrations.list` entry, `SourceRow` per source (`sources.setEnabled`),
  account switch (`integrations.setEnabled`), Choose Calendars dialog (`calendars.list` +
  `calendars.setSelected`), Disconnect (`integrations.previewDisconnect` for the counts, then
  `integrations.disconnect` with "keep local copies").
- Connect menu: Linear (API key dialog → `integrations.connect` `{ auth: 'api_key' }`), Google
  Calendar (OAuth → the waiting state with Cancel → `integrations.cancelConnect`). GitHub "Coming
  later". The provider list is hard-coded until A3.
- Live status from `integrations.changed`, `sources.changed` and `sync.progress` (no polling).
- Lock the account's toggles while a connect or reconnect runs (follow-up "A reconnect overwrites
  a disable made while it runs").

### Settings (`/app/settings`)

Figma `7158:10515` (general), `7158:10842` (tasks), `7158:11133` (calendar), `7158:11416` (data &
storage), `7423:37352` (delete workspace), `7423:37433` (import summary), `7423:37520` (export
toast). `DocumentPage` at 720px, `Tabs` in `?tab`, `SettingsSection` / `SettingsGroup` /
`SettingsRow`.

> **Nov 2026:** the tabs became a page per section, with the settings' own sidebar in place of the
> app's (`SettingsSidebar`; routing.md). Under **Current workspace**: General (the workspace's name
> and colour, Delete workspace), Integrations (moved out of the main sidebar), Import & export.
> Under **All workspaces**: Preferences (what General held besides the workspace: appearance,
> start page, launching, time format, confirmations), Tasks, Calendar, Data & storage (the data
> folder, and Reset settings, moved from General's danger zone as it resets every workspace's
> settings). The list below is as first built.

- **General**: Workspace name and colour (`workspaces.update`), Appearance (theme, optimistic, as
  `FramePage` does now), Start page, Reopen last page, Launch at login, Time format, the two
  confirmations, Danger zone: Delete workspace (`workspaces.delete` after a typed confirmation;
  then the root lands on `/onboarding`).
- **Tasks**: default sort, priority, due date, view, show completed.
- **Calendar**: week starts on, default event length, default view, Hide weekends (S3).
- **Data & storage**: data folder path with Show in Finder (`settings.showDataFolder`); Import
  tasks / notes (`transfer.importTasks` / `importNotes`, then the import summary dialog from the
  returned summary, with "View Tasks"); Export tasks CSV/JSON and notes (toast with the result).
  `devBrainPath` is not shown as editable: nothing applies it.
- Every write sends the whole settings object (`settings.update` replaces it): build it from the
  cached `settings.get` plus the one change, optimistically, until S1.

## Main-process changes

Grouped by area, each with the page that needs it. **Blocking** means a page can't be built
without it; the rest have a renderer-side workaround noted above. Each follows `docs/ipc/design.md`
§ Adding a route and `CLAUDE.md` (synchronous queries, `onChange` from the service,
`ENTITIES_READ_BY_ROUTE`, an `attachRouter` test).

### Notes

- **N1 (done, [MitchellMarkGeorge/devbrain#110](https://github.com/MitchellMarkGeorge/devbrain/pull/110)): `notes.readContent({ id })`** → `NoteService.readContent`. The note page, the task
  note dialog and the event note in the sheet can't load a note without it. Give it its own line
  in the reads table, `'notes.readContent': ['note']`: the `notes` router's line also lists task,
  project, event and calendar, which would refetch an open note's content on every sync page.
  Also accept `content` in `notes.create` (core already
  does), so "Turn into note" and the capture box can create with a body.
- **N2 (done): `Show in Finder` for a note**: `notes.showInFolder({ id })` through `ctx.desktop`, with the
  path from core (never from the renderer).

### Tasks

- **T1: tasks for a board or group in one call.** `tasks.list` returns one flat, paged list with
  one value per filter. The board needs three lists (one per status), and "group by project" needs
  one per project. So today each column or group runs its own `tasks.list` with its own filter
  (`status: 2`, or `projectId: prj_…`) and pages it to the end: 3 queries for the board, one per
  project for the group view. That works, but a workspace with 20 projects opens 20 queries, and
  the group headings' done/total need the whole group loaded. The fix is
  `tasks.listGrouped({ groupBy: 'status' | 'project' | 'priority', filter })`, returning each group's
  key, its counts, and its first page, in one call. **Not needed for the first version**: the
  per-group queries work with today's routes and are fast on a local database. Add it if a
  workspace with many projects makes the group view slow to open, or the headings' counts need
  loading every page.
- **T2: bulk updates** for the selection bar: `tasks.updateMany({ ids, patch })` and
  `archive.archiveTasks({ ids })` in one transaction with one change event, so a partial failure
  can't happen and the list refetches once.
- **T3: multi-value filters.** Core filters by **one** value per field: `status: 2`, not
  "In progress or Not started"; `priority: 3`, not "High or Medium". So the filter menu can offer
  "Priority: High" but not "High and Medium" ticked together. Accepting arrays (`status: [1, 2]`,
  becoming `IN (…)` in SQL) allows that, and a `query` field would filter by title. **Not needed
  for the first version**: the designed filter menu (`7175:25639`) picks one value at a time, which
  is what core supports. Add it only if the menu changes to allow several.
- **T4: manual order** within a board column or group (a `position` column, a migration per
  `CLAUDE.md`'s three steps). Only if the board should keep a drag order; the design doesn't
  show one, so leave it out for now.
- **T5: clearing fields.** `tasks.update` (and `projects.update`) take no nulls, so a due date,
  start date, description or PR link can't be removed; `DatePicker` has an `onClear`. Accept
  `null` for the nullable fields. **Needed for the date pickers.**
- **T6: optional due date on create.** `tasks.create` requires `dueDate`, while due dates are
  nullable in the model and the create dialog's due date is optional ("only required fields",
  `7447:79636`). Make it optional in the route (and `projects.create`). Until then the dialog fills
  it from `tasks.defaultDueDate`.

### Projects

- **P1 (done): progress on the list.** `projects.list` returns each project with its task counts
  (`ProjectListItem`, with `stats`), from one grouped count query per page in `listProjects`
  (`ProjectService.statsOf`), so the list and cards make no `projects.stats` call per row.
  Favorites and recents keep plain `Project`s: the sidebar draws no progress.
- **P2: health.** `ProjectHealth` is defined but computed nowhere, and `HealthIcon` exists.
  Compute it in core (from due date, progress and overdue tasks) if the design shows it; Figma's
  project rows show status and progress only, so this can wait.

### Create, duplicate, convert, copy

- **C1 (done): convert task to project** (task menu). `TaskService.convertToProject`, route
  `tasks.convertToProject({ id })`, returning the new project. One transaction: the project takes
  the task's title, description, dates, its project's colour and a status from the task's (in
  progress → active, completed → completed, cancelled → on hold); the task's active subtasks become
  the project's top-level tasks (their own subtasks stay under them, the whole subtrees join the
  project, and they keep the link they took from the task); its task note moves to the project
  and links to no task; the task is archived, keeping its own event or note link (a project has
  none). Its favorite moves to the project. A synced task is refused (`external_read_only`). One
  task change, `converted` (the archived task, the project, the moved tasks and the note), after
  the commit; the tracker reports task and project, and note when one moved.
- **C2 (done): duplicate** a task (with subtasks) and a note (with its content).
  `tasks.duplicate({ id })` (`TaskService.duplicateTask`) copies the task and its active subtree
  in one transaction; only the copy is retitled, "Copy of …" (Figma and the README don't say; a
  copy with the same title can't be told apart in lists, search and recents). Every field is
  copied but its favorite, views and task note. A synced task's copy is local; a subtask's copy
  goes under the same parent unless that parent is synced. `notes.duplicate({ id })`
  (`NoteService.duplicateNote`) goes through `createNotes` (file, then row, file removed if the row
  fails), after the note's queued saves; it keeps the project, but links to no event or task (each
  has one note). ⌘D is `page.duplicate`, a global key a detail page registers while mounted.
- **C3 (done): copy as Markdown** for tasks, projects and notes: `tasks.toMarkdown`,
  `projects.toMarkdown` and `notes.toMarkdown` (queries, changing nothing) return a string from
  `transfer/markdown-copy.ts`, over the export writers' `toExportedTasks` (dates as YYYY-MM-DD): a
  task's title, properties, description and subtasks as a checklist; a project's with its tasks
  grouped by status; a note's title and content. The renderer writes it with
  `navigator.clipboard` and toasts "Copied".
- **Menus.** The task page's menu uses all three. The note page's menu duplicates (⌘D, then opens
  the copy) and copies as Markdown, and the note row menu copies too (`useNoteActions`'
  `duplicate` and `copyAsMarkdown`). The project page should call `projects.toMarkdown`.
- **C4 (done): create a project with its first tasks** (the create project dialog's inline task
  list, `7175:42128`) in one transaction: `projects.create` accepts `tasks: [{ title }]` (up to
  100), inserted through `TaskService.insertTaskTrees` in the project's transaction. The project's
  `created` and then each task's are sent once it has committed.

### Archive

- **E1 (done): empty trash** (follow-up "Empty trash"): `ArchiveService.emptyTrash` deletes every
  archived task, project and note in one transaction, then the note files (through the note
  service); one archive change, `emptied`.
- **E2 (later): rename archive to trash in code** (follow-up). Independent of the UI, which says
  Trash already.

### Shared types

- **X1: move the DTO types and their enums to `src/common`.** `src/common/types.ts` exists and is
  empty; this fills it. A **DTO** here is anything a route takes or returns: `Task`,
  `TaskListItem`, `Project`, `ProjectStats`, `Note`, `NoteListItem`, `Event`, `Calendar`,
  `Integration`, `ExternalRef`, `SourceSyncStatus`, `WorkspaceInfo`, `ArchivedEntity`,
  `SearchResult`, the favorite and recent entries, `Page<T>`, the summaries (`TaskSummary`,
  `ProjectSummary`, …), `AppSettings` with `appSettingsSchema`, and the enums they use
  (`TaskStatus`, `TaskPriority`, `ProjectStatus`, `EventKind`, `EventStatus`, `EventResponse`).

  - **Layout:** one file per feature (`src/common/types/tasks.ts`, `projects.ts`, `notes.ts`,
    `events.ts`, `calendars.ts`, `integrations.ts`, `workspaces.ts`, `settings.ts`, `search.ts`,
    `archive.ts`, `shared.ts`), re-exported from `src/common/types/index.ts`.
  - **Core imports them from `@common`** with no re-export from the old files, so each type has one
    home. The renderer stops using `import type` from `@main` for data, and keeps it only for
    `AppRouter`.
  - **Rule for `src/common`:** it imports only other `src/common` files and `zod`. No
    `drizzle-orm`, no `node:*`, nothing from `src/main`. Add an ESLint rule for `src/common/**`
    so it stays that way, since the renderer bundles it.
  - **What has to be split,** because these files mix DTOs with core-only code:
    - `tasks/types.ts` imports the Drizzle schema for its database row type. The row type stays in
      core; `Task` and `TaskListItem` move.
    - `shared/summaries.ts` holds both the summary types and the queries that load them. The types
      move; the queries stay.
    - `integrations/types.ts` mixes `Integration`/`ExternalRef` with the provider shapes
      (`ExternalTask`, …) used only by sync. Only the first move.
    - `workspace/types.ts` mixes `WorkspaceInfo` with core's wiring (the provider registry, the
      cipher). Only `WorkspaceInfo` moves.
  - **What stays in core:** database row types, sync cursors and provider shapes, service options,
    and anything that names a Node or Drizzle type.
  - **Inputs** (what `tasks.create` takes) are Zod schemas in `src/main/ipc/routers`. Moving them
    too would let the create dialogs validate with the same schema. Optional; do it per form as
    the dialogs are built.

  A mechanical change (moving types, updating imports), with no behaviour change, so one PR with
  `npm run typecheck` as its test. **Needed before milestone 3**, since the entity components are
  written against these types.

### Settings and app state

- **S1 (done): partial settings update.** `settings.update` replaces the whole object, so two quick edits
  can race. Add `settings.set({ path, value })` over core's dot-path `set` (with the value checked
  against the path's schema), and `settings.reset`.
- **S2 (done): each workspace's last page, in its manifest.** Main follows the window's URL, keeps
  the last page seen in each workspace, and writes the closing workspace's own to its
  `workspace.json` (see Remembering the page); there is no route. The page names its workspace
  (`/app/wsp_…/…`). `WorkspaceInfo.lastPage` carries
  it, so the renderer reads it from the workspace it opened, and a moved folder brings it along.
  Validate it as an `/app` path string of bounded length; the renderer parses it again before
  navigating. The unused `state.lastPage` is removed from the settings file's schema.
- **S3 (done): `calendar.hideWeekends`** (default `false`) in `appSettingsSchema`, shown in Settings ›
  Calendar as **Hide weekends** (Figma's "Show weekends" at `7158:11133` is renamed). FullCalendar
  takes it as `weekends: !hideWeekends`, in the week and month views.
  - **Existing settings files.** electron-store fills in defaults only at the top level, so a file
    written before this has a `settings.calendar` without `hideWeekends`, and `settings.get` would
    return it missing. Read the settings through `appSettingsSchema` with
    `.default(false)` on the new key (or deep-merge the defaults when the file opens), so every
    new setting has this path, not just this one. **Done:** the defaults are deep-merged
    into the file when it opens (`SettingsService`), and validated with them filled in.
  - **The design system's rule changes.** The README says the week view always keeps seven days,
    because hiding days could hide events. With the setting, that becomes "seven days unless
    Hide weekends is on". When it's on and the visible week has weekend events, the header says so
    ("2 events on the weekend"), with a link that shows the weekend. Update the README with the
    change.
- **S4 (dropped): the user's name.** Home greets without a name: "Good morning", and "Welcome to
  ‹workspace name›" in a new workspace. See Home for why. If a name is wanted later, an optional
  `general.displayName` in Settings › General is the way: the greeting adds it when it's set.
- **S5 (with Vim mode): `general.keyboardMode: 'default' | 'vim'`** in `appSettingsSchema`, off by
  default. Not needed until Vim mode is built.

### App, menu and windows

- **A1 (later): open a URL without a workspace.** `workspace.openUrl` needs an open workspace. There
  is no help link yet (Help opens the keyboard shortcuts; "What's a workspace?" is drawn disabled), so nothing needs this
  now. When help exists, add `app.openUrl` on `publicProcedure` with the same `safeUrlSchema`.
- **A2: menu commands to the renderer (done).** The app menu has New Task (C) and New Note (N) in
  File, Settings… (⌘,) in the app menu on macOS and in File elsewhere, Find… (⌘K) in Edit, and View
  › Go to › each page. Each sends `app.command { command, workspaceId }` (in `AppEvents`), where
  `command` is the keyboard layer's command id, and the workspace layout runs it from the registry
  (`useMenuCommands`). On Windows and Linux the keymap's keys are shown, with
  `registerAccelerator: false`, so the window's keyboard layer keeps handling them (C still types
  in a field, ⌘K is still Link in the editor). macOS shows none: `registerAccelerator` is Linux and
  Windows only, and a Mac menu item's key always fires before the page sees it. Go to's sequences
  can't be accelerators, and ⌘, is the menu's own. The items are
  disabled while no workspace is open, and the window drops one sent for a workspace it has left.
  The Windows title bar's menu button pops up the same menu. File › Import and Export are
  commands too (`transfer.importTasks`, `transfer.exportTasksCsv`, …, registered by the workspace
  layout with `useTransferCommands`), which run the Settings buttons' own flow (`useTransfers`):
  the same route and dialog, summary dialog, toast and error toast, one transfer at a time. The
  export toast now has Show in Finder (`app.showFile`). The
  menu shows the default keymap's keys: when Vim mode lands, its hints would need the active
  keymap from the renderer.
- **A3: provider catalogue.** The "Connect Account" menu (`7165:13363`) lists what can be connected:
  Linear (API key or OAuth, syncs tasks), Google Calendar (OAuth, syncs events), GitHub (coming
  later). Nothing in IPC says that. `integrations.list` returns accounts already connected, not the
  providers available. So the renderer would hard-code the menu, and duplicate facts main owns.
  One of them is variable: OAuth needs a client id built into the app, and when it's missing,
  `integrations.connect` fails with `oauth_unavailable` only after the user clicks. A
  `integrations.providers` query returning `{ provider, authTypes, sourceTypes, oauthAvailable }`
  for each lets the menu show only what works, and a new provider appears without a renderer
  change. Optional: hard-coding two providers is fine to start.
- **A4: workspace list order.** `workspaces.list` sorts by `createdAt`; "Recent workspaces" wants
  `lastOpenedAt`. Fine client-side while the list is one page; add a `sort` input if it grows.

### Search and editor

- **R1: status and colour in search results (done).** `SearchService.search` adds a task's
  `status` and a project's or event's `color` (an event's own, else its calendar's), and the
  `external` ref of each, read for the matched ids after the FTS query, so ⌘K and the "@" menu
  draw real glyphs and ⌘K a synced task's source pill.
- **R4: search counts (done).** `search.counts({ query })` returns how many entries of each
  type match, with no limit (one FTS query grouped by type). ⌘K's type filter shows them, so a
  broad query's counts aren't capped at the 200 results a search returns.
- **R3: pickers search (done).** Each `search.search` result now carries the entity it found,
  as its list returns it (`entity`, typed by `entityType`), read with one query per type after the
  matches are ranked and cut; this replaces R1's `status`, `color` and `external` fields, and ⌘K
  and the "@" menu read them from `entity` (⌘K draws an event with no colour of its own in its
  calendar's). The pickers of events, notes and tasks (Link to ›, Make subtask of ›, a note's task
  links, the event sheet's Link, for an existing note) list what they loaded while nothing is typed, then
  ask `search.search` for their type (`usePickerSearch`, `PickerSearchFilter`, `pickerRows`,
  `src/renderer/features/search/components/picker-search.tsx`): 120ms after typing pauses, keeping
  the loaded rows until the first search answers, "Searching…" rather than "no matches" until it
  has, the first row highlighted so Enter picks it. A searched row draws as a loaded one, its
  title's matches in bold; each picker leaves out what it can't offer from `entity` (closed tasks,
  subtasks, synced parents). Project pickers do the same over the first page of open projects
  (`projects.list`'s `excludeCompleted`), leaving completed ones out of what search finds. A
  list's Project filter offers every project, completed ones too (their tasks are still there to
  filter to), and names its chosen projects by reading each (`projects.get`).
- **R2 (later): `entities.summaries(ids)`** batch route if notes with many pills make per-pill
  `get` queries noticeable.

### Calendar

- **K1: calendar changes without a sync** (follow-up "Calendar changes wait for a sync run").

  **The short version:** DevBrain keeps its own copy of your Google calendars and their events, and
  only talks to Google during a sync run. Ticking or unticking a calendar, and learning about new
  calendars, all wait for the next run. Until it happens, DevBrain shows the old state.

  | Time            | You do                                | DevBrain's database                                        | What you see                           |
  | --------------- | ------------------------------------- | ---------------------------------------------------------- | -------------------------------------- |
  | 9:00            | Untick "Holidays" in Choose Calendars | `selected = false`; the 14 holiday events are still stored | The holidays, still on the week view   |
  | 9:00 + 1s       | (a sync run starts by itself)         | The run reaches its first page and deletes the 14 events   | The holidays disappear                 |
  | Offline instead | (the run fails before its first page) | Still `selected = false` with 14 events                    | The holidays stay until a run succeeds |

  **Background.** A connected Google account has several calendars ("Work", "Personal",
  "Holidays in Canada"). Each has two switches in DevBrain:
  - **Selected** (Choose Calendars, `7175:34407`): whether DevBrain syncs it at all. Unselecting
    should delete its events from the workspace.
  - **Visible** (the calendar page's Filter menu): whether its synced events are drawn. Nothing is
    deleted.

  Visibility is a plain database flag and takes effect at once. Selection, and the list of
  calendars itself, only change inside a sync run (`EventSyncer`), the same job that pulls events.
  Three examples of what that means in the UI:

  1. **A new Google calendar is missing from Choose Calendars.** You create "Gym" in Google
     Calendar at 9:00. At 9:05 you open Choose Calendars in DevBrain. The list is the one stored by
     the last run, so "Gym" isn't there. It appears after the next run (on a schedule, on window
     focus, or Sync Now), and that run also pulls every selected calendar's events. There's no
     "just refresh this list" request.
  2. **An unticked calendar's events stay on screen.** You untick "Holidays in Canada".
     `calendars.setSelected` flips the flag and starts a run in the background. Until that run
     writes its first page, usually a second or two, the holidays are still drawn on the week view.
     The calendar read (`EventService.readRange`) filters on `visible`, not `selected`, and the
     events are still in the database.
  3. **Offline, they stay indefinitely.** You untick "Holidays in Canada" on a plane, or while the
     account says "Needs reconnect". The run fails before its first page, or is skipped, so it
     never deletes them. The holidays stay on the calendar until a run succeeds.

  The follow-up proposes two operations beside the run:
  - `refreshCalendars(sourceId)` asks Google for the calendar list only (one request) and stores
    it. Choose Calendars calls it when it opens, which fixes example 1.
  - `deselectCalendar(sourceId, calendarId)` unticks, deletes the calendar's events and drops its
    sync cursor entry in one transaction, with no network. That fixes examples 2 and 3.

  **A smaller first step** fixes what the user sees in examples 2 and 3: make `readRange` also
  skip events of synced calendars that aren't selected (`selected OR sourceId IS NULL`). That's a
  one-line core change. Unticked calendars then vanish from the view at once, and the run deletes
  the rows when it can. Recommended with the calendar page (milestone 7); the full K1 stays
  optional.

### Summary

| Id                                     | Change                                                   | Needed by                                    | Blocking                   |
| -------------------------------------- | -------------------------------------------------------- | -------------------------------------------- | -------------------------- |
| N1                                     | `notes.readContent`, `content` in `notes.create`         | Note page, task note, event note             | Done (#110)                |
| X1                                     | DTO types and enums to `src/common`                      | Entity components (milestone 3)              | **Yes** for the components |
| T5                                     | Nullable fields in `tasks.update`/`projects.update`      | Date pickers, clearing links                 | **Yes** for clearing       |
| S2                                     | Each workspace's `lastPage`, in its manifest             | Reopen last page                             | Done                       |
| T6                                     | Optional `dueDate` on create                             | Create dialogs                               | Done                       |
| P1                                     | Stats on `projects.list`                                 | Projects list/cards                          | Done                       |
| T2                                     | Bulk task updates                                        | Selection bar                                | No (sequential)            |
| S1                                     | Partial settings update, reset                           | Settings                                     | No (whole object)          |
| A2                                     | Menu commands event, menu items                          | Menu                                         | Done                       |
| C1–C4                                  | Convert, duplicate, copy as Markdown, project with tasks | Detail menus, create project                 | Done                       |
| N2                                     | Note Show in Finder                                      | Note menu                                    | No (hide item)             |
| E1                                     | Empty trash                                              | Trash                                        | No (hide action)           |
| R1                                     | Status/colour in search                                  | ⌘K, "@" menu                                 | Done                       |
| R4                                     | Match counts per type                                    | ⌘K's type filter                             | Done                       |
| K0                                     | `readRange` skips unselected synced calendars            | Calendar (unticked calendars vanish at once) | No, but cheap              |
| T1, T3, T4, P2, A1, A3, A4, K1, R2, E2 | See above                                                |                                              | No                         |
| S5                                     | `keyboardMode` setting                                   | Vim mode                                     | Later                      |
| S3                                     | `calendar.hideWeekends`                                  | Settings, Calendar                           | No                         |

## Milestones and PR breakdown

Each milestone ends with the app runnable (`npm run dev`) and the checks passing (`npm run
typecheck`, `npm run lint`, `npm test`). Main-process changes land as their own PRs ahead of the
page that needs them.

1. **Router foundation (done).** The router and plugin; `router.tsx`; the root route with
   `ToastProvider`, the splash and the DevBrain-unavailable screen; `/onboarding` and
   `/app/$workspaceId` layouts, the latter opening the workspace its URL names; `WorkspaceShell` with the
   real sidebar (nav, workspace menu) and placeholder pages loading real data; not-found and error
   pages; back/forward wired; scroll restoration; `App.tsx` and `workspace-opening.ts` removed;
   `refetchOnWindowFocus` off. _Main:_ the window's first route (`initialRoute`), S2 per
   workspace, `app.showLogFile`, `workspaces.openLast` removed.
2. **Onboarding (done).** Welcome, Create workspace (the shared form, also as the in-app dialog),
   Choose workspace, Open Existing Folder, error states.
3. **Shared app pieces (done).** Entity components moved to core's shapes, with `FormatProvider`
   (luxon), after X1 moves the shared types; `TaskList`, `BoardColumn` and `CardGrid` virtualized; `useOpenEntity`; error
   toast and `useConfirm`; Recents/Favorites/SyncStatus in the sidebar; page header slot and
   breadcrumbs; the keyboard layer (built: `src/renderer/keyboard/`) mounted as Keyboard's "Wiring
   it in" says, with the default keymap, the list keys moved out of `TaskRow`/`TaskList` into it,
   and the shortcuts dialog. _Main:_ X1 first. As built: the pieces are in `src/renderer/layouts/workspace` and `src/renderer/shared`
   (`use-open-entity.ts`, `use-record-view.ts`, `mutation-errors.ts`, `use-confirm.tsx`,
   `use-move-to-trash.ts`, `page-header.tsx` with `PageHeaderSlot`, `SidebarEntities.tsx`,
   `use-app-commands.ts`); `FormatProvider` and `KeyboardProvider` are in the root layout, around the
   dialogs; tRPC declares a pass-through transformer, so routes' outputs are typed with their
   `Date`s, as structured clone delivers them.
4. **Tasks (done).** List view with filters/sort in search params, row menu, selection bar; group view;
   board with the task sheet; create task and subtask dialogs; task page. _Main:_ T5, T6, T2,
   C1–C3. As built (`src/renderer/features/tasks`):
   - Layout: the shared data and actions at the folder's root (`queries.ts`, `search.ts`,
     `loaders.ts`, `use-task-actions.ts`, `use-tasks-search.ts`); `views/` the Tasks page with
     `list/`, `group/` and `board/`; `detail/` the task page;
     `sections/` the description, subtasks and task note both of those show; `create/` the
     Create task dialog; `menus/` the row menu and the property pickers.
   - Search params are snake case (`group_by`, `due_date`, `not_started`), resolved against
     `settings.tasks.*` at render (`search.ts`). `due=none` needed a core filter, `noDueDate`.
   - The list and group views list subtasks too: each is placed under its parent when the parent is
     loaded (`arrange.ts`, as Figma's list shows "Mobile fallback" under its parent), else where
     the sort puts it, with the parent's pill; → and ← (and the row menu) show and hide them. The
     board's columns list top-level tasks.
   - A group's "Add task" opens Create task with the group's project, status, priority or date,
     rather than an inline `QuickAddRow`. Groups load once their heading has been on screen; a
     project group with no tasks for the filters is left out once loaded.
   - The selection bar uses `tasks.updateMany` and `archive.archiveTasks` (T2).
   - The board's sheet docks by portalling into the shell's sheet column
     (`useWorkspaceShell().sheetContainer`), which opens while the sheet is in it; the calendar's
     event sheet can do the same. It floats in compact windows. Board cards keep
     `BoardColumn`'s own ↑/↓/↵; the list keys aren't bound on the board yet.
   - The task note is the note whose `linkedTaskId` is the task (`notes.list({ filter: {
linkedTaskId } })`), separate from the task's event or note link.
   - The menu's Convert to project (confirmation, then the project's page), Duplicate (⌘D, then
     the copy's page) and Copy as Markdown ("Copied" toast) call C1–C3.
5. **Notes (done).** List and cards, note page with the editor and autosave, linked tasks,
   `useEntityResolver`. _Main:_ N1 (before this milestone), N2. As built (`src/renderer/features/notes`):
   - Layout as Tasks': `search.ts`, `queries.ts`, `loaders.ts`, `use-note-actions.ts`,
     `use-create-note.ts` at the root; `views/` the Notes page (list and cards); `detail/` the
     note page; `menus/` the row menu and the link and task pickers.
   - The list is a new design-system `NoteList` (virtualized `NoteRow`s, focus and selection by
     id, as `TaskList`'s); the cards are `VirtualCardGrid`. Selected rows show a selection bar
     with Move (project), Favorite and Move to trash, run one note at a time (no bulk note
     routes). The list keys open (↵), select (X), favorite (F) and trash (⌘⌫) the selection or
     the focused row. `SelectionBar` now animates in and out (`open`), for tasks too.
   - A card with no text says "Empty note"; a row or card with no title says "Untitled".
   - `link=event` / `link=task` needed a core filter, `linkedTo` (any event, any task); `link=none`
     is both links null.
   - New Note, N and the sidebar's compose button (now New note, N) create an empty note and open
     it with its title focused (history state `newNote`). On the Notes page filtered to a
     project, the note goes in that project.
   - The note page's pills follow Figma `7421:36683`: the project (or "+ Add to project"), the
     task or event the note links to, and the tasks made from it ("3 tasks · 2 in progress"), or
     "+ Add task" (a new task linked to the note, or Link existing task ›). The Tasks section
     shows once it has a task. Link to › (in the "…" menu and the row menu's Change link ›) picks
     an event or a task.
   - Saving: `useEditorAutosave` (`shared/hooks/use-autosave.ts`, shared with the task description)
     saves 500ms after typing, flushes on unmount, window blur and the start of a workspace
     switch, and loads into the editor only text it would not save itself: each save is written
     into the query's cache first ([editor.md](../editor.md#saves-and-changes-from-outside)).
   - Editors take `useEditorHost()` (`shared/hooks/use-editor-host.ts`): search, links,
     `useEntityResolver` and `useOpenEntity`. Pills subscribe through a new `EditorHost.watchEntity`;
     `resolveEntity` returns null for an entity known to be gone.
   - The task and note pages' loaders also prime the event, note or task the entity links to
     (`primeLinks`, `shared/api/loaders.ts`), so the link pill is there on the first frame; a
     failed read leaves the pill to load on its own. The note page's loader awaits the note's
     tasks too, read alongside the note: the tasks pill under the title needs them.
   - Sheets beside a page, as the board's: on the note page, a task in its Tasks section opens in
     the task sheet (`?sheet=tsk_…`); on the task page, the task note card and "+ Add a task note"
     open the note in `NoteSheet` (`src/renderer/sheets`, `?sheet=nte_…`): its title, "Edited …",
     project and body, saved with the note page's editor and autosave. Back closes either; ⤢ opens
     the full page. The board's task sheet still opens the note's page (the task is the sheet).
     The task note dialog (dropped in milestone 4) is not coming back.
   - The "…" menu's Duplicate (⌘D, then the copy's page) and Copy as Markdown, and the row menu's
     Copy as Markdown, call C2 and C3 (`notes.duplicate`, `notes.toMarkdown`).
6. **Projects (done).** List and cards, project page with tabs, create project dialog. _Main:_ P1,
   C4. As built (`src/renderer/features/projects`):
   - Layout as Tasks': `search.ts`, `queries.ts`, `loaders.ts`, `route-api.ts`,
     `use-project-actions.ts` at the folder's root; `views/` the Projects page; `detail/` the
     project page and its tabs; `create/` the Create project dialog. The routes are
     `routes/app/$workspaceId/projects/index.tsx` and `$projectId.tsx`.
   - The list is a `ProjectList` (new in `lists/`, as `NoteList`: virtualized `ProjectRow`s, focus
     and selection by id); the cards a `VirtualCardGrid` of `ProjectCard`s, whose status pill
     opens the status menu. Selected rows show a selection bar with Status, Favorite and Move to
     trash, run one project at a time (no bulk project routes); the list keys open (↵), select
     (X), favorite (F) and trash (⌘⌫). Rows and cards have a right-click menu (Open, Favorite,
     Move to trash).
   - The Tasks tab is the tasks page's views (`features/tasks/components/views/TasksView`) with the project fixed:
     the views read their state from a `TasksSearchProvider` (`use-tasks-search.ts`), which the
     tasks page fills from its URL and the Tasks tab from the project page's (its params beside
     `tab`, the project left out). The Filter menu then has no Project, Group by no "Project" (it
     groups by status), and New Task and "Add task" file the task in the project.
   - The Overview follows Linear's project page: the project as a document on the left (at most
     720px) and a rail of cards on the right (one column, the rail under, below 1180px). The document is the header (the tile in the project's colour, which opens Change
     colour; the name as an `EditorTitle size="lg"`, saved as a task's title is; status and
     dates as pills with how long is left; the description, which is the page's body). The
     project's tasks are not listed here: they are the Tasks tab's (the Overview had Open tasks
     and Recently completed sections until Dec 2026, which repeated that tab). The
     rail's cards are Progress (the percent, a bar split by status, and a row per status and
     for the overdue tasks, each opening the Tasks tab on them, with "+" opening New task for
     the project) and the latest notes, with "+"
     for a new one. This replaces Figma's full-width groups (`7159:12540`). With no tasks,
     Progress says "No tasks in this project yet." over Move Tasks Here (the
     Tasks page's tasks in no project).
   - `ProjectHeader` takes its tile, name and "time left" as slots (`icon`, `title`, `meta`) and
     `duePicker`/`startPicker` (clearable dates); its progress pill and "+ Add" are gone. The tabs
     are `Tabs variant="ghost"` (quiet pills with icons, the current one filled, at the card's
     top left; they were underlined, `variant="line" size="lg"`, until Nov 2026). "N overdue" opens the Tasks
     tab's list view filtered to overdue tasks; core's `numOfOverdue` counts tasks due before
     today, as that filter and the rows do (it counted those due earlier today too). Colours are
     stored as `#rrggbb` (`shared/lib/workspace/colors.ts`'s `SWATCH_HEX`), as `projects.update` takes no
     swatch names; "Change colour" is a submenu of the six swatches rather than the editor's
     `ColourMenu`.
   - The Notes tab draws `NoteCard`s and opens them on the note page with `useOpenEntity`. New note (the menu's and the tab's) creates an empty note in the project and
     opens it. Copy as Markdown calls C3 (`projects.toMarkdown`).
   - New project is the `project.new` app command (no key: ⌘K lists it), the Projects page's New
     Project and its empty state, and Home's Get started "Start a project". The plan names no
     sidebar entry for it.
7. **Calendar.** Add FullCalendar; `CalendarView` themed to the `TimeGrid`/`MonthGrid` guides,
   with its guide and stories, then retire those two; `toEventInputs` and `occurrencesBetween` with
   tests (settle the adapter spec's `TZID` checks first); week/day/month from the URL; right panel
   and agenda; event sheet with occurrence editing; create event dialog; visibility filter. _Main:_
   K0.

   **Done.** `CalendarView` and the adapter landed first (#121); the page is
   `src/renderer/features/calendar`, at `/app/$workspaceId/calendar`. As built:
   - Layout: `search.ts` (the params) and `range.ts` (the range a view and date show, checked
     against FullCalendar's own `activeRange`, weekends hidden or not, the week from Monday or
     Sunday), `queries.ts`, `loaders.ts` and `use-event-sources.ts` at the folder's root;
     `header/` the header and the Filter menu; `panel/` the right panel; the event sheet is in `src/renderer/sheets`;
     `edit/` the occurrence-scope logic (`occurrence.ts`, pure and tested) and its dialog;
     `create/` the New event dialog; `pickers.tsx` the day, time, repeat and calendar pills both
     use.
   - The header's month and Filter fill the shell header's place, and the view, ‹ Today › and New
     Event its actions, as Figma draws one row; there is no `PageToolbar`. It steps down as the
     header narrows (beside the sidebar, the window bar and the sheet; `headerLayout`): the short
     month and Filter without its value, then Filter and New Event as icons, then the view switch
     as a menu and Today as an icon, so the two sides never meet and the month is never cut.
     Another date or view pushes a history entry (Back returns to the week or view before), as
     the sheet does (Back closes it).
   - `useCalendarItems` reads `events.listForCalendar` for each visible calendar in one
     `useQueries` (`staleTime: Infinity`, so only the invalidator makes it stale) and gives
     `CalendarView` the events as one array; FullCalendar loads nothing itself. A change refetches
     every query and the grid draws each answer as it comes; a range not read before
     is stood in for by the one shown before. The loader primes the range shown without waiting
     for it; the ranges either side are read too, and again after a change. A read that lasts 150ms shows a skeleton
     strip. (Until Nov 2026 FullCalendar's event source functions did the reading, refetched from
     a subscription to the query cache: see the adapter note's "Fetching" for why not.)
   - The right panel shows in wide windows while no sheet is open (the sheet takes its column).
     The agenda reads every visible calendar for today and tomorrow in one call and expands it
     with `occurrencesBetween`; tasks due come from `tasks.list` with `dueOn`, after the events.
   - The event sheet edits in place (title, day, start and end, repeat, calendar, location, meeting
     link, description). An edit of a series' occurrence opens "Change a recurring event" with
     This event, This and following events and All events, leaving out what that change can't
     use (`editScopes`): "This event" for a new calendar or rule, "This and following" for a rule
     core can't split. The changes are a draft until Save, at the sheet's foot, so the question is
     asked once for all of them (routing.md, "Sheets"). After "This event" or "This and following" the sheet shows the row
     or series core returned. Delete asks with `useConfirm` for a one-off and the same choices
     for a series. Figma's dialogs show only This event and All events; the third choice follows
     the adapter spec.
   - The event note is the note whose `linkedEventId` is the event (for a series, the series',
     not one occurrence's). The sheet's Event note shows its card (`TaskNoteCard`: title, tasks,
     date), which opens the note in the sheet as an item of its own (`?sheet=nte_…`, keeping
     `occurrence`): `NoteSheet`, the same sheet a task page shows its task note in, which for a
     note linked to an event adds a strip naming the meeting (`EventStrip`: how soon, its times
     and place, Join; for a series opened with no occurrence, how it repeats), "‹ Event" back to
     the event and "Type / for blocks · Notes save as you type" under the body. With no note yet:
     "+ Add a note" creates one named after the event and opens it with the caret in its body, and
     the section's "Link" makes an existing note the event's (a searchable menu of the 50 notes
     edited last). Figma's empty state in the sheet (`7411:34597`: Start Note, or N) is not
     built: a note that doesn't exist has no id for the URL to name. Linked tasks are `tasks.list({ filter: { eventId } })`; "+ Add" opens
     Create task linked to the event (linking an existing task, Figma's "Link a task", needs a
     task picker and is left for later).
   - `?sheet=tsk_…` shows the board's `TaskSheet`. The sheet's `events.get` doesn't retry
     `not_found`, so a delete's refetch settles at once and the sheet closes.
   - A slot click opens New event for `defaultEventDuration`, a drag for its range, a month or
     all-day click for that day; New Event starts at the next hour today (9:00 on another day).
   - Not done: dragging and resizing events (not designed), the ⤢ "open as page" (events have no
     page), focus/tentative/out-of-office as choices in Create event (`7424:45312`; they are drawn,
     not set).

8. **Home (done).** Summary/section logic with tests over fixed `now`s, capture box with parsing, the
   time-aware rows. As built (`src/renderer/features/home`):
   - `summary.ts` chooses the greeting, the summary sentence and the one section. A meeting
     counts as now from an hour before its start (so a meeting in 12 minutes wins over overdue
     tasks, as Figma's Home frame shows); tasks due today or overdue are now; a project is due on
     its day. Ties go Meetings, Tasks, Projects. Only today's meetings choose Meetings; tomorrow's
     first one is the dimmed last row. With nothing coming up: recent notes, then recent projects
     (`projects.list` by `updatedAt`), then Get started, whose rows go as each step is done.
     All-day events, focus time, out of office and declined invitations aren't meetings.
   - "New" (the "Welcome to ‹name›" greeting and the first-run copy) is a workspace with no
     tasks, projects, viewed notes, meetings today or tomorrow, or integrations.
   - The clock is `FormatProvider`'s minute clock (`useFormat('minute')`), not a second timer;
     the reads are keyed by `useFormat('day')`'s day, so they re-key at midnight and keep the
     previous day's data up until the new day's arrives.
   - `capture.ts` reads a date and an event's time (with chrono) and a `#project`
     (the longest title that matches), the last of each when named twice; a pick in a picker wins
     over the text. An event without a time starts at the next half hour (9 AM on another day),
     lasting `calendar.defaultEventDuration`.
   - Join shows from 5 minutes before the start until the end (`HomeMeetingRow` shows it when
     given `onJoin`), and opens the link through `workspace.openUrl`.
   - Start a project goes to Projects until the Create project dialog lands; Connect goes to
     Integrations, without opening its connect dialog yet.
9. **Search (⌘K) (done)** with recents and Go to commands. _Main:_ R1, R4. As built
   (`src/renderer/features/search`):
   - `SearchDialog`, shown with `useOpenSearch` by the `search.open` command (⌘K) and the
     sidebar's search button. Per settled query (300ms, so results change when typing pauses rather than mid-word),
     one `search.search` for the selected type (every type for "All"), up to the route's page
     limit (200), and one `search.counts` (R4) for the chips and group labels, which count every
     match. "All" lists five of each type; a type's own filter lists up to 200 of its own
     matches. Switching the filter (Tab, ⇧Tab) keeps the list on screen until that type's search
     lands (`results.ts` groups them).
   - Rows draw the entity's glyph from R1 (a task's status, a project's or event's colour through
     `resolveColor`) and a synced item's key as its `SourcePill`. ↑↓ move and ↵ opens, through
     `useOpenEntity`.
   - With a type filter and nothing typed, the type's ten latest (`use-at-rest.ts`): tasks, notes
     and projects by last update (their `list` routes sorted by `updatedAt`), events by last view
     (`recents.list`), as no route lists events by update.
   - An empty query shows "Recent" (`recents.list`, five) and "Go to": the registry's `nav.*`
     commands, run with `useRunCommand`, with their keys from the active keymap
     (`commandShortcut`).
   - No results: "New Task “query”" (Create task with that title) and "New Note" while `note.new`
     is registered.
   - While a search runs, the last one that finished stays on screen (its results or its
     no-results state, and its counts), even across emptying the box, so typing never blanks
     the list. Until the dialog's first search finishes, Recent and Go to stay, with no
     counts.
   - Results aren't virtualized: at most 200 rows, and "All" draws at most 20.
10. **Trash, Integrations, Settings (done).** _Main:_ E1, S1, S3; A3 and K1 not needed (the
    providers are hard-coded). As built:
    - **Trash** (`src/renderer/features/trash`): `?tab` (snake case, `sort` reserved) over
      `archive.listArchived`, infinite and virtualized in the page (`TrashList`, on
      `components/lib/virtual`); Restore with "Restored · Open", Delete asking per
      `confirmBeforeDeleting` in `deleteConsequence`'s words (docs/deleting.md), the right-click
      menu (`7175:29207`), Empty Trash in the toolbar (no frame draws it) reporting
      `keptTaskIds` and `filesNotRemoved`. A row opens its item's page: `tasks.get` now returns a
      trashed task (`getById(…, { includeArchived })`), shown inert under `TrashedNotice` with
      Restore. A trashed project or note still opens on not-found: `projects.get` and `notes.get`
      refuse trashed rows (follow-up "Open trashed projects and notes read-only").
    - **Integrations** (`src/renderer/features/integrations`): an `IntegrationAccount` per account,
      statuses from `sync.status` and `integrations.list` refetched on the push events, and
      `sync.progress` counted into "Syncing… 24 so far". Connect menu and the empty page from a
      hard-coded `PROVIDERS`; Linear's key dialog (connect, and Update API Key for a rejected key,
      with the rejection under the field); Google's waiting dialog, whose Cancel, Esc or click
      outside calls `cancelConnect`. Every switch is locked while a connect or reconnect runs
      (`useConnecting`). Disconnect counts with `previewDisconnect` first.
    - **Settings** (`src/renderer/features/settings`): `?tab` in a `document` `PageContent`; every
      control writes its one path through `settings.set`, optimistically (`useSetSetting`, which
      applies only the last answer when writes overlap). General has Reset settings in the danger
      zone with Delete workspace (typed name, then `/onboarding`, which `followOutsideChanges`
      would also do). Import shows the summary dialog with View Tasks / View Notes; Export tasks
      offers CSV or JSON; the export toasts say where, with Show in Finder (added in milestone 11,
      `app.showFile`).
    - Tests: `tests/routing/{trash,integrations,settings}.test.ts` over the fake main (which now
      takes per-test `routes` and `push`es events), and unit tests of the pages' words and
      helpers in `tests/{trash,integrations,settings}`.
11. **Menu commands and polish.** _Main:_ A2 (done): the menu's New Task, New Note, Settings…,
    Find…, Go to, Import and Export run the window's commands through `app.command`, so the menu's
    imports and exports are the Settings page's own flow; export toasts have Show in Finder. Tests: `tests/runtime/menu.test.ts` and `tests/ipc/transfer.test.ts`
    in main, `tests/routing/menu.test.ts` in the renderer. Compact-window behaviour checks against the
    responsive frames (`7602:42368`), light theme checks, empty/loading/error states on every
    list, accessibility pass (focus order, labels, the sheet and dialogs' focus traps).

Milestones 4–7 are independent after 3 and can run in parallel.

## Testing

- **Unit (Vitest, node):** search schemas (defaults, `.catch` on bad values, round trip through
  `Link`), `landingPage`, the `FormatProvider` formats over luxon (pinned `now`, both time formats),
  `isOverdue`, `resolveColor` on bad input, `toEventInputs` against the adapter spec's examples, `occurrencesBetween` at the
  instants core expects (series, EXDATEs, occurrence rows, all-day, DST change), Home's summary
  and section choice, the capture box parser, and the key dispatcher (sequences, scopes, typing
  targets, `mod` per platform).
- **Routing (Vitest, happy-dom):** built in `src/renderer/tests/routing`: a memory-history router
  over the real route tree, with a fake main behind the IPC bridge (`fake-main.ts`). See
  [routing.md](routing.md) § Tests. Later milestones add: not-found for a missing task, `open`
  param opening and Back closing the sheet.
- **Pages:** a smoke test per page that renders with fixture data through the fake bridge and
  checks its main states (loading, empty, data). Keep them few; the components' stories already
  cover how they look.
- **End to end:** built in `e2e/`: Playwright's Electron support (`_electron.launch`) over a
  temporary DevBrain folder, empty or seeded with `seed:dev`'s code. See
  [testing.md](../testing.md).

## Open questions

Settled in review (Nov 6 2026): the route is `/app/trash`; events have no page of their own (the
sheet is their detail view); the calendar uses FullCalendar; new workspaces from inside the app use
a dialog; Help stays disabled until there is help; paths and param values use snake case; Hide
weekends is a calendar setting; the shared types move to `src/common`; Home greets without a name.

Raised by milestones 1–2:

- **A missing folder** (`7423:37281`) offers "Locate Folder…" in Figma, and a stale entry "Remove
  from list": neither has a route (core can only delete the _open_ workspace, and importing the
  moved folder fails as `already_added`). The error screen offers Back or Choose a Workspace until
  one is added.
- **Two windows** on different workspaces would fight (main opens one at a time); see
  [routing.md](routing.md).

## Out of scope

- Multiple windows (the router and invalidator already work per window; nothing opens a second).
- Vim keyboard mode itself (its keymap, the mode line, hints, the `:` line, Normal mode in the
  editor). The keyboard layer is built so it slots in; see Keyboard.
- Drag and drop in the calendar; manual ordering on the board (T4).
- Notifications and reminders (none designed).
- Syncing the Claude design-system page and Figma with the code (separate, per `CLAUDE.md`).
