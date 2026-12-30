# The items and links spine: a measurement

[redesign.md](redesign.md) proposes two tables, `items` and `links`
([The items and links spine](redesign.md#the-items-and-links-spine)), and waits on a measurement
before either is built. This is that measurement, made in December 2026.

**The schema, the SQL and the scripts on this branch are an experiment and are not for merging.** Only
this note and [the plan](spine-plan.md) are.

## Summary

**Recommendation: build a narrower version, not the one drawn.** Keep every column a list sorts,
filters or shows on its type's own table. Put only the two stamps on `items`
(`id, type, favorited_at, viewed_at`), and build `links` with a stored value for "no occurrence".
Speed is not a reason to build it: nothing a person would notice gets faster. The reason is a
simpler schema, and part of what the note hopes for there is already true or doesn't follow
([What it buys](#what-it-buys)). If what is left looks too small for a rebuild of the four main
tables, leaving the schema as it is costs nothing.

- **The spine as drawn stays inside the budgets, and is slower at nearly every list.** At the heavy
  workspace, which the budgets are set at, its median read costs 17% more than today's. The worst are
  the count of tasks due today (0.7 → 1.5 ms) and the projects list (2.0 → 3.4 ms; 6.3 → 13.5 ms at
  the large seed).
- **The narrower one is within half a millisecond of today** on every read at the heavy workspace,
  5% at the median, and stores nothing twice.
- **Every row of `events` should have an item, overrides included.** Cancelled occurrences have no
  row in `events`, so the question doesn't arise for them. An event's item costs about 105 bytes in
  the narrower version, 265 in the one drawn.
- **`links` costs microseconds a lookup** (0.011 → 0.019 ms for a task's note), and its unique index
  works in one piece if "no occurrence" is stored as `''`.
- **Migrating the large seed takes about a third of a second.** drizzle-kit's rebuild fails as
  generated, on the two indexes over an expression.

## How it was measured

`scripts/perf_spine.mts` (its SQL is in `scripts/lib/spine.mts`) copies a seeded workspace once per
layout, moves the real rows into real tables with real indexes, and runs **core's own code** over each
copy. The rebuilt tables sit under views with today's names, which SQLite flattens into the query, and
the statements the spine would write differently are rewritten: favorites, recents and the trash as one
read of `items`, the tree's walk, the counts, and lists sorted by a column of `items`. So a figure is
a whole call, in milliseconds, as `perf:core` prints one. Each of the 34 reads must return the same
bytes under every layout, or the script stops; all did, at all three sizes.

| Layout   | On `items`                                                          | On the type's table                          |
| -------- | ------------------------------------------------------------------- | -------------------------------------------- |
| `today`  |                                                                     | everything                                   |
| `full`   | title, `archived_at`, `favorited_at`, `viewed_at`, updated, created | only what is the type's own: the note's plan |
| `narrow` | `favorited_at`, `viewed_at`, and a second `archived_at`             | the rest, with its own `archived_at`         |
| `stamps` | `favorited_at`, `viewed_at`                                         | the rest                                     |

- **Runs.** Reads: p50 / p95 over 80 runs each, 8 rounds of 10, the layouts taking turns so none is
  always first. Links: 2,000 calls or a little more. Writes: 200. One machine, one sitting,
  SQLite 3.54.1 on Electron 45's Node.
- **Read the p50, and not too closely.** The layouts took turns a round at a time, not a call at a time, and this machine has slow spells, so a difference of a few percent, as between `today`, `narrow` and `stamps`, is rough. `full`'s holds at all three sizes. The p95s are noisy: `narrow` and `stamps` run nearly the same statements, and
  their p95s differ by up to twice.
- **What was added to the seeds.** No seed has an override, so each repeating meeting got one every
  third week (444 at heavy, 360 at large), a quarter of them renamed. The heavy and realistic seeds
  have no trash, favorites or recents, so they got some, about as the large seed has.
- **The link columns stayed** on tasks and notes in every layout, so the reads show the join alone.
  `links` is measured apart.

```sh
npm run seed:dev -- --size=heavy --path=.perf-heavy --reset
npx tsx scripts/run-with-vite.mts scripts/perf_spine.mts --path=.perf-heavy [--plans] [--json=out.json]
```

## The cost of the join

At the **heavy** workspace, ms, p50 / p95. The budget is a p95 of 15 ms for a list or a `get`, and of
25 ms for search:

| Read                                                  | `today`    | `full`     | `narrow`   | `stamps`   |
| ----------------------------------------------------- | ---------- | ---------- | ---------- | ---------- |
| tasks.list: by priority, 100                          | 2.0 / 2.2  | 2.4 / 2.8  | 2.2 / 3.9  | 2.1 / 2.3  |
| tasks.list: by priority, a deep page                  | 2.2 / 2.9  | 2.5 / 2.9  | 2.3 / 2.5  | 2.3 / 2.7  |
| tasks.list: open, by due date, 100                    | 2.0 / 2.6  | 2.4 / 2.8  | 2.2 / 3.8  | 2.1 / 2.6  |
| tasks.list: open, by due date, a deep page            | 2.4 / 3.2  | 2.9 / 3.3  | 2.6 / 4.4  | 2.7 / 2.9  |
| tasks.list: last changed, 100                         | 2.0 / 3.6  | 2.3 / 2.5  | 2.1 / 4.2  | 2.1 / 2.3  |
| tasks.list: last changed, a deep page                 | 1.7 / 3.1  | 2.4 / 2.7  | 1.8 / 3.5  | 1.8 / 2.0  |
| tasks.list: open local roots, last changed (a picker) | 3.5 / 3.8  | 2.6 / 3.2  | 4.0 / 6.8  | 3.9 / 4.2  |
| tasks.list: a board column                            | 2.0 / 2.5  | 2.6 / 2.9  | 2.4 / 4.0  | 2.3 / 3.2  |
| tasks.list: a project group                           | 2.1 / 2.3  | 2.5 / 2.6  | 2.3 / 3.8  | 2.3 / 2.5  |
| tasks.tree: by priority, 100 roots                    | 4.3 / 5.5  | 5.3 / 6.4  | 4.5 / 7.5  | 4.5 / 5.3  |
| tasks.tree: by priority, a deep page                  | 4.6 / 5.3  | 5.5 / 6.5  | 4.9 / 7.8  | 4.8 / 6.3  |
| tasks.tree: open, by due date, 100 roots              | 3.1 / 3.3  | 3.7 / 5.3  | 3.3 / 3.8  | 3.3 / 3.5  |
| tasks.tree: open, by due date, a deep page            | 4.0 / 5.4  | 4.7 / 5.0  | 4.3 / 5.7  | 4.1 / 4.5  |
| tasks.tree: Focus, todo                               | 3.5 / 3.8  | 4.0 / 5.1  | 3.7 / 4.3  | 3.6 / 3.9  |
| tasks.tree: Focus, overdue                            | 3.2 / 3.5  | 3.6 / 3.9  | 3.4 / 3.7  | 3.3 / 3.5  |
| tasks.subtree: the parent with the most subtasks      | 0.7 / 0.8  | 0.8 / 1.0  | 0.7 / 1.0  | 0.7 / 1.2  |
| tasks.listDueBetween: a month grid                    | 2.9 / 3.2  | 3.4 / 3.9  | 3.2 / 3.7  | 3.1 / 4.2  |
| tasks.count: due today, open                          | 0.7 / 0.8  | 1.5 / 1.7  | 0.7 / 0.9  | 0.7 / 0.8  |
| tasks.count: Focus                                    | 1.0 / 1.2  | 1.4 / 1.6  | 1.0 / 1.1  | 0.9 / 1.2  |
| tasks.get                                             | 0.5 / 2.1  | 0.6 / 0.9  | 0.5 / 0.8  | 0.5 / 0.7  |
| projects.list: 200, open                              | 2.0 / 2.2  | 3.4 / 3.9  | 2.1 / 2.3  | 2.0 / 2.3  |
| notes.list: last edited, 100                          | 0.9 / 1.1  | 1.2 / 1.4  | 1.0 / 1.2  | 1.0 / 1.2  |
| notes.list: last edited, a deep page                  | 0.5 / 0.6  | 0.8 / 0.9  | 0.6 / 0.8  | 0.6 / 0.7  |
| events.listForCalendar: a week                        | 3.1 / 3.5  | 3.3 / 4.9  | 3.2 / 5.0  | 3.1 / 5.4  |
| events.listForCalendar: a month grid                  | 4.4 / 7.4  | 4.7 / 5.6  | 4.6 / 5.1  | 4.5 / 4.9  |
| search.search: "design system"                        | 7.5 / 7.8  | 8.2 / 11.8 | 7.7 / 8.1  | 7.6 / 8.6  |
| search.search: "d"                                    | 6.9 / 7.4  | 7.2 / 7.6  | 7.1 / 8.3  | 7.0 / 9.4  |
| search.search: "standup", ⌘K                          | 9.0 / 12.4 | 9.4 / 12.9 | 9.3 / 12.7 | 9.1 / 12.7 |
| archive.listArchived, 50                              | 0.8 / 0.9  | 0.9 / 1.4  | 0.9 / 1.6  | 0.8 / 1.0  |
| archive.listArchived, a deep page                     | 1.0 / 1.2  | 1.1 / 2.9  | 1.1 / 1.3  | 0.9 / 1.2  |
| favorites.list, 5                                     | 0.5 / 0.5  | 0.4 / 0.6  | 0.4 / 0.5  | 0.4 / 0.6  |
| favorites.list, 50                                    | 1.4 / 2.8  | 1.6 / 1.9  | 1.6 / 2.1  | 1.6 / 1.9  |
| recents.list, 5                                       | 0.5 / 0.5  | 0.4 / 0.5  | 0.4 / 0.5  | 0.4 / 0.6  |
| recents.list, 50                                      | 1.4 / 1.5  | 1.5 / 2.4  | 1.5 / 2.1  | 1.5 / 1.8  |

At the **large** seed, the stress case, whose numbers are not a target:

| Read                                                  | `today`     | `full`      | `narrow`    | `stamps`    |
| ----------------------------------------------------- | ----------- | ----------- | ----------- | ----------- |
| tasks.list: by priority, 100                          | 1.4 / 2.6   | 1.5 / 2.7   | 1.5 / 3.2   | 1.5 / 2.8   |
| tasks.list: by priority, a deep page                  | 2.1 / 3.8   | 2.4 / 2.6   | 2.2 / 3.6   | 2.2 / 3.3   |
| tasks.list: open, by due date, 100                    | 2.4 / 4.5   | 2.9 / 3.3   | 2.7 / 3.9   | 2.6 / 3.9   |
| tasks.list: open, by due date, a deep page            | 2.7 / 5.1   | 3.3 / 4.4   | 3.1 / 6.4   | 3.0 / 4.8   |
| tasks.list: last changed, 100                         | 1.6 / 3.3   | 2.0 / 2.7   | 1.8 / 2.9   | 1.8 / 3.2   |
| tasks.list: last changed, a deep page                 | 2.0 / 3.9   | 3.5 / 4.1   | 2.1 / 3.4   | 2.1 / 3.7   |
| tasks.list: open local roots, last changed (a picker) | 3.1 / 3.4   | 2.1 / 2.7   | 4.0 / 7.8   | 4.0 / 4.5   |
| tasks.list: a board column                            | 3.1 / 5.1   | 4.7 / 5.0   | 3.9 / 7.7   | 3.9 / 4.5   |
| tasks.list: a project group                           | 1.8 / 3.6   | 2.2 / 3.3   | 2.0 / 4.2   | 1.9 / 2.8   |
| tasks.tree: by priority, 100 roots                    | 6.7 / 11.2  | 9.0 / 12.1  | 7.2 / 13.2  | 7.2 / 8.1   |
| tasks.tree: by priority, a deep page                  | 4.8 / 8.0   | 6.3 / 7.4   | 5.1 / 9.8   | 5.1 / 6.7   |
| tasks.tree: open, by due date, 100 roots              | 3.7 / 6.2   | 4.5 / 4.9   | 4.1 / 7.5   | 4.1 / 4.9   |
| tasks.tree: open, by due date, a deep page            | 4.0 / 6.6   | 4.8 / 5.1   | 4.3 / 8.0   | 4.3 / 4.9   |
| tasks.tree: Focus, todo                               | 7.4 / 8.7   | 8.2 / 9.8   | 7.7 / 12.7  | 7.6 / 9.0   |
| tasks.tree: Focus, overdue                            | 7.1 / 8.0   | 7.7 / 8.6   | 7.2 / 13.0  | 7.3 / 8.1   |
| tasks.subtree: the parent with the most subtasks      | 13.2 / 15.0 | 14.9 / 16.4 | 13.8 / 22.9 | 13.8 / 15.7 |
| tasks.listDueBetween: a month grid                    | 12.8 / 19.1 | 14.7 / 16.5 | 13.5 / 23.1 | 13.5 / 15.8 |
| tasks.count: due today, open                          | 1.5 / 1.9   | 3.4 / 3.6   | 1.4 / 2.5   | 1.5 / 1.7   |
| tasks.count: Focus                                    | 2.8 / 4.1   | 4.1 / 4.3   | 2.8 / 4.5   | 2.8 / 3.1   |
| tasks.get                                             | 0.5 / 0.8   | 0.6 / 0.8   | 0.5 / 1.6   | 0.5 / 0.9   |
| projects.list: 200, open                              | 6.3 / 8.8   | 13.5 / 14.5 | 6.2 / 11.1  | 6.4 / 7.0   |
| notes.list: last edited, 100                          | 1.1 / 1.7   | 1.5 / 1.7   | 1.2 / 2.4   | 1.2 / 1.4   |
| notes.list: last edited, a deep page                  | 0.4 / 0.7   | 0.8 / 1.0   | 0.5 / 0.9   | 0.5 / 0.6   |
| events.listForCalendar: a week                        | 4.2 / 6.4   | 4.4 / 4.9   | 4.3 / 6.2   | 4.4 / 6.2   |
| events.listForCalendar: a month grid                  | 9.8 / 15.6  | 10.9 / 14.6 | 10.6 / 17.7 | 10.5 / 15.7 |
| search.search: "design system"                        | 5.9 / 6.3   | 7.2 / 8.9   | 6.0 / 6.9   | 6.0 / 6.3   |
| search.search: "d"                                    | 13.3 / 15.1 | 13.6 / 14.1 | 13.5 / 14.7 | 13.5 / 15.6 |
| search.search: "standup", ⌘K                          | 10.9 / 16.2 | 11.5 / 15.4 | 11.1 / 14.6 | 11.2 / 14.5 |
| archive.listArchived, 50                              | 0.6 / 0.8   | 0.7 / 1.3   | 0.7 / 1.0   | 0.6 / 0.9   |
| archive.listArchived, a deep page                     | 1.4 / 1.6   | 1.5 / 2.2   | 1.9 / 2.2   | 1.0 / 1.4   |
| favorites.list, 5                                     | 0.7 / 1.2   | 0.7 / 0.9   | 0.7 / 1.0   | 0.7 / 1.0   |
| favorites.list, 50                                    | 1.4 / 2.2   | 1.7 / 3.1   | 1.6 / 1.9   | 1.8 / 2.3   |
| recents.list, 5                                       | 0.6 / 0.7   | 0.6 / 1.1   | 0.5 / 0.6   | 0.6 / 1.0   |
| recents.list, 50                                      | 1.5 / 1.8   | 1.7 / 2.1   | 1.6 / 1.8   | 1.8 / 2.5   |

- **Across all 34 reads, at the median:** `full` is 17% slower at realistic and heavy and 19% at large;
  `narrow` 6–7%; `stamps` 5–9%.
- **No layout breaks a budget at heavy.** At large, a month's tasks, the 1,000 subtasks and the calendar's month reach 15 ms at p95, today's included.
- **At realistic** no read moves by more than 0.75 ms under any layout.

### Where `full` loses, and why

`archived_at` is the reason. Nearly every read filters by it, and today it is the `WHERE` of partial
indexes, so an index holds only the rows a list shows. On `items`, SQLite has to look up each candidate row's item to learn whether it is in the trash: two B-tree seeks a row, through the text key.
A page of 100 pays that about 100 times, but a count or a total pays it for every row it reads.

```
tasks.count: due today, open
  today   SEARCH tasks USING INDEX idx_tasks_due_date_id (due_date<?)
  full    SEARCH tasks USING INDEX idx_tasks_due_date_id (due_date<?)
          SEARCH items USING INDEX sqlite_autoindex_items_1 (id=?)          <- once a task

projects.list, each project's totals
  today   SEARCH tasks USING INDEX idx_tasks_project_id_all (project_id=?)
  full    SEARCH tasks USING INDEX idx_tasks_project_id (project_id=?)
          SEARCH items USING INDEX sqlite_autoindex_items_1 (id=?)          <- once a task

tasks.list, last changed
  today   SCAN tasks USING INDEX idx_tasks_updated_at_id
  full    SEARCH items USING INDEX idx_items_updated_at (type=?)
          SEARCH tasks USING INDEX sqlite_autoindex_tasks_1 (id=?)          <- once a row passed over
```

A board column (3.1 → 4.7 ms at large) sorts what it finds, so it joins every row of the column before
it keeps 100.

`full` also makes the planner easier to mislead. DevBrain never runs `ANALYZE`, so SQLite guesses
which table to start from. Written as today's SQL over a plain join, with `items.type` not named, the last changed notes took 8.8 ms at large in place of 1.1 (an earlier run of 10), reading the wrong index and sorting; naming the type
fixes that. The table has the fixed form of each statement.

**Where it wins:** the "Make subtask of" picker (3.1 → 2.1 ms at large), only because naming the
type makes SQLite walk the last-changed index, where today it reads every root task and sorts them.
That is today's query to improve, not the spine's doing. So is the deep trash page under `stamps`
(1.4 → 1.0 ms): its SQL is today's, and SQLite happened to pick a plan without a sort.

## Which columns stay on the type's table

**All of them but the two stamps:** `title`, `archived_at`, `updated_at` and `created_at`.

- **`archived_at`** must: it is the `WHERE` of 29 partial indexes on tasks, projects and notes
  (23 once those on the stamps go).
- **`updated_at` and `created_at`** are sort keys, and `title` is one for notes. An index can't mix
  columns of two tables, so on `items` they can't serve a list that also filters by its own columns.
- **`title`** must also stay on `events` for any event without an item.
- **`favorited_at` and `viewed_at`** can go. No list sorts or filters by them but favorites and
  recents, which read `items` alone. Other lists only show the star, so they look items up for the
  rows of the page.

**What it costs in duplication: nothing, or `archived_at`.** `stamps` stores no column twice.
Favorites and recents leave out trashed items by looking up `archived_at` for the rows they pass over
(50 favorites: 1.4 → 1.6 ms at heavy), and the trash stays a union of three tables. `narrow` stores
`archived_at` on both, so the trash is one query on `items`; it isn't faster for it, trashing 200
tasks costs 2.0 ms in place of 1.7, and each trash and restore must write both. It isn't worth it.

Under both, two lists that sort before they cut (the picker, a board column) gain 0.3–0.8 ms, as they
join before sorting. Reading the stamps for the page after it is chosen, as the other details of a list
are read, would avoid that.

### Writes

SQL alone, in a transaction before its commit, at the heavy workspace:

| Write                           | `today`     | `full`      | `narrow`    | `stamps`    |
| ------------------------------- | ----------- | ----------- | ----------- | ----------- |
| The status of one task          | 0.03 / 0.07 | 0.04 / 0.09 | 0.03 / 0.07 | 0.03 / 0.07 |
| The status of 50 tasks          | 0.53 / 0.59 | 0.71 / 0.80 | 0.55 / 0.60 | 0.51 / 0.59 |
| A new task                      | 0.05 / 0.08 | 0.04 / 0.08 | 0.06 / 0.11 | 0.06 / 0.10 |
| 200 tasks to the trash          | 1.66 / 1.74 | 0.64 / 0.68 | 1.99 / 2.09 | 1.61 / 1.67 |
| A note's 183 mentions, replaced | 0.71 / 0.81 | 1.10 / 1.20 | 1.08 / 1.19 | 1.09 / 1.20 |

All small beside the 2.5–2.9 ms a single task's write takes in the app, most of it search's index. Only `full` trashes faster: a trashed task leaves every partial index on its own table, and `items` has few.

## What an event's item is

| Rows of `events`                            | Realistic | Heavy | Large |
| ------------------------------------------- | --------- | ----- | ----- |
| Series                                      | 6         | 12    | 30    |
| One-offs                                    | 450       | 2,200 | 4,970 |
| Overrides (added here; the seeds have none) | 108       | 444   | 360   |
| Cancelled occurrences                       | 0         | 0     | 0     |

The note says `events` holds cancelled occurrences. It doesn't: each is a row of `event_exceptions`,
which nothing points at. An event sync removed (its link `removed`) does keep its row, for the notes
linked to it.

What each kind can be today, from the code:

|                                   | Series                             | One-off | Override                                 |
| --------------------------------- | ---------------------------------- | ------- | ---------------------------------------- |
| Viewed, favorited                 | yes                                | yes     | **yes, on its own row**                  |
| Mentions others (its description) | yes                                | yes     | **yes, by its own id**                   |
| Mentioned                         | yes, whole or by an original start | yes     | no: stored as its series and its start   |
| Has a note or tasks               | by an original start               | yes     | no: stored as its series and its start   |
| Has a search entry                | yes                                | yes     | only if its title or description differs |

[occurrence-links.md](../calendar/occurrence-links.md) says favorites and recents point at the series.
The code differs: the event sheet stamps the row it shows, "an occurrence's own row where it has one"
(`EventSheetTarget` in `src/renderer/sheets/EventSheet.tsx`). One of the two should be corrected,
whatever is decided here.

**Recommendation: an item for every row of `events`.** An override without one couldn't be viewed or
favorited as it can now, nor be the `from` of a mention its description makes. Leaving them out would
be a change of behaviour (stamping the series, dropping those mentions) to save very little:

| Rows and size of `items`, MB with its indexes | Heavy: rows | `full` | `stamps` | Large: rows | `full` | `stamps` |
| --------------------------------------------- | ----------- | ------ | -------- | ----------- | ------ | -------- |
| Every event                                   | 7,540       | 2.17   | 0.83     | 19,457      | 5.44   | 2.05     |
| Series and one-offs                           | 7,096       | 2.03   | 0.77     | 19,097      | 5.34   | 2.01     |
| No events                                     | 4,884       | 1.45   | 0.53     | 14,097      | 4.03   | 1.49     |

That is 105 bytes an event under `stamps` and 265 under `full`, so 30,000 events, more than any seed
has, would come to about 3 MB and 8 MB. A link never names an override in `to_id`: it keeps naming an
occurrence by its series and original start.

A fourth choice is an item made when an event is first stamped or linked. The seeds can't say what it
would save, as they mention and link events at random (2,141 of heavy's 2,212 series and one-offs are
in use), and it makes every such write check for the item first. At 105 bytes a row it isn't needed.

## The links table

36,558 rows at the large seed: 33,440 mentions, 1,438 notes of a task or an instance, and 1,680 tasks
from one. Each lookup alone, ms, p50 / p95, at large (heavy is the same within 0.02 ms):

| Lookup                                                            | `today`       | `links`, `''` | `links`, NULL |
| ----------------------------------------------------------------- | ------------- | ------------- | ------------- |
| What mentions this item (ids)                                     | 0.013 / 0.022 | 0.015 / 0.028 | 0.015 / 0.026 |
| What mentions this occurrence (ids)                               | 0.009 / 0.015 | 0.010 / 0.017 | 0.010 / 0.017 |
| The note of this task                                             | 0.009 / 0.014 | 0.016 / 0.023 | 0.015 / 0.022 |
| The note of this occurrence                                       | 0.010 / 0.019 | 0.017 / 0.033 | 0.018 / 0.031 |
| The tasks made from this note                                     | 0.021 / 0.041 | 0.029 / 0.054 | 0.027 / 0.051 |
| A page of 100 tasks, with each one's link                         | 0.103 / 0.135 | 0.125 / 0.169 | 0.122 / 0.159 |
| What mentions this item, with titles (from `items`, under `full`) | 0.066 / 0.108 | 0.033 / 0.060 |               |

- **Every lookup is slightly slower, by 0.02 ms at most at p50.** A note's or a task's link is two seeks in
  place of one. `today` finds the note by `notes_linkedTaskId_unique`; `links` seeks `idx_links_to`
  and then the note.
- **A page now has to read its links.** A row no longer holds the note or event it is linked to, so
  each list of tasks and notes looks them up: 0.02–0.03 ms for 100.
- **Mentioned in** with its titles halves when they are on `items`, 0.03 ms saved (`today` is a query each for tasks, projects and notes; no seed's event mentions anything). It needs `full`, and
  a task's status, a project's colour and an event's time still come from their tables.
- **Saving a note** replaces its mentions, and each new row checks two foreign keys: 0.7 → 1.1 ms for
  183 mentions (heavy's most), 2.4 → 4.2 ms for 598.
- **Size at large:** `mentions` and `occurrence_mentions` take 7.7 MB with their indexes, `links`
  9.8 MB, less the six link columns and their indexes it replaces.

### The unique index

Both forms work, and `scripts/tests/spine.test.mts` holds each to refusing a second note for a task
and for an occurrence. It also shows that one plain unique index over a nullable start accepts the
second.

**Use a stored value: `original_start text NOT NULL DEFAULT ''`.** One index then says both rules, and
the primary key works for every kind of link:

```sql
PRIMARY KEY (from_id, kind, to_id, original_start)
-- one note per task, and one per occurrence
CREATE UNIQUE INDEX uq_links_note_of ON links (to_id, original_start) WHERE kind = 'note_of';
-- a note is the note of one thing, a task comes from one: today's `one_link` CHECK
CREATE UNIQUE INDEX uq_links_from_one ON links (from_id) WHERE kind <> 'mention';
-- what points at this item
CREATE INDEX idx_links_to ON links (to_id, kind, original_start);
```

A CHECK that a `note_of` or `task_from` an event names its start replaces today's
`linked_event_original_start`. The Drizzle column type maps `''` to null, so nothing outside the
schema sees it.

With NULL, it takes a pair of partial indexes for each rule, and a primary key can't be used at all:

```sql
CREATE UNIQUE INDEX uq_ln_note_of ON links (to_id)
  WHERE kind = 'note_of' AND original_start IS NULL;
CREATE UNIQUE INDEX uq_ln_note_of_occurrence ON links (to_id, original_start)
  WHERE kind = 'note_of' AND original_start IS NOT NULL;
-- and the same pair again so a mention isn't stored twice, and an index on (from_id, kind)
```

It reads as fast, and its indexes take 8.0 MB in place of 6.1 at large.

### What a foreign key changes

- **A delete that doesn't start at `items` leaves rows behind.** The cascade runs from an item down to
  its task, not back up. Deleting a parent task also deletes its subtasks, by `parent_task_id`, and
  their items and links would stay. A trigger on each type's table that deletes the item of a deleted
  row removes them however the row went, subtasks at any depth included. Rebuilding a
  table drops its triggers without a word, so a migration that rebuilds one must add its trigger back,
  and a test should check that all of them are there.
- **A mention of something deleted is kept today**, on purpose (`normalizeMention`). `to_id` refuses
  one, so indexing a text must leave out links to items that don't exist. No seed has such a row. The
  link in the text is untouched and nothing shows the row, but a mention indexed before its target
  exists would then be missing until its source is saved again or mentions are rebuilt.
- **Deleting an event** no longer needs its links cleared first: the cascade takes them.

## What it buys

Against the note's list:

| The note expects                              | Found                                                                                                                                                                                                     |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The three stamps once, on `items`             | Two of them. `archived_at` has to stay                                                                                                                                                                    |
| One query for favorites and recents           | Yes, and no faster: today's union reads one index a table                                                                                                                                                 |
| `setFavorite(ws, id, favorite)`               | Yes                                                                                                                                                                                                       |
| The trash as one query                        | Only with `archived_at` stored twice                                                                                                                                                                      |
| Mentions in one table, removed by the cascade | Yes: the clearest gain                                                                                                                                                                                    |
| Link columns as rows of `links`               | Yes, for a lookup on each page of a list                                                                                                                                                                  |
| "Each takes one note" as a unique index       | **Already so:** `notes.linkedTaskId` is unique and `uq_notes_linked_event_ref` covers instances. `claimLink` gives the error its name and takes the link from a trashed note, which `links` needs as well |

## The migration

Five migrations, by [CLAUDE.md](../../CLAUDE.md)'s steps. No column is renamed, so drizzle-kit asks
nothing.

1. **Add** (generated): `items` and `links`. In the same schema change, drop
   `idx_tasks_due_date_nulls_last_id` and `idx_projects_due_date_nulls_last_id`.
2. **Data** (custom): an item for each row of the four tables, then links from `mentions`,
   `occurrence_mentions`, the notes' link columns and the tasks'.
3. **Constrain** (generated): tasks, projects, notes and events rebuilt, without the stamps and the
   link columns and with `id` a foreign key to `items`; `mentions` and `occurrence_mentions` dropped.
4. **Indexes** (generated): the two dropped in step 1 added back.
5. **Triggers** (custom): one on each type's table, removing a deleted row's item. Not timed.

Steps 1 and 3 were generated by drizzle-kit from an edited copy of the schema and run, with the data
step, on a copy of the large seed, five times:

| Step                               | Large seed, ms |
| ---------------------------------- | -------------- |
| Add                                | 0.3–0.5        |
| Data: 19,097 items, 36,558 links   | 98–121         |
| Constrain: four tables rebuilt     | 92–114         |
| Commit                             | 76–87          |
| `foreign_key_check`: nothing found | 28–30          |

0.30–0.34 s in all, once, beside the 0.2 s opening that workspace takes. At heavy the data step takes
about 50 ms.

Two traps:

- **The rebuild fails as generated:** `no such column: ("due_date" IS NULL)`. drizzle-kit quotes an
  index's expression as a column when it rebuilds a table, as the comment in `tasks.ts` warns;
  `projects` has the same index, so it needs the same care. Hence steps 1 and 4. The timed run
  corrected the two statements in place, so the files have not been run as listed.
- **Filter the mentions with `EXISTS`.** `mentioned_in_id IN (SELECT id FROM items) AND target_id IN
(SELECT id FROM items)` makes SQLite try every pair of items: 220 ms at the realistic size, where
  `EXISTS` takes 5, and it grows with the square of the items.

## One id on `external_links`

`external_links` has a `task_id`, a `project_id` and an `event_id`, a unique index on each, and a CHECK
that exactly one is set. With `items`, one `item_id` can replace them, and a pull request needs no
fourth.

**Recommendation: include it in the spine.** Reads stay within 5% and
ordinary sync pages within 4%, up as often as down for reads; every query plan is the same; and the
table is slightly smaller. Only the half-hourly reconcile looks slower.

`scripts/perf_external_links.mts` ran core's reads and its real `SyncWriter` over three copies: `today`;
`items`, with the table kept by triggers and `external_links` as it is; and `item_id`. No seed has synced
data, so about 70% of the tasks and events and 60% of the projects were linked first: 4,124 links at
heavy, 11,516 at large. Every read returned the same bytes, and every sync the same summary and the
same mirror. The three copies took turns call by call, and **the change is the median of each call
against today's beside it**; a first version ran them in blocks and gave differences of 30% that changed
sign from one run to the next, as this machine speeds up and slows down.

Heavy, ms, p50 / p95:

| Read                                                  | `today`   | `item_id` | Change, heavy | Change, large | Calls, heavy |
| ----------------------------------------------------- | --------- | --------- | ------------- | ------------- | ------------ |
| tasks.list: by priority, 100                          | 2.2 / 3.9 | 2.2 / 4.0 | 0%            | +3%           | 90           |
| tasks.tree: by priority, 100 roots                    | 4.9 / 7.9 | 4.9 / 7.4 | 0%            | +2%           | 90           |
| tasks.list: open local roots, last changed (a picker) | 3.7 / 5.5 | 3.7 / 5.8 | +1%           | +1%           | 90           |
| tasks.listDueBetween: a month grid                    | 3.2 / 5.8 | 3.1 / 5.0 | -1%           | +1%           | 90           |
| tasks.get: a synced task                              | 0.5 / 0.8 | 0.5 / 0.9 | +5%           | +4%           | 90           |
| projects.list: 200, open                              | 2.1 / 3.1 | 2.1 / 3.0 | -3%           | -1%           | 90           |
| events.listForCalendar: a week                        | 1.8 / 2.6 | 1.8 / 2.7 | +3%           | -3%           | 90           |
| events.listForCalendar: a month grid                  | 2.9 / 4.6 | 3.0 / 4.6 | +1%           | 0%            | 90           |
| search.search: "d"                                    | 6.2 / 9.2 | 6.3 / 9.6 | +1%           | -1%           | 90           |
| favorites.list, 50                                    | 1.6 / 2.5 | 1.6 / 2.6 | +2%           | +5%           | 90           |

| Sync                                                | `today`      | `item_id`    | Change, heavy | Change, large | Calls, heavy |
| --------------------------------------------------- | ------------ | ------------ | ------------- | ------------- | ------------ |
| 50 new tasks                                        | 10.1 / 17.8  | 9.9 / 16.8   | 0%            | 0%            | 180          |
| 50 changed tasks                                    | 17.3 / 25.9  | 17.7 / 26.6  | +1%           | +3%           | 90           |
| 50 unchanged tasks                                  | 0.7 / 1.7    | 0.7 / 1.6    | +4%           | +3%           | 90           |
| A quiet reconcile: what to look up                  | 13.0 / 19.9  | 18.0 / 21.2  | +20%          | +5%           | 9            |
| A quiet reconcile: what it writes                   | 3.1 / 4.1    | 3.4 / 4.8    | +9%           | +6%           | 9            |
| 50 removed tasks                                    | 5.4 / 7.1    | 6.0 / 7.9    | +2%           | +2%           | 36           |
| 250 new events                                      | 26.7 / 43.9  | 27.1 / 45.0  | +3%           | +1%           | 36           |
| 250 changed events                                  | 73.8 / 129.1 | 74.9 / 126.4 | +1%           | +2%           | 36           |
| A full pass that removes the events it did not list | 12.4 / 15.6  | 13.6 / 15.8  | +7%           | +6%           | 9            |

- **Why it costs nothing to read:** each lookup was one seek of a unique index, and still is.
- **`items` alone** (the second insert, and the delete that follows a row) is within 2% on pages of new
  tasks and events; most of a page is search's index.
- **Reconcile looks slower:** at heavy by 20% where it works out what to look up (13 → 18 ms at p50) and
  9% where it writes; by about 5% at large. It runs every 30 minutes, and these are 6 to 9 runs
  each, so take them as rough. A likely part of it: "is this a project's link" was a null check and
  becomes a test of the id's prefix, on each of the source's links.
- **Size:** 2.41 → 2.28 MB at heavy, 6.70 → 6.39 MB at large.
- **Migration:** `external_links` is a fifth table to rebuild in the constrain step: 15 ms at heavy,
  45 ms at large.

What to mind when building it:

- **A new CHECK** that the prefix is one that can be synced takes the place of `one_entity`; the foreign
  key alone would let a link point at a note.
- **The id says its type, not the column.** Code that asks which column is set (disconnect's `RETURNING`,
  `entityId` in `page-write.ts`) has to ask the id, as `entityOf` in `refs.ts` does already.
- **Deleting an event** removes its link through its item, so this depends on the triggers.

Disconnect, detach and reattach weren't run. The code measured is from before the integrations area
moved to functions (#595).

## What was decided since

The build plan is [spine-plan.md](spine-plan.md). Its migrations are split by pull request, and it makes
items by trigger, where this note's sketch of [the migration](#the-migration) doesn't say.

The owner chose the narrower version, the stamps on `items`, because pull requests are likely to become
items of their own, with links and mentions, when GitHub is integrated. A fifth type is then a table of
its own, a value of `items.type` and, for how it links, a `kind` in `links`: no new link columns,
and no fifth branch in favorites and recents.

- **Suggested timing:** after the integrations area has moved to functions, and before the GitHub integration.
- **`external_links`** takes one `item_id` in the same migration
  ([One id on `external_links`](#one-id-on-external_links)), so a pull request needs no fourth column.
- **Reminders** as they are being built store nothing for an item, so they don't need the spine. A saved
  reminder would be a table pointing at `items.id`.

## Not measured

- **The app.** Page times (`perf:app`) weren't taken, as only the reads were made to work over the
  layouts. At 16 calls or fewer a page, `stamps` should be lost in their noise.
- **`links` inside a whole read.** The list figures keep the link columns, and the links figures are
  single statements. Adding the two is an estimate.
- **Whole writes, and sync.** Writes are SQL alone, without search's index, the change events or the
  commit. Sync's own pages were timed later, with an id and a type on `items` ([One id on `external_links`](#one-id-on-external_links)).
- **Synced data, in the join's figures.** The seeds have no Google events, so there the reads that check a
  link's state look up rows that aren't there. The overrides are made up, at a guessed rate.
- **More than 5,360 events.** The sizes for 30,000 are worked out, not measured.
- **`items` as an id and a type alone**, the stamps staying where they are. It would give `links` its
  foreign keys and leave every list as it is today, for no gain in favorites and recents. It wasn't
  run, as no list's tables would change.
- **Other machines**, and `ANALYZE` or a `WITHOUT ROWID` `items`, which might narrow `full`'s gap.
