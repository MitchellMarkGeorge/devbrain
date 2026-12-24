# Performance and memory with a large workspace

How DevBrain behaves with about 10,000 tasks: how to make such a workspace, how to measure it, what
was found and fixed, what is left, and budgets to check against. Measured in November 2026 and
again, with memory and idle cost, in December 2026 (the V1 pass), on Linux (Electron 45 under xvfb,
a production build), on `main`.

**In short.** Lists, pages, search and the calendar are fast at this size: a list query costs
1–14 ms in main, a page paints in 70–160 ms, the app does nothing while idle, and nothing it holds
in memory grows with use. The December pass fixed five things, each under
[What December fixed](#what-december-fixed). What is left, under [Open](#open):

| What                                              | Now                                   | Matters in real use?                    |
| ------------------------------------------------- | ------------------------------------- | --------------------------------------- |
| Opening a note with hundreds of to-dos            | 3.3 s for the seed's 200 KB note      | Only for very long checklist notes      |
| A list scrolled dozens of pages deep, on a change | every loaded page read again          | Only past a few thousand rows scrolled  |
| The calendar's month, on a change                 | three months read again, 3 MB here    | Only with hundreds of tasks due a month |
| A task page's pickers                             | their rows read as the task opens     | Hardly: 40–80 ms of main here           |
| A note's mentions                                 | one IPC call each, again after a save | Hardly: about 1 ms per mention          |
| Restoring 200 tasks from the trash                | 280 ms in main                        | Hardly: a rare, one-off pause           |

Numbers here come from one cloud container. They move by 10–20% between runs, and single runs of
`perf:core` by more; treat them as relative, compare a change against `main` on the same machine,
and see [What to check on real hardware](#what-to-check-on-real-hardware).

## The large workspace

`npm run seed:large` (`setup_dev_workspace.mts --size=large`) makes it through the services the app
uses, so every rule, index and search entry is as the app would make them:

| Rows               | Count                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Projects           | 200 (the 15 base projects, then each per team), mixed statuses                                                                                                                                         |
| Tasks              | 9,903: 6,205 top-level and 3,698 subtasks (1,001 of them the task tree below); 15% of the regular ones undated                                                                                         |
| Notes              | 3,067: p50 0.5 KB, p90 10 KB, p99 51 KB, and one synthetic note of 200 KB with 354 to-dos, 57 code blocks and about 650 mentions, far more than a real note holds ("Engineering handbook (long note)") |
| Events             | 5,000: 30 recurring series (6 kinds for 5 teams, from six months back) and 4,970 one-offs over ±180 days                                                                                               |
| Task tree          | one High parent with 1,000 subtasks, a hundred under it and nine under each of those ("Migrate every endpoint to v2 (1,000 subtasks)"), which the task list sends alone and expands on a click         |
| Favorites, recents | 67 favorites; 231 entities viewed                                                                                                                                                                      |
| Trash              | about 1,100 rows (10 projects with their tasks and notes, 300 tasks, 100 notes)                                                                                                                        |

The database is about 40 MB and the search index holds about 17,000 entries. The seed is
deterministic (`--seed`, 42 by default); dates are relative to the day it runs. It takes about a
minute. It is denser than a person's workspace in two ways that show below: about 28 events a day,
and about 900 tasks due in a month.

```sh
npm run seed:large -- --path=.perf --reset      # its own DevBrain folder; --name to rename
```

## How to measure

Three scripts: one for main's code alone, one for the app as a person uses it, one for memory.

**Core and SQL: `npm run perf:core -- --path=.perf [--plans] [--runs=30] [--json=out.json]`.**
Opens the workspace in Node (on Electron's, like the seed) and times each read a page makes, with
the inputs the pages send, then the writes: a bulk and a single status change, and trashing and
restoring 200 tasks and a project (each undone). It records every statement each read runs and
prints its `EXPLAIN QUERY PLAN` with `--plans`, flagging a scan of a whole table and a temporary
sort. It also times `workspaces.open` and the copy of the database that opening makes.

**The app: `npm run build`, then `xvfb-run -a npm run perf:app -- --path=.perf [--json=out.json] [--shots=dir]`**
(no xvfb on a desktop). Launches the built app through Playwright's Electron driver (from
`@playwright/test`, which the end-to-end tests already install) and walks through startup, a
switch, every page, scrolling, the long note, ⌘K, a bulk edit and a sync page. Each step is timed in
the page, from the navigation to the frame its content first shows (polled each animation frame),
with the renderer's long tasks (over 50 ms) counted. Main's IPC handler is wrapped for the run, so
each step also reports its calls, their time in main and their size. A sync page is played as main's
`db.changes` push for the tasks, projects and events a page writes, which is what the renderer sees
of one. A step whose content never shows is reported as failed (with a screenshot under `--shots`)
and the run goes on: fix its selector, as the pages have changed under the script before.

**Memory: `xvfb-run -a npm run perf:memory -- --path=.perf [--json=out.json] [--repeats=10]`.**
Launches the built app with `gc()` exposed and samples, after a collection in main and in the page:
each process's resident memory (`app.getAppMetrics`), the JavaScript heap of main and of the
renderer, and the page's DOM nodes and listeners. It samples at startup, after a tour of every
page, after ten more tours and ten more again, after 30 sheets opened and closed (twice), 20 ⌘K
searches (twice), 10 workspace switches there and back (twice), the tasks list scrolled to its end
and left, and the long note opened and left four times. Growth that a repeat adds and the next
repeat adds again is a leak; a step up that then stays flat is a cache filling.

Things to know when measuring:

- **Build before the app scripts, all of it** (`npm run build`): they run `dist`, and a stale
  `dist/main` measures the old main.
- **Run the app scripts on a copy.** They write to the workspace (a second workspace to switch to,
  typing in the long note, the status of 200 tasks). A DevBrain folder's registry records absolute
  paths: keep a copy of the seeded folder and copy it back to the same place before each run, or
  seed again.
- **A harness can leak for the app.** Playwright's `waitForSelector` returns a handle that keeps
  its element, and all it is attached to, alive: 40 searches looked like 12,000 leaked DOM nodes
  until the script stopped holding the palette's input. To find what holds something, take a heap
  snapshot over CDP (`HeapProfiler.takeHeapSnapshot`) and walk back from the node to a root; a
  retainer named "DevTools console" is the harness.
- **A development build logs every IPC call to the window's devtools**, which a packaged app does
  not (electron-log's `ipc` transport is on only when the app isn't packaged). It adds about
  0.5 ms to each call's round trip here. In a packaged app a call's log line costs about 20 µs
  (the file and the console), so per-call numbers below are a little high.
- **For where the time goes**, build the renderer unminified
  (`npx vite build --config vite/renderer.config.ts --minify false`) and record a CPU profile over
  CDP (`Profiler.start`/`stop`) around the step; function names then read as in the source.

## The numbers

App, large workspace. Times are to the first frame showing the step's content; long tasks are the
renderer's. "Before" is `main` when the December pass began, "now" after it.

| Step                                          | Before (December)                  | Now                              |
| --------------------------------------------- | ---------------------------------- | -------------------------------- |
| Startup, launch to Home                       | 1.29–1.50 s                        | 1.26–1.46 s                      |
| Switch to another workspace                   | 679 ms                             | 668 ms                           |
| Switch back, to Tasks                         | 781 ms (288 ms in main)            | 733 ms (321 ms in main)          |
| Home                                          | 152 ms, a 111 ms long task         | 85–102 ms, long tasks ≤ 51 ms    |
| Tasks list, first paint                       | 145–158 ms, a 128–135 ms long task | 91 ms, a 76 ms long task         |
| Expand a parent with 1,000 subtasks           | 265–307 ms                         | 251 ms                           |
| Tasks list, scrolled to the end               | 12.7 s of long tasks over 56 pages | 2.1 s of long tasks              |
| Tasks grouped by project                      | 211–222 ms, 26 calls               | 144 ms                           |
| Board                                         | 190 ms                             | 78–101 ms                        |
| Open a task (subtasks, a note)                | 210 ms, 102 ms in main             | 114–156 ms, 60–81 ms in main     |
| Notes cards                                   | 114 ms                             | 65–68 ms                         |
| Open the 200 KB note                          | 39.6 s                             | 2.6–3.3 s                        |
| Type in it, per key p50 / p95                 | 31 / 36 ms                         | 21–28 / 30–37 ms                 |
| Its autosave and the refetch                  | 388 calls, 627 ms in main          | 388 calls, 470–540 ms in main    |
| Projects list, leaving the note               | 502 ms (a 441 ms long task)        | 460–560 ms (the same)            |
| Calendar month                                | 390 ms, 3 MB of events and tasks   | 250–295 ms                       |
| Calendar week                                 | 280 ms                             | 270 ms                           |
| Trash                                         | 117 ms                             | 64–73 ms                         |
| Tasks list again, having scrolled to its end  | 231 ms, 58 calls, 401 ms in main   | 123–171 ms, 58 calls, 360–440 ms |
| ⌘K, "design system", last key to last answer  | 272 ms (120 ms of it the debounce) | 267–277 ms                       |
| Status of 200 tasks                           | write 1,432 ms                     | write 155–169 ms                 |
| A sync page with the tasks list scrolled deep | 63 calls, 406 ms in main           | the same                         |
| A sync page with the month open               | 13 calls, 136 ms in main, 3.1 MB   | 13 calls, 93–122 ms              |
| A sync page with Home open                    | 16 calls, 29 ms in main            | the same                         |

Core (`perf:core`), p50 / p95 over 30 runs, now:

| Call                                                   | p50 / p95         | Size        |
| ------------------------------------------------------ | ----------------- | ----------- |
| `workspaces.open`                                      | 205–234 ms        |             |
| of which the copy of the database                      | 180–195 ms        |             |
| `tasks.list`, a page of 100 (list, Home, board)        | 2.2–3.3 / 3–6 ms  | 67–79 KB    |
| `tasks.list`, a task's Make subtask of                 | 2.7 / 3.1 ms      | 78 KB       |
| `tasks.tree`, 100 roots (list, a group, Focus)         | 2.5–8.4 / 3–10 ms | 45–124 KB   |
| `tasks.subtree`, the parent with 1,000 subtasks        | 14–23 / 23 ms     | 693 KB      |
| `tasks.listDueBetween`, a week / a month grid          | 2.7 / 14 ms       | 87 / 750 KB |
| `tasks.count`, due today / Focus                       | 1.3 / 3.4 ms      |             |
| `tasks.get`, `tasks.subtasks`                          | 0.2–0.7 ms        | 1 KB        |
| `projects.list`, 200 with stats                        | 8.9 / 9.9 ms      | 89 KB       |
| `notes.list`, 100                                      | 1.3 / 1.6 ms      | 96 KB       |
| `notes.readContent`, 200 KB                            | 0.9 / 1.3 ms      | 200 KB      |
| `events.listForCalendar`, a week / a month grid        | 3.1 / 8.9 ms      | 88 / 446 KB |
| `events.listMeetings` (the pickers' list)              | 13–16 / 19–22 ms  | 400–440 KB  |
| `search.search` "design system" / "d" / "standup", ⌘K  | 7.4 / 13.7 / 12.9 | 44–73 KB    |
| `search.counts`                                        | 3.8 ms            |             |
| recents, favorites, trash pages                        | 0.7–1.0 ms        |             |
| `tasks.updateMany`, 200 tasks                          | 126–163 ms        |             |
| `tasks.updateStatus`, twice                            | 1.8–2.5 ms        |             |
| `archive.archiveTasks`, 200 tasks                      | 52 ms             |             |
| `archive.restoreMany`, those 200                       | 280–295 ms        |             |
| `archive.archiveProject` / `restoreProject`, 106 tasks | 38 / 24 ms        |             |

### The task tree

The tasks list and group view read `tasks.tree` ([the task list as a tree](renderer/task-tree.md)).
Measured against `main` on the same machine and the same seed (on `main`, without the 1,000-subtask
parent), in November 2026:

| Step                                  | `main` (`tasks.list`)             | `tasks.tree`                          |
| ------------------------------------- | --------------------------------- | ------------------------------------- |
| Tasks list, first paint               | 92 ms, 12.6 ms in main            | 74 ms, 17 ms in main                  |
| Expand the parent with 1,000 subtasks |                                   | 194 ms; `tasks.subtree` 15 ms, 645 KB |
| Tasks list, scrolled to the end       | 36 s, 89 pages, 2 s of long tasks | 23 s, 55 pages, 0.6 s of long tasks   |
| Tasks grouped by project              | 108 ms, 47 groups, 126 ms in main | 139 ms, 47 groups, 184 ms in main     |
| A change with the whole list loaded   | 89 pages, 245 ms in main          | 56 pages, 300 ms in main              |

In core, p50 / p95 over 30 runs: a page of 100 roots by priority costs 6.8 / 8.1 ms (120 KB), open
tasks by due date 3.2 / 4.0 ms, a project's group 2.3 / 4.0 ms, against 1.4–2 ms for a page of
`tasks.list`; `tasks.subtree` for the 1,000 costs 11.5 / 19 ms. The page by priority is the
slowest because the seed's 1,000 High subtasks are the newest High rows, which the roots query
reads past. Over all 191 project groups, open or not, a page of the tree costs 1.6 times a page of
`tasks.list`. The walk down the subtrees names the parent index: without it, the "No project" group
read the project index at every step, 450 ms for the 1,000.

The Focus page's reads are `tasks.tree` with the `focus` filter, which no index serves: the
database works out each task's Focus group as it reads the sort's index, looking up time scheduled
only for a task its dates leave undecided. Measured in December 2026 on the same workspace, p50 /
p95 over 30 runs, for the next 7 days by priority: In progress 7.3 / 8.6 ms, To do 6.7 / 7.0 ms,
Overdue 6.5 / 7.2 ms and Completed 2.1 / 2.4 ms, so the Focus grouping's four reads cost about
23 ms in core. Another grouping's read of the whole set (next 14 days, by due date) costs 3.3 /
4.5 ms, and a board column 2.4 / 3.1 ms. The three open groups cost the most because fewer than
100 roots match, so each reads the whole index; the cost grows with the number of tasks.

### Meetings in search

A search with `withMeetings` (⌘K, the pickers, "@") expands the repeating events it finds in core
([occurrence-links.md](calendar/occurrence-links.md#search)). Measured in December 2026 on the large
workspace, p50 over 30 runs: "standup" in ⌘K, which finds five series, costs 8.6–9.1 ms against
7.5–7.6 ms without the meetings, and a search finding 25 series costs 3 ms more than without. Before,
the renderer read `events.listForCalendar` for the same five weeks beside the search, 5.3 ms and 372 KB,
and expanded it there. The pickers' list with nothing typed, `events.listMeetings`, costs 9.8 ms and
439 KB, which includes the expansion.

### The SQL

Every list and search query uses an index for its filter and its keyset order (`--plans`). The only
flags are temporary sorts of small sets, none worth an index:

- a board column (`status`, then priority order) and a project's group sort their rows by priority
  in a temporary tree: 1.9–3.3 ms for a page;
- the active projects by due date, and a note's tasks, sort a few hundred rows or fewer;
- search orders its matches by rank (`bm25`), which no index can give, and `search.counts` groups by
  type: 3–14 ms, the most a one-letter query.

The one missing index is the search index's own (finding 2).

The search index's own missing index (finding 2 of November) is now `search_index_entries`
([below](#search-entries-are-found-by-rowid)).

## What December fixed

Each with what it cost, what it costs now, and how it was measured. One commit each.

### The drag-region rule

`base.css` turned off the window's drag regions while a menu, select, popover or dialog is open
with `:root:has([data-light-dismiss][data-open]) * { -webkit-app-region: no-drag }`. A `:has()` on
the root with `*` after it makes Chromium recalculate the style of **every element whenever one is
added anywhere**: it can't tell whether the new element changes what the root "has", so everything
the rule could style is redone.

Measured in the page, in the seed's long note (13,600 elements): appending one `<span>` and reading
a computed style took 86–140 ms; with that one rule removed, 1.4 ms. A text edit, which adds no
element, cost nothing either way. Tiptap forces a style and layout pass for each React node view as
a note opens (`captureDOMSelection`, finding 3 below), so the long note took **39.6 s** to open,
36 s of it in that one function, where it took 4.1 s in November, before the rule. At ordinary
sizes the cost was smaller but everywhere: each row a list drew, each paragraph Enter made.

The rule now names what it turns off: `:root:has(…) [data-drag-region]`, and the three title bars
(`AppShell`, `WindowBar`, `WorkspaceShell`) mark themselves `data-drag-region`. `app-region` is
inherited, so turning a region off turns off everything in it, as before; with a layer open no
element computes `drag`, and with it closed they all do again (checked in the app). The same insert
costs 2 ms. The long note opens in 2.6–3.3 s, and Home, Notes and Trash lost their 90–110 ms long
tasks. `tests/styles/cascade-layers.test.ts` fails a stylesheet that follows a `:has()` on the root
with `*`, and one that sets `drag` in a component that doesn't mark itself.

### Search entries are found by rowid

`search_index` is FTS5, which can't index `entity_id`, so replacing or removing an entry by id read
the whole index: 6 ms an entry at 17,000 entries. Every task update re-indexes the task, so the
status of 200 tasks blocked main for 1.1–1.4 s, and a single edit for about 6 ms. The cost grew
with the index (at 2,000 entries, 0.6 ms an entry).

`search_index_entries` (migrations 0054, generated, and 0055, which fills it from the index) maps
each entity id to its FTS row's rowid, which FTS5 looks up directly. `SearchService` keeps the two
in step: an entry is added by inserting its map row and then the FTS row under that rowid, and
removed through the map; a rebuild also clears rows the map lost track of. Batches are written in
chunks, so one past SQLite's 32,766 bound variables no longer fails. A migration that rebuilds
`search_index` must copy each row with its rowid.

`perf:core`: `tasks.updateMany` of 200 tasks 1,121 → 126–163 ms; `tasks.updateStatus` twice
13.1 → 1.9 ms; search unchanged. In the app the bulk write is 1,432 → 155–169 ms. A created task
or note still only inserts (two statements where it was one): `tests/transfer/performance.test.ts`
(`DEVBRAIN_PERF=1`) imports 10,000 tasks in 4.4 s against 3.9 s before, inside the noise of two
runs here.

What is left of the bulk write, about 0.7 ms a task, is each task's own `updated` change: its
listeners index and re-read it one at a time, each in a savepoint. A batch change would make it
one write; it wasn't needed to get under a frame or two per hundred tasks.

### Top-level tasks and the parent index

A read of top-level tasks only (`excludeSubtasks`) filters on `parent_task_id IS NULL`. Most tasks
are top-level, but DevBrain never runs `ANALYZE`, and with no statistics SQLite takes that for a
selective equality: it read every top-level task through `idx_tasks_parent_task_id` (6,200 rows
here, each with its link lookup) and sorted them, where the sort's own index gives the first page
in order. The task page's Make subtask of candidates, read each time a task opens, cost 14.7 ms in
core; a board column was spared only because its status filter won.

`taskFilterClauses` now writes the term as `+parent_task_id IS NULL`, which SQLite will not pick an
index by. The candidates cost 2.8 ms; no other read's plan changed (`perf:core --plans`).
`tests/db/pagination-indexes.test.ts` holds the plan for each sort.

Gathering statistics instead (`PRAGMA optimize`) was looked at and left: it changes every plan at
once, in each user's database differently as their data differs, for one query that needed it. The
tree walk names its index for the same reason (`descendants`, `core/tasks/tree.ts`).

### The sidebar's meetings

The sidebar's Calendar item and its meeting card each expanded every repeating event of today
(`meetingsOf`: a walk of each rule from its first meeting, about 1 ms a series) **on every render**,
and they render on every navigation. A CPU profile of ten navigations between Home and Tasks
showed 334 ms of React's 1,529 ms there. `useMeetingsAhead` now works them out when the events or
the minute change: 111 ms of 1,148 ms, which is Home's own summary and the first render.

### A row's menus

A `TaskRow` drew its `StatusMenu` and `PriorityMenu` whether or not anyone would open them. Closed,
each is still a Base UI menu root, a trigger and a tooltip to mount. Measured by jumping the list a
screen at a time (each jump draws about 40 fresh rows): 96–115 ms a screenful, 55 ms with the two
menus left out, and no different without the context menu and the date button.

The row now mounts them when they are first needed: once it is pointed at with a mouse or focused,
or a menu is opened (the list's `S` and `P`, or a press on its button with no pointer over the row
first, as a touch's is). Until then each is its button alone, the same element, classes, name and
ARIA. A screenful draws in about 50 ms; the tasks list's first paint went from 145–158 ms (a
128–135 ms long task) to 91 ms (76 ms), and scrolling the list to its end from 12.7 s of long tasks
to 2.1 s. The tooltips, the menus by mouse and by key, and the press with no pointer first were
checked in the app, and the end-to-end flows pass.

The other rows (`NoteRow`, `ProjectRow`, `BoardCard`, `HomeRow`) were not profiled one by one; their
pages paint in 65–100 ms.

## Memory

`perf:memory`, large workspace, after a collection:

| After                                      | Main heap | Renderer heap | DOM nodes   | All processes (resident) |
| ------------------------------------------ | --------- | ------------- | ----------- | ------------------------ |
| Startup, idle on Home                      | 12.6 MB   | 13–14 MB      | 440         | 700 MB                   |
| A tour of every page                       | 13.5 MB   | 27–29 MB      | 1,000–1,600 | 780–790 MB               |
| 10 more tours, and 10 more                 | 14.3–14.4 | 33–35 MB      | 1,600       | 810–830 MB               |
| 30 sheets opened and closed, and 30 more   | 14.2      | 39–51 MB      | 2,440       | 730–745 MB               |
| 20 ⌘K searches, and 20 more                | 14.3–14.4 | 42–53 MB      | 2,580       | 770–790 MB               |
| 10 workspace switches, and 10 more         | 14.7–14.8 | 36–46 MB      | 1,430       | 760–780 MB               |
| The tasks list scrolled to its end (9,008) | 14.8      | 46–55 MB      | 1,360       | 775–790 MB               |
| Home again                                 | 14.7      | 39–42 MB      | 590         | 775–780 MB               |
| The long note open                         | 14.8      | 69–71 MB      | 19,400      | 880–890 MB               |
| Home, after it four times                  | 14.9      | 41–43 MB      | 590         | 800 MB                   |

- **Nothing leaks.** Each repeat's second half adds nothing to the first: main's heap ends 2 MB
  above where it started after everything, the renderer's settles around 40 MB, and the DOM
  returns to Home's 590 nodes. Listeners follow the nodes.
- **Main holds little**: 12–15 MB of heap whatever the workspace's size. Rows are read a page at a
  time and nothing is cached between calls. Its resident 250–290 MB is Electron's.
- **The renderer's 25–40 MB over startup is React Query's cache**: what the pages visited read,
  kept for `gcTime` (5 minutes) after a page is left. A list scrolled to its end holds its 56
  pages (7 MB as JSON, about 12 MB of heap) for those 5 minutes.
- **The long note is the one heavy page**: 30 MB of heap, 19,000 nodes and 142,000 event listeners
  while open, all given back on leaving. The listeners are React's: each node view is a portal,
  and React attaches its ~140 event listeners to every portal's container; the note has about
  1,000 node views (650 mentions, 354 to-dos). See [Open](#open).
- The first figure, 700 MB resident at startup for all processes (main 255, renderer 185, GPU 170,
  a utility process the rest), is mostly Chromium under xvfb with software rendering; it is the
  number most worth taking again on a Mac and on Windows.

## Idle

With the app left open for 60 s on Home, Tasks, the calendar's week and Focus (IPC calls counted in
main, CPU from `process.cpuUsage` and the page's `Performance.getMetrics`): **no IPC call at all**,
main used 27–123 ms of CPU and the renderer 80–180 ms, with at most one layout. Home's minute clock
accounts for its few style recalculations. Nothing polls. Not measured: a connected integration,
whose sync runs every 5 minutes and on window focus; no provider was connected here.

## Startup

1.26–1.46 s from launch to Home drawn. About 370 ms is Electron starting main and making the
window; the page's first paint comes 140 ms after that and its first content at 210 ms (the 3 MB
bundle is read and run in about 90 ms, so splitting it would save nothing a person sees); the rest
is the workspace opening (205–260 ms, 180–240 of it the backup copy `Workspace.open` makes) behind
the splash's minimum of 600 ms (`SPLASH_MINIMUM_MS`). The copy grows with the database, and would
outlast the splash past about 100 MB. A switch is the same open behind the same splash.

## Open

What was measured and left, with what a fix would take. The first two were built in November
(pull requests #194 and #195, closed unmerged), which hold code and numbers.

### Notes with hundreds of to-dos open slowly

Opening the seed's 200 KB note takes 2.6–3.3 s, almost all one renderer long task, and leaving it
0.5 s. With the drag-region rule gone the causes are November's again:

- **Tiptap's `captureDOMSelection`.** Every React node view with a `NodeViewContent` reads the
  page's selection as it mounts. With nothing selected, as while a note opens, Chromium lays the
  page out to answer, so each of the 354 to-dos lays out a page growing with each one before it.
  The same code is in `@tiptap/react` 3.32.
- **Parsing the markdown** (about 0.6 s, the block tokenizers' `start` patterns run at every
  position) and mounting the code blocks' and the mentions' React node views, each a portal with
  its own set of React's event listeners (142,000 in all, see Memory).
- **Typing** costs 21–28 ms a key (p50) in this note, most of it `editor.getMarkdown()`
  serializing the whole note on every keystroke. In a note of 1–32 KB a key costs a frame
  (16–17 ms, p95 19 ms) and Enter the same, with no long task.

A note with a few dozen to-dos is not affected. **Fix (#194):** to-dos as a plain node view with
only the `Checkbox` in React, and `content-visibility: auto` on top-level blocks; it brought the
open from 4.1 to 2.3 s in November. Mentions as plain node views would cut the listeners and the
teardown. It restructures the editor's node views, so it is left for a decision.

### Each mention is its own IPC call

Each mention in a note reads its entity with its own `get`, and all of them refetch after every
save. About 1 ms each: tens of milliseconds for a note with a few dozen mentions. Only the seed's
note makes it show (651 calls and 0.6 s of main on opening, 388 and 0.5 s after a save).
**Option (#195):** a `notes.mentions({ ids })` route. Worth it for the design, not for speed.

### A list scrolled deep reads every page again

An infinite list keeps every page it loaded and a change refetches them all, one call a page.
With the tasks list scrolled to its end (56 pages): 57 calls, 300–440 ms of main and 7 MB, after
any task change, a sync page, or on coming back to the list within 5 minutes. With one or two pages
loaded it is one or two calls. Cutting a list no longer shown back to its first pages would fix the
coming back, but a list is put back where it was scrolled to on Back
([routing.md](renderer/routing.md), "Scrolling"), which needs those pages: a choice between the
two for the owner.

### The calendar reads three ranges on every change

The calendar keeps the ranges either side of the one shown loaded and observed
(`usePrefetchRanges`), so ‹ and › draw at once and a change refetches all three. On the seed a
month is 750 KB of tasks and 450 KB of events, so a task change with the month open reads 3 MB
(13 calls, 93–136 ms of main, a little over the budget below). A person's month is a tenth of
that. Reading the neighbours without observing them would refetch only the shown range, at the
price of ‹ showing a neighbour as it was for a moment after a change.

### A task page loads its pickers' rows

`usePickerCandidates` reads what Link to and Make subtask of list while nothing is typed
(`events.listMeetings`, 50 notes, 100 tasks) as a task opens, so a picker opens with its rows:
40–80 ms of main on the seed (439 KB of meetings, 1,000 of them in five weeks), after the page has
drawn. A person's five weeks hold a tenth of that. Reading them when a picker's trigger is first
pointed at or focused would spare every open that never uses one.

### Restoring many tasks walks each one

`ArchiveService.restoreMany` reads and restores each chosen task's subtree in its own statements:
280–295 ms for 200 tasks, against 52 ms to trash them. One pass over the selection would do; it is
a rare, one-off pause.

## Measured and fine

- **Refetches after a change** stay small. After one task change: Home 12 calls and 26 ms of main,
  Focus 9 and 47 ms, the tasks list 5 and 29 ms, the group view 17 and 58 ms, the board 10 and
  31 ms, a task page 11 and 21 ms, Notes 8 and 16 ms, Projects 4 and 13 ms, a project page 9 and
  19 ms, the calendar's week 11 and 43 ms. `ENTITIES_READ_BY_ROUTE` needs no tighter lines.
- **The sidebar's Focus figure** (`tasks.count` with the `focus` filter) is read again on every
  task change, on every page: 3.4 ms in core.
- **IPC logging**: 20 µs a call in a packaged app (see How to measure).
- **Typing** in notes of ordinary size, and ⌘K as you type (one search per pause, 22–33 ms of
  main).
- **Main's synchronous file reads** are the workspace registry and manifests (a few hundred bytes
  each), read on `workspaces.list` and `workspaces.get`, not on a page's reads. Note files are read
  and written with promises.
- **Sync writes a page in one transaction** (`SyncWriter.applyTaskPage`, `applyEventPage`), with
  one multi-row insert per table; read in the code, not run, as no provider was connected.
- **The group view** opens with one `tasks.tree` per group on screen (24 calls, 67–100 ms of main).
- **What every IPC call does before its handler** (the context, a desktop object,
  `BrowserWindow.fromWebContents`, the log line): the cheapest route, `workspaces.current`, takes
  0.34 ms in main in a development build, most of it the devtools log line a packaged app doesn't
  write, and 0.86 ms there and back.
- **`PRAGMA foreign_key_check` on every open**: 6.5 ms of the 205–260 ms (a `quick_check` of the
  same database takes 600 ms, and is not run).
- **`TaskList` counting its selection** with a filter over every entry on each render: 0.17 ms
  for 9,008 rows.
- **A task page** makes 13 calls as it opens; `mentions.list` and `tasks.get` are each read twice
  (under 2 ms together). `useTaskPills` running several times adds no calls: the reads share a
  cache entry. `MentionService.count`, which runs the whole `list`, has no caller.
- **Not measured**: sync's `removeEvents` and `adoptSeries`, said to scan a source's links through
  `json_extract` a page; the seed has no synced rows. Worth a look with a connected calendar.
- **P2** (project health) is a feature, not a cost; nothing here calls for it.

## What to check on real hardware

These numbers are from a 4-core cloud container with software rendering. Before trusting them:

- **The drag regions, on macOS and Windows.** The rule that turns them off was rewritten
  ([above](#the-drag-region-rule)) and checked here by computed style only: with a menu open, press
  on the title bar (it should close the menu, not move the window), and with none open, drag the
  window by each title bar (the workspace's, Settings', onboarding's and Create workspace's).
- **Resident memory** at startup and after use, per process (Activity Monitor, Task Manager), and
  the GPU process's above all.
- **Startup**, cold, from a real disk: the 370 ms of process start is the part most unlike here.
- **Scrolling a long list and the calendar's week** at the display's refresh rate: frames were not
  measured, only long tasks.
- **A row's menus by touch and pen** on a Windows touch screen: a press with no hover first.

## The editor's markdown

The markdown layer (`src/renderer/editor/markdown`, [editor.md](editor.md)) reads a note when it
opens and writes it on every save, in the renderer. `npm run markdown:perf` times it on notes of
150, 750 and 3,000 lines made of the real-world fixtures one after another (Electron's Node,
jsdom; the median of 9 to 25 runs):

| Note                             | Read (open) | Save, a paragraph edited | Save, a block added | Whole document written |
| -------------------------------- | ----------- | ------------------------ | ------------------- | ---------------------- |
| 150 lines, 51 blocks, 2 KB       | 4 ms        | 0.4 ms                   | 0.3 ms              | 2 ms                   |
| 760 lines, 268 blocks, 13 KB     | 9 ms        | 0.7 ms                   | 0.4 ms              | 3 ms                   |
| 3,010 lines, 1,061 blocks, 52 KB | 29 ms       | 4 ms                     | 4 ms                | 13 ms                  |

Before the work that brought it here, the 3,010-line note read in 132 ms and saved in 105 ms.

- **Reading** was quadratic: the to-do list's tokenizer split the whole rest of the text into
  lines at every block, and the table's did at every paragraph, though `marked` alone read the
  note in 17 ms. Each now looks at the lines it needs.
- **Saving** read the whole text back on every save, to check what it kept. It now reads back
  only around the blocks it wrote anew ([editor.md](editor.md), "What a save changes"), and tells
  an unchanged block by identity: the first save lines the document up with the source, comparing
  every block once, and from then on a block an edit didn't touch is the very node the source
  holds.

What is left grows with the note: finding the changed blocks (a pass over the top-level blocks)
and putting the text together. A save that falls back to the whole document costs a read and a
whole write.

## Budgets

For the large seed, measured as above (Linux, xvfb). A change that breaks one should say why in its
PR, with the before and after. **Over** marks a budget `main` misses today, with the section that
explains it.

| What                                                                     | Budget                   | Now                                                                                        |
| ------------------------------------------------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------ |
| Startup, launch to Home                                                  | 2 s                      | 1.3–1.5 s                                                                                  |
| Workspace switch                                                         | 800 ms                   | 0.67–0.73 s                                                                                |
| A page's first paint: Home, Tasks, board, a task, Notes, Projects, Trash | 150 ms                   | 65–156 ms (a task page, at times)                                                          |
| The group view, the calendar's month and week                            | 300 ms                   | 144–295 ms                                                                                 |
| Any renderer long task, outside the 200 KB note                          | 150 ms                   | ≤ 120 ms; the week reaches 140–160 ms on the seed                                          |
| A list or `get` call in core, p95                                        | 15 ms                    | ≤ 10 ms; **over** for a month's tasks (20 ms) and the 1,000-subtask tree (23 ms)           |
| `search.search`, p95                                                     | 25 ms                    | 18 ms                                                                                      |
| A list scrolls to its last row                                           | always                   | yes                                                                                        |
| A single-task write                                                      | 5 ms                     | about 1 ms                                                                                 |
| A bulk write of 200 tasks                                                | 100 ms                   | **Over:** 126–169 ms (was 1.1–1.4 s; see Search entries)                                   |
| What a change or a sync page refetches                                   | 15 calls, 100 ms in main | ≤ 17 calls, 58 ms; **over** with the month open (93–136 ms) or a list scrolled deep (Open) |
| Memory: main's heap, any workspace size                                  | 30 MB                    | 15 MB                                                                                      |
| Memory: the renderer's heap after long use, outside the 200 KB note      | 100 MB                   | 35–55 MB                                                                                   |
| Memory: growth between two repeats of the same actions                   | none                     | none                                                                                       |
| Idle: IPC calls with no integration connected                            | none                     | none                                                                                       |
| The markdown layer on a 3,000-line note: read / save an edit             | 100 / 20 ms              | 29–33 / 4–6 ms (`markdown:perf`)                                                           |
| The 200 KB note: open                                                    | 2.5 s                    | **Over:** 2.6–3.3 s (Open)                                                                 |
| The 200 KB note: typing, per key p50 / p95                               | 30 / 60 ms               | 21–28 / 30–37 ms                                                                           |
