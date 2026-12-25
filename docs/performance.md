# Performance and memory

How DevBrain behaves at the sizes a person's workspace reaches: the workspaces it is measured on,
how to measure, the numbers, what was changed and what was measured and left, and budgets to check
against. Measured in December 2026 (the V1 pass) on Linux (Electron 45 under xvfb, a production
build); the stress case at the end was first measured in November.

**In short.** At a realistic size and at the heaviest a person plausibly reaches, every page paints
in 30–180 ms, a read costs 0.2–9 ms in main, an edit 1–3 ms, the app does nothing while idle, and
nothing it holds in memory grows with use. The pass found one real regression, a CSS rule that made
an ordinary long note take seconds to open, and fixed it with two smaller things
([What changed](#what-changed)). Two more fixes were built, measured at these sizes, found not to
earn their cost, and taken out again ([Measured and left](#measured-and-left)).

**A change is judged at the realistic and the heavy workspace, not at the stress case.** DevBrain
is one developer's tool. The large seed is there to find what grows without bound and to show a
regression early; a cost that only shows there is written down, not fixed.

Numbers here come from one cloud container. Page times move by 10–15 ms between runs and a core
call by about 1 ms; compare a change against `main` on the same machine, in the same sitting, and
see [What to check on real hardware](#what-to-check-on-real-hardware).

## The workspaces

`setup_dev_workspace.mts --size=…` makes each through the services the app uses, so every rule,
index and search entry is as the app would make them. Each is deterministic (`--seed`, 42 by
default), with dates relative to the day it runs.

|                        | `realistic`                         | `heavy`                                       | `large` (the stress case)                |
| ---------------------- | ----------------------------------- | --------------------------------------------- | ---------------------------------------- |
| Who                    | one developer after about a year    | three or four years, or a busy synced tracker | nobody: about 10,000 tasks               |
| Tasks                  | 984 (611 top-level; 533 closed)     | 3,638 (2,276 top-level; 2,063 closed)         | 9,903 (6,205 top-level)                  |
| Projects               | 14                                  | 45                                            | 200                                      |
| Notes                  | 300; 80% under 1 KB, a few to 15 KB | 1,201; 4% of 20–60 KB                         | 3,067, and one of 200 KB with 354 to-dos |
| Events                 | 456 over a year                     | 2,212 over two years                          | 5,000 over a year (28 a day)             |
| Repeating meetings     | 6, begun 10 months ago              | 12, begun two years ago                       | 30, begun six months ago                 |
| Tasks due in six weeks | 119                                 | 162                                           | about 900                                |
| Search entries         | 1,754                               | 7,096                                         | about 17,000                             |
| Database               | 3.5 MB                              | 21 MB                                         | 40 MB                                    |
| Seeding takes          | 4 s                                 | 15–20 s                                       | a minute                                 |

The realistic one errs heavy where it errs: nearly half its tasks are open, where most of a real
year's would be done.

```sh
npm run seed:dev -- --size=realistic --path=.perf-realistic --reset
npm run seed:dev -- --size=heavy --path=.perf-heavy --reset
npm run seed:large -- --path=.perf --reset
```

## How to measure

Three scripts, each taking `--path=<a seeded folder>`: one for main's code alone, one for the app as
a person uses it, one for memory.

**Core and SQL: `npm run perf:core -- --path=… [--plans] [--runs=30] [--bulk=5,20,50] [--json=out.json]`.**
Opens the workspace in Node (on Electron's, like the seed) and times each read a page makes, with
the inputs the pages send, then the writes: a bulk status change of each `--bulk` size (200 by
default, the stress case's; 5 to 50 is what a person selects), a single status change, a rename,
and trashing and restoring 200 tasks and a project (each undone). It records every statement each
read runs and prints its `EXPLAIN QUERY PLAN` with `--plans`, flagging a scan of a whole table and
a temporary sort. It also times `workspaces.open` and the copy of the database that opening makes.

**The app: `npm run build`, then `xvfb-run -a npm run perf:app -- --path=… [--bulk=20] [--json=out.json] [--shots=dir]`**
(no xvfb on a desktop). Launches the built app through Playwright's Electron driver and walks
through startup, a switch, every page, scrolling, ⌘K, a bulk edit and a sync page, and in the large
workspace its 1,000-subtask parent and its long note. Each step is timed in the page, from the
navigation to the frame its content first shows, with the renderer's long tasks (over 50 ms)
counted. Main's IPC handler is wrapped for the run, so each step also reports its calls, their time
in main and their size. A step whose content never shows is reported as failed (with a screenshot
under `--shots`) and the run goes on: the Trash step fails in a workspace with an empty trash, and
any other is a selector the pages have changed under.

**Memory: `xvfb-run -a npm run perf:memory -- --path=… [--json=out.json] [--repeats=10]`.**
Launches the built app with `gc()` exposed and samples, after a collection in main and in the page:
each process's resident memory, the JavaScript heap of main and of the renderer, and the page's DOM
nodes and listeners. It samples at startup, after a tour of every page, after ten more tours and
ten more again, after 30 sheets opened and closed (twice), 20 ⌘K searches (twice), 10 workspace
switches there and back (twice), and the tasks list scrolled to its end and left. Growth that a
repeat adds and the next repeat adds again is a leak; a step up that then stays flat is a cache
filling.

Things to know when measuring:

- **Judge one change at a time.** A page's time moves by 10–15 ms from run to run, more than most
  changes are worth, so "before" and "after" builds a day apart say little. Build the branch, then
  the branch with the one change taken out (`git show <commit> -- src | git apply -R`), and open
  each page five times in each, taking the median, in one sitting. For core, run `perf:core` on
  both, three times each, in turn.
- **Seed with the older code** when comparing two versions: a workspace made by the newer one may
  hold migrations the older refuses to open.
- **Build before the app scripts, all of it** (`npm run build`): they run `dist`, and a stale
  `dist/main` measures the old main.
- **Run the app scripts on a copy.** They write to the workspace. A DevBrain folder's registry
  records absolute paths: keep a copy of the seeded folder and copy it back to the same place
  before each run, or seed again.
- **A harness can leak for the app.** Playwright's `waitForSelector` returns a handle that keeps
  its element, and all it is attached to, alive: 40 searches looked like 12,000 leaked DOM nodes
  until the script stopped holding the palette's input. To find what holds something, take a heap
  snapshot over CDP and walk back from the node to a root; a retainer named "DevTools console" is
  the harness.
- **A development build logs every IPC call to the window's devtools**, which a packaged app does
  not. It adds about 0.5 ms to each call's round trip here; in a packaged app a call's log line
  costs about 20 µs.
- **For where the time goes**, build the renderer unminified
  (`npx vite build --config vite/renderer.config.ts --minify false`) and record a CPU profile over
  CDP around the step.

## The numbers

The app, as the branch stands. Time to the first frame showing the page's content; in brackets the
renderer's long tasks. Where two figures are given they are `perf:app`'s single run and the median
of five opens.

| Step                                             | Realistic                    | Heavy                    |
| ------------------------------------------------ | ---------------------------- | ------------------------ |
| Startup, launch to Home                          | 1.20–1.21 s                  | 1.23–1.41 s              |
| Switch to another workspace, and back            | 647 / 745 ms                 | 643 / 738 ms             |
| Home                                             | 55–66 ms (none)              | 76–83 ms (none)          |
| Tasks list, first paint                          | 90–99 ms (75–86 ms)          | 84–96 ms (70–83 ms)      |
| Tasks list, scrolled to the end                  | 6 pages, 37 ms of main       | 23 pages, 129 ms of main |
| Tasks grouped by project                         | 115 ms, 26 calls             | 148 ms, 26 calls         |
| Board                                            | 124–175 ms (80–207 ms)       | 77–175 ms (53–163 ms)    |
| A task page                                      | 80–97 ms, 40 ms of main      | 96–102 ms, 63 ms of main |
| Notes                                            | 58–68 ms                     | 61–73 ms                 |
| A note of 2.5 KB                                 | 63 ms (none)                 | 66 ms (none)             |
| The longest of the last 100 notes                | 154 ms (15 KB)               | 352 ms (40 KB)           |
| A key, and Enter, in a 2.5 KB note               | 0.5 and 0.7 ms of blocking   | 0.4 and 0.9 ms           |
| Projects                                         | 28–47 ms                     | 38–52 ms                 |
| Calendar month                                   | 133 ms, 361 KB               | 149 ms, 555 KB           |
| Calendar week                                    | 82–84 ms                     | 113–118 ms               |
| ⌘K, "design system", last key to last answer     | 247 ms (120 ms the debounce) | 258 ms                   |
| Status of 20 tasks                               | write 27 ms                  | write 63 ms              |
| A change with the tasks list scrolled to its end | 13 calls, 43 ms of main      | 29 calls, 123 ms of main |
| A change with the month open                     | 13 calls, 24 ms of main      | 13 calls, 46 ms of main  |
| A change with Home open                          | 16 calls, 15 ms of main      | 16 calls, 17 ms of main  |

Core (`perf:core`), p50, as the branch stands:

| Call                                              | Realistic      | Heavy            |
| ------------------------------------------------- | -------------- | ---------------- |
| `workspaces.open`                                 | 21–28 ms       | 81–108 ms        |
| of which the copy of the database                 | 14–20 ms       | 78–97 ms         |
| `tasks.list`, a page of 100                       | 1.4–2.5 ms     | 1.5–2.5 ms       |
| `tasks.tree`, 100 roots (list, a group, Focus)    | 1.8–3.5 ms     | 2.6–5.1 ms       |
| `tasks.list`, a task's Make subtask of            | 2.6 ms         | 2.0 ms           |
| `tasks.listDueBetween`, a week / a month grid     | 0.9 / 2.3 ms   | 1.3 / 3.1 ms     |
| `tasks.count`, due today / Focus                  | 0.2 / 0.5 ms   | 0.8 / 1.3 ms     |
| `tasks.get`, `tasks.subtasks`                     | 0.4 ms         | 0.2–0.5 ms       |
| `projects.list` with stats                        | 0.7 ms         | 2.1 ms           |
| `notes.list`, 100                                 | 0.8 ms         | 1.0 ms           |
| `events.listForCalendar`, a week / a month grid   | 1.0 / 1.4 ms   | 1.8 / 2.7 ms     |
| `events.listMeetings` (the pickers' list)         | 3.2 ms, 55 KB  | 8.3 ms, 97 KB    |
| `search.search`, three queries                    | 1.2–3.6 ms     | 6.4–8.8 ms       |
| `tasks.updateStatus`, one                         | 1.2 ms         | 2.5 ms           |
| `tasks.update`, a title                           | 1.1 ms         | 2.9 ms           |
| `tasks.updateMany`, 5 / 20 / 50 tasks             | 5 / 16 / 40 ms | 13 / 49 / 117 ms |
| `archive.archiveTasks` / `restoreMany`, 200 tasks | 19 / 103 ms    | 35 / 118 ms      |

## What changed

Three changes are on the branch. Each was measured with it and with it alone taken out.

### The drag-region rule

`base.css` turned off the window's drag regions while a menu, select, popover or dialog is open
with `:root:has([data-light-dismiss][data-open]) * { -webkit-app-region: no-drag }`. A `:has()` on
the root with `*` after it makes Chromium recalculate the style of **every element whenever one is
added anywhere**: it can't tell whether the new element changes what the root "has", so everything
the rule could style is redone. Tiptap forces a style and layout pass for each React node view as a
note opens, so a note's opening time grew much faster than its size.

With the old rule put back in the new build, against without it:

|                                        | With the old rule | Without    |
| -------------------------------------- | ----------------- | ---------- |
| The longest note, realistic (15 KB)    | 411 ms            | 206–212 ms |
| The longest note, heavy (40 KB)        | 2,889 ms          | 365–521 ms |
| A 2.5 KB note                          | 87–105 ms         | 75–94 ms   |
| Enter in a 2.5 KB note, blocking       | 6–7 ms            | 1 ms       |
| Style after one element is added there | 2–3 ms            | 0.1 ms     |
| The tasks list                         | 102–111 ms        | 87–93 ms   |
| The stress case's 200 KB note          | 39.6 s            | 2.6–3.3 s  |

A regression, not a matter of scale: a 40 KB note, which a long-running design note reaches, took
most of three seconds to open. The rule now names what it turns off:
`:root:has(…) [data-drag-region]`, and the three title bars (`AppShell`, `WindowBar`,
`WorkspaceShell`) mark themselves `data-drag-region`. `app-region` is inherited, so turning a
region off turns off everything in it, as before; with a layer open no element computes `drag`, and
with it closed they all do again (checked in the app, on Linux).
`tests/styles/cascade-layers.test.ts` fails a stylesheet that follows a `:has()` on the root with
`*`, and one that sets `drag` in a component that doesn't mark itself.

### The sidebar's meetings

The sidebar's Calendar item and its meeting card each expanded every repeating event of today
(`meetingsOf`: a walk of each rule from its first meeting) **on every render**, and they render on
every navigation. `useMeetingsAhead` now works them out when the events or the minute change.

The cost grows with how many repeating meetings there are and how long ago they began, which a
calendar only adds to. With six, ten months old (realistic), taking the change out is within the
noise (under 10 ms a navigation). With twelve, two years old (heavy), it adds 30–45 ms and a
70–110 ms long task to every navigation: the tasks list 62–93 → 125 ms, Projects 42–52 → 88 ms, a
task page 90–101 → 133 ms. It is one `useMemo`.

### Top-level tasks and the parent index

A read of top-level tasks only (`excludeSubtasks`) filters on `parent_task_id IS NULL`. Most tasks
are top-level, but DevBrain never runs `ANALYZE`, and with no statistics SQLite takes that for a
selective equality: it reads every top-level task through `idx_tasks_parent_task_id` and sorts
them, where the sort's own index gives the first page in order. `taskFilterClauses` now writes the
term as `+parent_task_id IS NULL`, which SQLite will not pick an index by.

Nobody would notice it at a person's sizes: the task page's Make subtask of read costs 5.2 → 5.0 ms
realistic and 4.0 → 2.1 ms heavy (14.7 → 2.8 ms at the stress case's 6,200 top-level tasks). It is
kept because it is one line, changes no other read's plan (`perf:core --plans`), and takes out a
plan that gets worse as tasks accumulate. `tests/db/pagination-indexes.test.ts` holds the plan for
each sort. Gathering statistics instead (`PRAGMA optimize`) was left: it changes every plan at
once, in each user's database differently.

## Memory

`perf:memory`, after a collection. Realistic and heavy differ by a megabyte or two throughout, so
one row serves both:

| After                                    | Main heap | Renderer heap | DOM nodes   | All processes (resident) |
| ---------------------------------------- | --------- | ------------- | ----------- | ------------------------ |
| Startup, idle on Home                    | 12.5 MB   | 14.5 MB       | 410         | 600–640 MB               |
| A tour of every page                     | 13.5 MB   | 23–24 MB      | 430         | 670–710 MB               |
| 10 more tours, and 10 more               | 14.2–14.4 | 29–32 MB      | 1,040       | 680–750 MB               |
| 30 sheets opened and closed, and 30 more | 14.2      | 46–48 MB      | 1,850–1,900 | 640–680 MB               |
| 20 ⌘K searches, and 20 more              | 14.2–14.3 | 48–50 MB      | 2,100       | 670–720 MB               |
| 10 workspace switches, and 10 more       | 14.7      | 41–44 MB      | 1,500       | 670–710 MB               |
| The tasks list scrolled to its end       | 14.7      | 42–48 MB      | 1,400       | 670–715 MB               |
| Home again                               | 14.7      | 32–36 MB      | 690         | 665–710 MB               |

- **Nothing leaks.** Each repeat's second half adds nothing to the first: main's heap ends 2 MB
  above where it started after everything, the renderer's settles under 50 MB, and the DOM returns
  to Home's few hundred nodes. The stress case behaves the same (main 12.6 → 14.9 MB, the renderer
  40–55 MB).
- **Main holds little**: 12–15 MB of heap whatever the workspace's size. Rows are read a page at a
  time and nothing is cached between calls. Its resident 200–270 MB is Electron's.
- **The renderer's 20–35 MB over startup is React Query's cache**: what the pages visited read,
  kept for `gcTime` (5 minutes) after a page is left.
- The first figure, 600–700 MB resident at startup for all processes (main 205–255, renderer 170,
  GPU 170), is mostly Chromium under xvfb with software rendering; it is the number most worth
  taking again on a Mac and on Windows.

## Idle

With the app left open for 60 s on Home, Tasks, the calendar's week and Focus (IPC calls counted in
main, CPU from `process.cpuUsage` and the page's `Performance.getMetrics`; taken on the stress
case): **no IPC call at all**, main used 27–123 ms of CPU and the renderer 80–180 ms, with at most
one layout. Home's minute clock accounts for its few style recalculations. Nothing polls. Not
measured: a connected integration, whose sync runs every 5 minutes and on window focus; no provider
was connected here.

## Startup

1.2–1.4 s from launch to Home drawn, at any size. About 370 ms is Electron starting main and making
the window; the page's first paint comes 140 ms after that and its first content at 210 ms (the
3 MB bundle is read and run in about 90 ms, so splitting it would save nothing a person sees); the
rest is the workspace opening (21–28 ms realistic, 81–108 ms heavy, nearly all of it the backup
copy `Workspace.open` makes) behind the splash's minimum of 600 ms (`SPLASH_MINIMUM_MS`). A switch
is the same open behind the same splash. So about 350 ms of a start, and most of a switch, is the
splash holding itself up, by design.

## Measured and left

Each was measured at the realistic and the heavy size and does not earn a change there. Kept short
on purpose; the numbers are here so the question need not be asked again until one of them changes.

**Built, then taken out:**

- **A map of search entries by rowid** (a `search_index_entries` table, with two migrations).
  `search_index` is FTS5, which can't index `entity_id`, so replacing an entry by id reads the
  whole index, once per task edited. With the map: one status change 1.1 → 0.9 ms realistic and
  2.6 → 1.0 ms heavy; a bulk change of 50 tasks 57 → 32 ms and 139 → 35 ms. Only that last one, a
  one-off pause at the heavy size, is near being felt, and it cost a table, two migrations and two
  tables to keep in step for good. The 1.1–1.4 s it removed needs the stress case's 17,000 entries
  and 200 tasks at once. If the heavy bulk edit ever matters, index a bulk update once rather than
  once a task: no schema, and by estimate (not built) the same gain.
- **A task row's menus mounted on first use.** A closed `StatusMenu` and `PriorityMenu` are nearly
  half of what a `TaskRow` costs to draw: a fresh screenful of 40 rows takes 91–127 ms with them
  and 51–74 ms mounted on demand, at any size, and the tasks list's first paint 127 against
  87–90 ms. Real, but about 35 ms on opening a list, which nobody would report, for a swap of each
  button for its menu's trigger on pointer-enter, a separate path for touch, and a rule every
  later control on the row would have to follow.

**Never built** (each shows only in the stress case):

- **Notes with hundreds of to-dos.** The stress case's 200 KB note (354 to-dos, 650 mentions) opens
  in 2.6–3.3 s and holds 142,000 event listeners while open, as each React node view is a portal
  with React's listeners of its own. A person's longest note opens in 0.15–0.5 s. Plain node views
  for to-dos and mentions would fix it (pull request #194, closed).
- **One IPC call per mention**, about 1 ms each, again after a save (pull request #195, closed). A
  real note holds a handful.
- **A list scrolled deep reads every page again** after a change: one call a page. The realistic
  list is 6 pages at its end (43 ms of main), the heavy one 23 (123 ms); the stress case's 56 take
  300–440 ms.
- **The calendar reads three ranges on every change** (`usePrefetchRanges`): 24 ms of main
  realistic, 46 ms heavy; 93–136 ms and 3 MB only at the stress case's 900 tasks due a month.
- **A task page loads its pickers' rows** as it opens (`usePickerCandidates`): `events.listMeetings`
  costs 3 ms realistic and 8 ms heavy, after the page has drawn.
- **Restoring many tasks walks each one** (`ArchiveService.restoreMany`): about 0.6 ms a task at any
  size, so 103–118 ms for 200 and a dozen for 20.
- **What is left of a bulk edit** is each task's own `updated` change, about 0.8 ms a task
  realistic and 2.3 ms heavy (most of it, at the heavy size, the search entry above).

**Not looked into yet:** the board. On repeated opens it is the slowest page at both sizes
(175–290 ms, with 160–250 ms of long tasks), before the December changes and after, where its
first open in `perf:app` takes 77–124 ms. Why is not known.

## Measured and fine

- **Refetches after a change** stay small: after one task change, 4–17 calls and 13–58 ms of main
  on any page even in the stress case, and under 50 ms at a person's sizes but for a list scrolled
  to its end. `ENTITIES_READ_BY_ROUTE` needs no tighter lines.
- **A paged list reaches its last row.** The lists once set React Query's `maxPages: 10`, which
  dropped the first pages with no way to load them again, so the tasks list ended at row 1,000;
  they keep every page now (`tests/shared/infinite-lists.test.ts`).
- **Typing**: a key blocks for half a millisecond and Enter for one, in a 2.5 KB note.
- **What every IPC call does before its handler** (the context, a desktop object,
  `BrowserWindow.fromWebContents`, the log line): the cheapest route, `workspaces.current`, takes
  0.34 ms in main in a development build, most of it the devtools log line a packaged app doesn't
  write, and 0.86 ms there and back.
- **`PRAGMA foreign_key_check` on every open**: 6.5 ms even on the stress case's 40 MB.
- **`TaskList` counting its selection** with a filter over every entry on each render: 0.17 ms
  for 9,008 rows.
- **A task page** makes 13–15 calls as it opens; `mentions.list` and `tasks.get` are each read
  twice (under 2 ms together). `useTaskPills` running several times adds no calls: the reads share
  a cache entry. `MentionService.count`, which runs the whole `list`, has no caller.
- **Main's synchronous file reads** are the workspace registry and manifests (a few hundred bytes
  each), read on `workspaces.list` and `workspaces.get`, not on a page's reads.
- **Sync writes a page in one transaction** (`SyncWriter.applyTaskPage`, `applyEventPage`); read
  in the code, not run, as no provider was connected. **Not measured** for the same reason: sync's
  `removeEvents` and `adoptSeries`, said to scan a source's links through `json_extract` a page.
- **The bundle** is one 3 MB chunk, read and run in about 90 ms.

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

## The stress case

`seed:large` is about three times the heavy workspace in tasks and five in what is due and on the
calendar each day. It is where a cost that grows shows first, and its numbers are not a target. The
app's are from the run with the drag-region fix alone, core's from before the search map:

| Step                                             | Large workspace                                |
| ------------------------------------------------ | ---------------------------------------------- |
| Startup; a switch                                | 1.3–1.5 s; 0.67–0.78 s                         |
| Home; Tasks list; board; a task page             | 85–130; 150–176; 190; 178 ms                   |
| Tasks list scrolled to the end                   | 56 pages, 490 ms of main, 12.7 s of long tasks |
| Calendar month; week                             | 250–295 ms and 3 MB; 260–280 ms                |
| The 200 KB note: open; a key; leaving it         | 2.6–3.3 s; 21–28 ms; a 0.5 s long task         |
| ⌘K, last key to last answer                      | 267–277 ms                                     |
| Status of 200 tasks                              | 1.1–1.4 s in main                              |
| A change with the list scrolled deep / the month | 63 calls, 406 ms / 13 calls, 136 ms            |
| `tasks.tree`, 100 roots; a month's tasks         | 2.5–8.4 ms; 14 ms and 750 KB                   |
| `search.search`; `events.listMeetings`           | 7–14 ms; 13–16 ms and 440 KB                   |
| `tasks.updateStatus`, one                        | 6.5 ms                                         |
| `workspaces.open`                                | 205–260 ms                                     |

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

The one read that didn't was of top-level tasks, by any sort
([above](#top-level-tasks-and-the-parent-index)). The search index has no index by entity id
([Measured and left](#measured-and-left)).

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

At the heavy workspace, measured as above (Linux, xvfb). A change that breaks one should say why in
its PR, with the before and after at the realistic and the heavy size.

| What                                                         | Budget                   | Now                                                  |
| ------------------------------------------------------------ | ------------------------ | ---------------------------------------------------- |
| Startup, launch to Home                                      | 2 s                      | 1.2–1.4 s                                            |
| Workspace switch                                             | 800 ms                   | 0.64–0.75 s                                          |
| A page's first paint: Home, Tasks, a task, Notes, Projects   | 150 ms                   | 38–102 ms                                            |
| The board                                                    | 150 ms                   | **Over** on repeated opens: 175–290 ms               |
| The group view, the calendar's month and week                | 300 ms                   | 113–149 ms                                           |
| A note of ordinary length (2.5 KB); the longest (40 KB)      | 100 ms; 500 ms           | 66 ms; 352–521 ms                                    |
| A renderer long task on a page's first paint                 | 150 ms                   | ≤ 88 ms, but the board and the longest note (232 ms) |
| A list or `get` call in core, p95                            | 15 ms                    | ≤ 8 ms                                               |
| `search.search`, p95                                         | 25 ms                    | 10 ms                                                |
| A single-task write                                          | 5 ms                     | 2.5–2.9 ms                                           |
| A bulk write of 20 tasks; of 50                              | 100 ms; 200 ms           | 49 ms; 117 ms                                        |
| What a change refetches, on a page as first opened           | 15 calls, 100 ms in main | ≤ 16 calls, 46 ms                                    |
| Memory: main's heap, any workspace size                      | 30 MB                    | 15 MB                                                |
| Memory: the renderer's heap after long use                   | 100 MB                   | 32–50 MB                                             |
| Memory: growth between two repeats of the same actions       | none                     | none                                                 |
| Idle: IPC calls with no integration connected                | none                     | none                                                 |
| The markdown layer on a 3,000-line note: read / save an edit | 100 / 20 ms              | 29–33 / 4–6 ms (`markdown:perf`)                     |
