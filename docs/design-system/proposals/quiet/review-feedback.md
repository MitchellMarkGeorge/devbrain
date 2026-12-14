# Quiet: review of skeletons, dialogs and toasts

Phase 4 of the [implementation plan](implementation-plan.md): every loading state, dialog and toast
the app shows, checked against the pages as they are now on `redesign/quiet` (`78b90bf`, phases
0–3 merged). A findings report: **nothing is fixed here.** The fixes follow the user's triage, as
stacked pull requests (skeletons, then dialogs, then toasts).

Two other reviews are open, and this one doesn't repeat them: [4.1, side by side](review-4.1.md)
(#440) and [4.2–4.4, contrast, accessibility and consistency](review-4.2-4.4.md) (#439). Where a
finding here touches one of theirs, it says so. In particular #439 already covers dialogs with no
primary or a ghost Cancel (B.3), `ScopeDialog` copying `ConfirmDialog` (B.3), title case on buttons
such as "Move to Trash" and "Delete Event" (B.6), `ScheduleTimeDialog`'s header and footer bands
(A.1), focus going to `<body>` after Move to trash (KS1), and the project skeleton's tab corners
(A.5).

**How it was captured.** The built app over the showcase workspace, driven as
`e2e/screenshots/website.screens.ts` drives it, at 1440×1024 in dark and 960×640 in light, at 1x.
To see a loading state, the review's script held each IPC reply in main until the screenshot was
taken: it wraps the `ipc:call` handler so a query whose path matches waits for a release. Holding
a reply is what a slow disk, a large workspace or a provider's first sync does; locally most reads
answer well inside the router's 150ms. Each `skeleton-*.png` under
[`review/feedback/`](review/feedback/) puts the loading page on the left and the loaded page on the
right, at half size. Dialog and toast captures are cropped from the same run. The clock was pinned
in the window only, so "Trashed in 7h" and similar times in the captures are the review's, not the
app's.

**Severity:** **must fix** breaks a decided rule, makes the page jump or misleads. **Should fix**
is inconsistent with the system or the app's voice. **Nit** is polish. "(decide)" marks one that
needs the user's call first.

## Summary

| Section   | Must fix | Should fix | Nit   |
| --------- | -------- | ---------- | ----- |
| Skeletons | 2        | 9          | 4     |
| Dialogs   | 1        | 6          | 3     |
| Toasts    | 1        | 9          | 1     |
| **Total** | **4**    | **24**     | **8** |

**Top issues:**

1. **Every page loads behind the same four bars** (S1). `PagePending` stands in for Tasks, Focus,
   Projects, Notes, Trash, Home, a task's page, a note's page and Integrations on their first
   visit. It has no header, no toolbar and no rows, and the title bar and sidebar still show the
   page you left.
2. **Changing a view throws the page away** (S2). On Tasks, Open → Upcoming (or any filter,
   Display or tab change) swaps the whole page, header included, for those four bars once the read
   takes more than 150ms. The routing note and a comment in the loader say the old view stays up.
   That holds only for a route with no pending component.
3. **Moving to the trash asks first by default** (D1). "Ask before moving to trash" ships on, so a
   reversible action that already offers Undo is confirmed, against the rule that only what can't
   be undone is confirmed.
4. **A wrapped toast stays a capsule** (T1). A toast with a long title and no description wraps to
   two lines inside a full-round capsule, against the decision that multi-line toasts use
   `radius-xl`.
5. **Errors bury what failed** (T3), and **some failures say nothing at all** (T7): Join, links
   opened from a note, Show in folder, and copying a URL.

**Decisions for the user:**

- **D1:** turn "Ask before moving to trash" off by default. Recommended: yes.
- **S2:** how a list page shows a change of view. (a) The header stays and the list draws its own
  skeleton, as the board does already (recommended). (b) The old view stays until the new one is
  read.
- **S13:** whether skeletons stop pulsing under reduced motion. Recommended: hold them still.
- **T4:** the tone of a toast that confirms something. (a) Neutral, with no icon (recommended).
  (b) Keep the green completed circle for every success, as now.
- **T8:** how long toasts stay. Recommended: 8s for Undo and errors, 5s for the rest.
- **T11:** whether completing a task, or moving one out of the view, offers Undo. Recommended: Undo
  on ⌘Z always, and a toast only when the row leaves the view.

**Rules proposed** (end of the report): how a skeleton is built so it can't drift from its page,
when to toast and how a toast reads, and a dialog checklist. Each names the guide it belongs in.

---

## Skeletons

### Inventory

| Where it shows                                         | What draws it                                                                     | Reached                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Any page's first visit, while its loader runs (>150ms) | `PagePending` (`app/PagePending.tsx`), the router's `defaultPendingComponent`     | Tasks, Focus, Projects, Notes, Trash, Home, task, note, Settings |
| A project's page                                       | `ProjectPending` + `ProjectOverviewSkeleton` (`features/projects/…/detail/`)      | First visit, and every tab switch                                |
| The board, read by its columns                         | `TasksBoardLoading` → `BoardColumnSkeleton`                                       | Board's first visit (its loader doesn't read the columns)        |
| A list read without its loader                         | `TasksLoading`, `ProjectsLoading`, `NotesLoading` (`*States.tsx`)                 | Rarely: the loader usually has the data (S2)                     |
| A group's or a list's next page                        | One `TaskRowSkeleton` as the footer (`TasksGroups.tsx:297`, `NotesViews.tsx:203`) | Scrolling a long group or list                                   |
| A task's subtasks                                      | One `TaskRowSkeleton` (`TaskSubtasksSection.tsx:116`)                             | Task page and sheet, until the subtasks are read                 |
| Home                                                   | Bars for the greeting, summary and section (`HomePage.tsx:70-95`)                 | Rarely (`keepPreviousData`); the first visit is `PagePending`    |
| The calendar                                           | A 4px bar over the grid (`CalendarPage.tsx:284-288`)                              | Every range read                                                 |
| The sheets                                             | Three bars (`TaskSheet.tsx:92`, `:207`, `NoteSheet.tsx:86`, `EventSheet.tsx:164`) | A sheet opened with no list row to draw from, after 100ms        |
| A pill's hover card                                    | Two bars (`PillHoverCards.tsx:185`)                                               | Pointing at a pill whose item isn't read yet                     |
| `DetailSkeleton`, `NoteCardSkeleton`                   | `ui/Skeleton/CardSkeletons.tsx`                                                   | **Nowhere:** stories only (S5)                                   |
| The splash                                             | `Splash`, `/app/$workspaceId`'s pending component                                 | Opening a workspace (the one splash; not reviewed as a skeleton) |

**Need none, as checked:** Settings' sections (read from the cache, drawn whole), Onboarding (its
list comes with the window's first load), Search (it keeps the last results and says "Searching…"),
and the sheets on the board and the calendar, which draw whole from the list's or grid's own row
([task](review/feedback/skeleton-task-sheet--1440-dark.png),
[event](review/feedback/skeleton-event-sheet--1440-dark.png)).

**The one that's right:** the board. Its header stays, and each lane is drawn at the column's
width with cards at a card's height, so nothing moves when the cards arrive
([capture](review/feedback/skeleton-board-url--1440-dark.png)). The fixes below take it as the
model.

### Findings

#### S1. One generic pending page for every page (must fix)

- **Where:** `src/renderer/app/PagePending.tsx:4-16`, set as `defaultPendingComponent` with
  `defaultPendingMs: 150` in `src/renderer/app/router.tsx:48-49`. Only a project's page has its
  own (`routes/app/$workspaceId/projects/$projectId.tsx:19`).
- **What's wrong:** four 20px bars at 80% and 60% of the page's width, 12px apart, under no header.
  None of the pages looks like that:
  - Tasks, Focus, Projects, Notes and Trash have a 56px header with their views and Filter/Display,
    then 36px rows ([Tasks](review/feedback/skeleton-tasks-list--1440-dark.png),
    [Focus](review/feedback/skeleton-focus--1440-dark.png),
    [Projects, 960 light](review/feedback/skeleton-projects--960-light.png),
    [Trash, 960 light](review/feedback/skeleton-trash--960-light.png)).
  - The task page has its title, a column and a Properties rail on a wide page, or pills on a
    narrow one ([1440](review/feedback/skeleton-task-page--1440-dark.png),
    [960 light](review/feedback/skeleton-task-page--960-light.png)).
  - A note's page has its 680px column, the title, "Edited …" and the pill row
    ([capture](review/feedback/skeleton-note-page--1440-dark.png)).
  - Home is centred: the logomark, the greeting, the composer, then the section
    ([capture](review/feedback/skeleton-home--1440-dark.png)).
  - Integrations is a 640px section under the Settings sidebar
    ([capture](review/feedback/skeleton-integrations--1440-dark.png)).
  - Notes in cards is a grid of cards ([960 light](review/feedback/skeleton-notes-cards-url--960-light.png)).
  - While it shows, the title bar keeps the last page's title ("Home" on the way to Tasks) and the
    sidebar its highlight (S11).
- **Why it matters:** "The page never jumps … skeletons hold the final layout" (plan, Phase 3
  across pages). Everything moves when the page arrives: the header appears, the bars turn into
  rows of a different height, and a centred page replaces a left-aligned one.
- **Fix:** give each page route its own `pendingComponent`, built from the page's own frame (rule
  R1):
  - **List pages:** the page's `Page` with its title, its real header (views, Filter, Display:
    they read only the settings and the search, which are there before any loader runs), then the
    list's own loading state (`TasksLoading`, `ProjectsLoading`, `NotesLoading`, a
    `TrashLoading`).
  - **Detail pages** (task, project, note): one `DetailPending` on the detail layout, with the
    column and, by `usePageSize()`, the rail's Properties rows or the pill row. Rebuild
    `DetailSkeleton` as it (S5).
  - **Home:** the logomark, bars at the greeting's and summary's sizes, the real `CaptureBox` (it
    needs no data), then a `HomeSection` heading over three `HomeRow` skeletons.
  - **Integrations and a provider's page:** the section's title and description, then
    `IntegrationRow` skeletons (S10).
  - Keep `PagePending` only as the fallback for a page that has none, and test that every
    workspace route sets one.

#### S2. A change of view replaces the whole page (must fix)

- **Where:** the list routes' loaders (`features/tasks/api/loaders.ts:34-75`, and Projects', Notes'
  and Trash's), whose `loaderDeps` are the whole search. A view, filter, Display or tab change
  runs the loader again.
- **What's wrong:** with a read over 150ms, the router shows `PagePending` in place of the page:
  the views, Filter and Display disappear and come back
  ([Open → Upcoming](review/feedback/skeleton-list-filter--1440-dark.png)). A project's tab switch
  does the same through `ProjectPending` (S3).
  - The loader's own comment says "the old view stays up until it's done, so the new one draws
    whole, never empty first".
  - `docs/renderer/routing.md`'s table says the same ("A search change … keeps the page on its old
    search until it is done").
  - The test behind that row (`tests/routing/tanstack-behaviour.test.ts:311`) has no pending
    component. With the app's `defaultPendingComponent` and `defaultPendingMs: 150`, the pending
    page wins.
- **Why it matters:** the header is the one thing that should never move. Clicking a view tab makes
  the tab itself vanish.
- **Fix (decide):**
  - **(a), recommended.** Draw the new view under the same header, as the board does: on a change
    of search, the loader only starts the read (no `await`), and the list shows its own loading
    state (`TasksLoading`, which exists for this) after its 150ms delay.
  - **(b).** Keep the old view until the read is done: a long `pendingMs` on the list routes for a
    search change, with a busy state on the header.

  Either way, add a routing test with a `defaultPendingComponent` and a slow loader, and correct
  the routing note's row and the loader's comment.

#### S3. A project's pending page doesn't match its tabs (should fix)

- **Where:** `features/projects/components/detail/ProjectPending.tsx:24-52`.
- **What's wrong:**
  - **The tabs:** three grey boxes of fixed widths in place of the labelled tabs, which are
    already known. Their corners are #439's A.5.
  - **The toolbar:** missing. Tasks has Filter and Display at the row's end, and Notes has New
    note ([Tasks tab](review/feedback/skeleton-project-tasks-tab--1440-dark.png),
    [Notes tab](review/feedback/skeleton-project-notes-tab--1440-dark.png)).
  - **The Tasks tab:** a group band the list doesn't have (a project's tasks aren't grouped by
    default), and a key's bar on every row, though local tasks have no keys.
  - **The Notes tab:** task rows (status circle, pill, priority, date) for note rows, which are a
    note glyph, the title and excerpt, and a time.
  - **The Overview:** right, both wide and at 960 ([capture](review/feedback/skeleton-project-page--1440-dark.png)).
- **Why it matters:** a tab switch loses the tabs, and the rows change shape when they arrive.
- **Fix:** draw the real `ProjectTabs` (no counts until read) and each tab's real toolbar. Use the
  tab's own row skeletons (S4), with no group band and `sourceKey={false}` for local tasks. With
  S2 (a), a tab switch never reaches the pending page.

#### S4. Projects and notes load as task rows (should fix)

- **Where:**
  - Projects: `ProjectsStates.tsx:110-121`.
  - Notes: `NotesStates.tsx:109-122` and the next-page footer in `NotesViews.tsx:203`.
  - A project's Notes tab: `ProjectPending.tsx:45-50`.
- **What's wrong:** each uses `TaskRowSkeleton`: an empty check slot, a status circle, a key, a
  pill, priority and a date. A `ProjectRow` is a folder glyph, the title, then the status pill,
  progress and date. A `NoteRow` is a note glyph, the title with its excerpt, then a time.
- **Why it matters:** the skeleton says "tasks" on a page of projects or notes, and the parts move
  when the rows arrive.
- **Fix:** a `ListRowSkeleton` on `ListRow`'s grid, with slots that match its anatomy (glyph,
  title, secondary text, side pills, end text). Give `ProjectRow` and `NoteRow` a `Skeleton`
  export each, built on it, with stories and a line in their guides.

#### S5. Dead and duplicated skeletons (should fix)

- **Where:**
  - `DetailSkeleton` and `NoteCardSkeleton` (`components/ui/Skeleton/CardSkeletons.tsx`) are used
    only by stories.
  - Notes' cards draw their own `CardSkeleton` (`NotesStates.tsx:75-90`), a copy of
    `NoteCardSkeleton` at other sizes: a square 16px block instead of the `icon` shape, and a
    96×20 pill instead of 112×22.
- **What's wrong:** `DetailSkeleton` draws the pre-redesign detail page (a 720px column, a title, a
  subtasks heading) with no rail and no pills. `Skeleton.md` still points to both.
- **Fix:** delete `DetailSkeleton`, or rebuild it as S1's `DetailPending`. Use `NoteCardSkeleton`
  in Notes and drop the copy. Update `Skeleton.md`.

#### S6. The sheets' fallback is three bars (should fix)

- **Where:** `sheets/TaskSheet.tsx:92-96` and `:207-210` (a scheduled time's), `NoteSheet.tsx:86-90`,
  `EventSheet.tsx:164-170`. Three variations of the same thing.
- **What's wrong:** bars at 70%, 50% and 60%. A sheet is a 20px title, then property rows (an 88px
  name and a pill), the description and its sections.
- **When it shows:** not dead code, but rare. `loadSheet` primes a sheet for up to 100ms, and the
  board and calendar draw it from their own row meanwhile, so the common paths show no skeleton
  (captures above). It shows when a sheet opens with no list row to draw from, after a slow read:
  from Search, Recents, or a link inside another sheet.
- **Fix:** one `SheetBodySkeleton` in `sheets/`, from the sheet's own pieces (`PropertyRow`'s
  skeleton, the title's size), shared by the three sheets.

#### S7. The subtasks section loads as one full task row (should fix)

- **Where:** `features/tasks/components/sections/TaskSubtasksSection.tsx:115-117`.
- **What's wrong:** one 36px `TaskRowSkeleton`, with a key and a pill, drawn whether or not the task
  has subtasks. In a sheet the subtasks are 32px compact rows. For a task with none, the row
  appears and then collapses to "Add subtask", so the sections under it move up
  ([sheet](review/feedback/skeleton-task-sheet--1440-dark.png)).
- **Fix:** draw a skeleton only when the task's count says it has subtasks, one row per subtask
  (up to a few), at the section's row height. The task's `subtaskCount` is in the row already.

#### S8. The calendar's all-day row grows when events arrive (should fix)

- **Where:** `features/calendar/page/CalendarPage.tsx:284-288`; FullCalendar sizes the all-day row.
- **What's wrong:** the frame and the grid are drawn at once, which is right. But the all-day row is
  one line while the range is read, and three lines with "+1 more" once it is, so every hour moves
  down about 70px ([capture](review/feedback/skeleton-calendar--1440-dark.png)). The To schedule
  count also arrives late and widens its button.
- **Fix:** on the first read, give the all-day row the height of the most rows it will show (its
  `dayMaxEvents`) while loading. For a later range, the previous range's rows (already kept as
  placeholder data) hold it. Reserve the count's width in the button.

#### S9. Home's loading state isn't Home (should fix)

- **Where:** `features/home/page/HomePage.tsx:70-71` and `:91-95`.
- **What's wrong:**
  - The first visit is `PagePending` (S1), with no backdrop, logomark or composer.
  - The page's own placeholders are a 320×44 and a 420×24 bar for the greeting and summary, then
    20px bars at 80% and 60% for the section, where the section is a heading and 36px `HomeRow`s.
  - They are hardly ever seen: Home keeps the last read while it reads the next.
- **Fix:** S1's Home pending page, and the same pieces for the in-page state: `HomeSection`'s
  heading over `HomeRow` skeletons.

#### S10. Settings' sidebar arrives after its page (should fix)

- **Where:** the settings layout route (`routes/app/$workspaceId/settings/route.tsx`) and its
  children's pending page.
- **What's wrong:** going to Integrations with a slow read draws `PagePending` beside the app's
  sidebar, with Home still highlighted and "Search or jump to…" in the title bar. Then the
  Settings sidebar replaces the app's ([capture](review/feedback/skeleton-integrations--1440-dark.png)).
- **Fix:** let the settings layout draw its sidebar while a child is pending, so only the section
  waits, and give Integrations and a provider's page their own pending section (S1).

#### S11. A pending page shows the last page's title (nit)

- **Where:** `PagePending` draws a `Page` with no `title`.
- **What's wrong:** the title bar keeps the page you left ("Home" on the way to Tasks), and the
  sidebar's highlight stays put, while the content is already the next page's skeleton.
  `ProjectPending` sets "Projects".
- **Fix:** each page's pending component names its page (S1).

#### S12. Skeletons barely show in light, and the docs disagree on their fill (nit)

- **Where:** `components/ui/Skeleton/Skeleton.module.css:8` (`item-hover`, black 4% in light);
  `docs/design-system/README.md:73` says skeletons are on `muted`.
- **What's wrong:** on the white panel the bars are nearly invisible
  ([Projects, 960 light](review/feedback/skeleton-projects--960-light.png)).
- **Fix:** one fill. `muted` is neutral-100 in light and neutral-900 in dark, a step firmer than
  `item-hover`. Update whichever doc loses.

#### S13. Skeletons pulse under reduced motion (should fix, decide)

- **Where:** `components/ui/Skeleton/Skeleton.module.css:8-9` ("pulses under reduced motion too:
  an opacity change, not movement"); `Skeleton.md` says the same.
- **What's wrong:** an endless 2s pulse is continuous animation. The plan asks that motion respect
  reduced motion; motion.md keeps fades for transitions, not loops. The Home light already stops.
- **Fix (decide):** under `prefers-reduced-motion`, hold the bars still at the pulse's midpoint.
  Recommended. Update `Skeleton.md` and motion.md's "Loading".

#### S14. The sidebar's Focus count blanks while it recounts (nit)

- **Where:** `layouts/workspace/SidebarFigures.tsx:62` (`focusCountQuery`, no placeholder).
- **What's wrong:** changing a filter on Focus reads a new count under a new key, so the figure
  disappears until it arrives. It's right-aligned, so nothing moves, but it flickers.
- **Fix:** `placeholderData: keepPreviousData`, as Home and the calendar do.

#### S15. A group's next-page row shows a key on local tasks (nit)

- **Where:** `features/tasks/components/views/group/TasksGroups.tsx:297`.
- **What's wrong:** the footer while a group's next page loads is a `TaskRowSkeleton` with its key
  bar, where the page's own skeleton leaves it out (`TasksStates.tsx:156`).
- **Fix:** `sourceKey={false}`, as the page's skeleton does.

---

## Dialogs

### Inventory

All are shown with `useModals().open(…)`, and none keeps open state of its own (CLAUDE.md,
"Dialogs").

| Dialog                                  | Where                                                                   | Kind                             | Should it be a dialog?          |
| --------------------------------------- | ----------------------------------------------------------------------- | -------------------------------- | ------------------------------- |
| Move … to trash? (with what goes along) | `shared/hooks/use-move-to-trash.tsx:74`                                 | `ConfirmDialog`, destructive     | **No, by default** (D1)         |
| Delete task/project/note forever?       | `features/trash/hooks/use-trash-actions.tsx:142`                        | `ConfirmDialog`                  | Yes                             |
| Delete N items forever?                 | `use-trash-actions.tsx:177`                                             | `ConfirmDialog`                  | Yes                             |
| Empty the trash?                        | `use-trash-actions.tsx:201`                                             | `ConfirmDialog`                  | Yes                             |
| Restore as a local copy?                | `shared/hooks/use-confirm-restore.tsx:50`                               | `ConfirmDialog`, destructive     | Yes, with a primary action (D2) |
| Detach from Linear?                     | `features/tasks/components/detail/TaskDetailMenu.tsx:53`                | `ConfirmDialog`                  | Yes                             |
| Convert to project?                     | `TaskDetailMenu.tsx:126`                                                | `ConfirmDialog`, destructive     | Yes, with a primary action (D2) |
| Schedule time                           | `features/tasks/hooks/use-schedule-time.tsx:15`                         | `Dialog` (the week)              | Yes                             |
| Delete event? / Delete series? (scope)  | `features/calendar/hooks/use-event-actions.tsx:143`, `:161`             | `ConfirmDialog`, `ScopeDialog`   | Yes (D5)                        |
| Change a recurring event (scope)        | `use-event-actions.tsx:102`                                             | `ScopeDialog`                    | Yes                             |
| Delete workspace? (type the name)       | `features/settings/components/GeneralSettings.tsx:140`                  | `ConfirmDialog`                  | Yes                             |
| Reset settings?                         | `GeneralSettings.tsx:313`                                               | `ConfirmDialog`                  | Yes                             |
| Import summary                          | `features/settings/hooks/use-transfers.tsx:197`                         | `Dialog`                         | Yes (it lists what was skipped) |
| Connect / Reconnect / Sign in (waiting) | `features/integrations/hooks/use-integration-flows.tsx:93`              | `Dialog` (`SignInDialog`)        | Yes (a wait you can cancel)     |
| Connect Linear (API key or sign-in)     | `use-integration-flows.tsx:170`, `:179`                                 | `Dialog` (`LinearConnectDialog`) | Yes                             |
| Disconnect …? (keep or remove)          | `use-integration-flows.tsx:201`                                         | `ConfirmDialog` + choices        | Yes                             |
| Reattach N tasks?                       | `use-integration-flows.tsx:249`                                         | `ConfirmDialog`                  | Yes                             |
| A folder that can't be added            | `features/workspaces/hooks/use-open-folder.tsx:26`                      | `AlertDialog`                    | Not for "already added" (D7)    |
| Create task / project / event           | `use-create-task.tsx`, `use-create-project.tsx`, `use-create-event.tsx` | `CreateDialog`                   | Yes                             |
| Search (⌘K), Keyboard shortcuts         | `use-open-search.tsx`, `use-app-commands.ts:51`                         | `CommandDialog`, `Dialog`        | Yes                             |

Captures: [Move to trash](review/feedback/dialog-move-to-trash.png),
[Delete forever](review/feedback/dialog-delete-forever.png),
[Empty trash](review/feedback/dialog-empty-trash.png),
[Convert](review/feedback/dialog-convert.png),
[Delete event and series](review/feedback/dialog-delete-event-and-series.png),
[Delete workspace](review/feedback/dialog-delete-workspace.png),
[Reset settings](review/feedback/dialog-reset-settings.png),
[Schedule time](review/feedback/dialog-schedule.png).

### Findings

#### D1. Moving to the trash asks first, by default (must fix, decide)

- **Where:** `src/main/core/settings/defaults.ts:18` (`confirmBeforeArchiving: true`), read by
  `shared/hooks/use-confirm.tsx:35-36`.
- **What's wrong:** every Move to trash (a row's ⌘⌫, the bar, a page's "…") stops for a dialog,
  though the trash is undoable and the toast that follows offers Undo
  ([capture](review/feedback/dialog-move-to-trash.png)). Its action is the red destructive button.
- **Why it matters:** building-blocks ("Only what can't be undone is confirmed … A reversible
  action, as moving to Trash, happens at once and offers Undo in a toast") and `ConfirmDialog.md`
  say the opposite of what ships. The renderer's own fallback (`?? false`) assumes it's off.
- **Fix:** default `confirmBeforeArchiving` to `false`; the setting stays for those who want it.
  When it's on, the action is `primary` (D2), as nothing is lost. DevBrain hasn't launched, so no
  settings file needs moving.

#### D2. Actions that destroy nothing are drawn as destructive (should fix)

- **Where:** `ConfirmDialog` always draws its action as `destructive`
  (`components/ui/ConfirmDialog/ConfirmDialog.tsx:104-110`). Used for:
  - "Restore" (`use-confirm-restore.tsx:50-63`);
  - "Convert" (`TaskDetailMenu.tsx:126-131`, [capture](review/feedback/dialog-convert.png));
  - "Move to Trash" when D1's setting is on.
- **What's wrong:** red is for what can't be undone. Restore brings something back, and Convert
  creates a project.
- **Fix:** a `tone` on `ConfirmDialog` (`destructive` by default, or `primary`). The primary one
  takes ↵, as a dialog's confirm does. Use it for Restore, Convert and Move to trash. Keep
  `destructive` for Delete forever, Empty trash, Delete workspace, Delete event, Disconnect,
  Reattach (it replaces your edits) and Reset settings. Update `ConfirmDialog.md` and its stories.

#### D3. Confirmations describe what isn't there (should fix)

- **Where:**
  - `use-trash-actions.tsx:19` (`deleteConsequence`): "“…” and its subtasks will be removed from
    the trash for good. Their task notes are kept." It says this for every task, including a
    subtask with none ([capture](review/feedback/dialog-delete-forever.png)).
  - `TaskDetailMenu.tsx:130`: "Its subtasks become the project's tasks and its task note moves to
    the project". It says this for a task with neither ([capture](review/feedback/dialog-convert.png)).
- **Why it matters:** a confirmation is read once, carefully. Saying what will happen to things
  that don't exist makes the user look for them.
- **Fix:** say only what applies, from the counts the row already has (subtasks, a task note).
  Move to trash's `TrashPreview` already lists what goes along this way.

#### D4. The confirm button doesn't repeat what was chosen (should fix)

- **Where:** `use-trash-actions.tsx:146` ("Delete task"), `:182` ("Delete 2 items"); the trash's
  row, bar and page say **Delete forever**. `use-event-actions.tsx:148,174`: "Delete Event" (its
  case is #439's B.6) after the menu's "Delete event".
- **What's wrong:** the user picks "Delete forever" and confirms "Delete task". The title also
  counts "items" when every row is a task, where pages.md has "Delete 3 tasks forever?".
- **Fix:** the action repeats the trigger: **Delete forever**. The title counts by kind when the
  rows are one kind ("Delete 3 tasks forever?"), and "items" only for a mix.

#### D5. Turning off "Ask before deleting forever" also stops asking before deleting events (should fix)

- **Where:** `use-event-actions.tsx:143` asks with `kind: 'delete'`, which follows
  `confirmBeforeDeleting`. The setting reads "Confirm before deleting from the trash."
  (`GeneralSettings.tsx:290-298`).
- **What's wrong:** with the setting off, deleting a one-off event, including a Google Calendar
  one, happens without asking. Events have no trash and no Undo, and nothing says it happened. A
  series always asks (`ScopeDialog`), so the two behave differently.
- **Fix:** an event's delete always asks, as a series' does. It has no trash to come back from.
  Alternatively, say "and events" in the setting's line. Recommended: always ask.

#### D6. "This can't be undone." is said two ways (should fix)

- **Where:** `ConfirmDialog`'s `irreversible` puts it on its own line; `use-event-actions.tsx:165`
  appends it to the series' description, so the series dialog runs it on
  ([capture](review/feedback/dialog-delete-event-and-series.png)).
- **Fix:** with #439's B.3 (build `ScopeDialog` on `ConfirmDialog`), pass `irreversible` rather
  than writing it into the text.

#### D7. "Already one of your workspaces" stops you with a dialog (should fix)

- **Where:** `features/workspaces/components/ImportErrorDialog.tsx`, via `importFailure`
  (`shared/lib/workspace/errors.ts:85-88`).
- **What's wrong:** opening a folder that is already in the list shows a dialog whose title is
  main's error message and whose way forward is "Open It". The user wanted that workspace open.
- **Fix:** open it. Navigate to the workspace the error names, with no dialog. Keep the dialog for
  the real failures: not a workspace, unreadable, or one that needs a newer DevBrain.

#### D8. Titles name things three ways (nit)

- **Where:**
  - "Delete Standup?" names the event bare (`use-event-actions.tsx:145,164`).
  - The trash and Move to trash quote the name in curly quotes (“…”).
  - "Change a recurring event" isn't a question, where every other confirmation's title is.
- **Fix:** a title is a question naming the thing, its name in curly quotes ("Delete
  “Standup”?"). Record it in the checklist (R3).

#### D9. "Finish signing in in your browser…" (nit)

- **Where:** `features/integrations/components/SignInDialog.tsx` (the waiting line).
- **Fix:** "Continue in your browser…".

#### D10. `Dialog.md` gives two starting scales (nit)

- **Where:** `docs/design-system/components/Dialog.md:11` says a dialog grows "from 96%", and `:13`
  and motion.md say 97%.
- **Fix:** 97% in both.

**The same thing said differently:**

- **Delete confirmations:** "Delete task", "Delete 2 items", "Delete Event", "Empty trash" and
  "Delete workspace" (D4).
- **"This can't be undone.":** its own line, or run into the text (D6).
- **The local-copy explanation:** Detach, Restore as a local copy, Disconnect's "keep" and
  Reattach all explain it, in four wordings. They agree today. One helper beside
  `restoreDetachDescription` would keep them so.
- **`ScopeDialog` and `ConfirmDialog` with choices:** two components for one thing (#439, B.3).

---

## Toasts

### Inventory

Every toast goes through `toast()` (`components/ui/Toast/Toast.tsx`) or, for failures,
`useMutationErrorToast` (`shared/lib/mutation-errors.ts`). All time out at 5s unless they set a
timeout.

| Trigger                                | Where                                                                     | Title / description                                | Tone              | Action                |
| -------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------- | ----------------- | --------------------- |
| Move to trash (one / several)          | `shared/hooks/use-move-to-trash.tsx:90`                                   | Moved to trash / its title; Moved 3 tasks to trash | success           | Undo (no key)         |
| Restore one (Trash)                    | `features/trash/hooks/use-trash-actions.tsx:132`                          | Restored “…” / It's back in Tasks.                 | success           | Open                  |
| Restore several                        | `use-trash-actions.tsx:168`                                               | Restored 3 items / They're back where they were.   | success           | none                  |
| Delete forever, one                    | `use-trash-actions.tsx:156`                                               | Deleted “…”                                        | neutral           | none                  |
| Delete forever, several                | `use-trash-actions.tsx:193`                                               | Deleted 3 items (+ what stayed)                    | neutral / warning | none                  |
| Empty trash                            | `use-trash-actions.tsx:218`                                               | Deleted 3 items (+ what stayed)                    | success / warning | none                  |
| Task created (dialog, Home)            | `CreateTaskDialog.tsx:190`, `HomeCapture.tsx:93`                          | Task created / its title                           | success           | Open                  |
| Event created (dialog, Home)           | `CreateEventDialog.tsx:199`, `HomeCapture.tsx:110`                        | Event created / its title                          | success           | Open                  |
| Project created (then opens it)        | `CreateProjectDialog.tsx:75`                                              | Project created / its name                         | success           | none                  |
| Converted to a project (then opens it) | `TaskDetailMenu.tsx:136`                                                  | Converted to a project                             | success           | none                  |
| Copy as Markdown (task, project, note) | `TaskDetailMenu.tsx:156`, `ProjectMenu.tsx:44`, `use-note-actions.ts:115` | Copied                                             | success           | none                  |
| Copy table as Markdown                 | `editor/TableControls.tsx:609`                                            | Copied as Markdown                                 | neutral           | none                  |
| Copy URL (pill card, task "…")         | `shared/components/PillCards.tsx:173`, `TaskDetailMenu.tsx:258`           | URL copied; Linear URL copied                      | success           | none                  |
| Table deleted                          | `TableControls.tsx:328`                                                   | Table deleted                                      | neutral           | Undo (no key)         |
| Detached / Reattached                  | `TaskDetailMenu.tsx:62`, `:73`                                            | Detached from Linear                               | success           | none                  |
| Settings reset                         | `GeneralSettings.tsx:324`                                                 | Settings reset                                     | success           | none                  |
| Export done                            | `features/settings/hooks/use-transfers.tsx:214`                           | Exported 12 tasks / Saved …                        | success / warning | Show in Finder        |
| Connected / reconnected / disconnected | `use-integration-flows.tsx:115`, `:211`, `LinearConnectDialog.tsx:78`     | Linear connected / account                         | success           | none                  |
| Reattached after connecting            | `use-integration-flows.tsx:241`                                           | 3 tasks reattached                                 | success / warning | none                  |
| Sign-in failed (scope, wrong account)  | `use-integration-flows.tsx:139`, `:149`                                   | Couldn't connect … / why                           | error             | Try again             |
| A synced item edited                   | `use-task-actions.ts:65`, `use-project-actions.ts:64`                     | This task is synced from Linear / Change it there… | error             | none                  |
| Any failed write                       | `useMutationErrorToast` (about 60 callers)                                | Couldn't … / why                                   | error             | none                  |
| The editor can't read or save a note   | `editor/RichTextEditor.tsx:196`                                           | This text can't be shown as rich text / …          | error             | none, never times out |

Captures: [moved to trash, several, an error, copied](review/feedback/toasts-trash-error-copied.png),
[deleted, restored, emptied](review/feedback/toasts-trash-page.png),
[task created](review/feedback/toast-created.png).

### Findings

#### T1. A toast that wraps stays a capsule (must fix)

- **Where:** `components/ui/Toast/Toast.module.css:96-102`. Only a toast with a description takes
  `radius-xl`.
- **What's wrong:** a title that wraps keeps the full round. "Deleted “Show the proration on the
  invoice preview”" is two lines in a capsule ([capture](review/feedback/toasts-trash-page.png),
  top left). Any title with a long name does this: Deleted “…”, Restored “…”, and errors naming a
  task.
- **Why it matters:** the user decided multi-line toasts use `radius-xl`.
- **Fix:** keep titles to one line, so the name goes in the description: "Deleted forever" over
  the name, as Moved to trash already does. That moves the toast to `radius-xl` through the
  existing rule. As a safety net, mark a toast whose content wraps (`data-multiline` from its
  measured height) and round it the same. Update `Toast.md`.

#### T2. Undo shows no key (should fix)

- **Where:** `shared/hooks/use-move-to-trash.tsx:90-104` and `editor/TableControls.tsx:330-336`.
  Neither passes `action.keys`.
- **What's wrong:** building-blocks and `Toast.md` show "Undo ⌘Z". The toast takes `keys`, but
  nothing sets it, so the shortcut that works is never shown.
- **Fix:** pass the undo command's keys (`useCommandShortcut`, so a Vim keymap shows its own, and
  Ctrl+Z off macOS).

#### T3. An unknown failure leads with "Something went wrong" (should fix)

- **Where:** `shared/lib/mutation-errors.ts:71-75`, for code `internal`.
- **What's wrong:** the title is "Something went wrong" and what failed ("Couldn't move “Renew the
  code-signing certificate” to trash") becomes the grey description
  ([capture](review/feedback/toasts-trash-error-copied.png), bottom left). Every other code leads
  with the action.
- **Fix:** title = the action ("Couldn't move to trash"), description = "Something went wrong. Try
  again." For a bare `useMutationErrorToast()` with no action, keep "Something went wrong".

#### T4. Confirmations wear the task-completed circle (should fix, decide)

- **Where:** `Toast.tsx:17`: tone `success` draws `StatusIcon` completed. Used by Moved to trash,
  Copied, URL copied, Settings reset, Detached, Linear connected and the rest above.
- **What's wrong:** the green filled circle is the app's sign that a task is done. "Moved to trash"
  with it reads as if the task had been completed. The brief asks for neutral by default and red
  only for failure, and informational notices were decided neutral.
- **Fix (decide):**
  - **(a), recommended.** Confirmations are neutral, with no icon; `warning` (amber) and `error`
    (red) keep theirs. `success` goes, or stays only for completing a task, if T12 adds that
    toast.
  - **(b).** Keep the circle for every success, as now.

  Update `Toast.md` and building-blocks either way.

#### T5. The same outcome in three tones (should fix)

- **Where:** `use-trash-actions.tsx`: Deleted “…” (neutral, `:156`), Deleted N items (neutral, or
  warning, `:193`), Empty trash (success, or warning, `:218`).
- **Fix:** with T4, all neutral, warning when something stayed.

#### T6. Toasts for what the page already shows (should fix)

- **Where:**
  - "Project created" (`CreateProjectDialog.tsx:75`), then the project's page opens
    (`use-create-project.tsx:15`).
  - "Converted to a project" (`TaskDetailMenu.tsx:136`), then the new project opens.
- **What's wrong:** the page that opens says it better. The rule (R2) is to toast what you can't
  see.
- **Fix:** drop both. A note created from Home already opens with no toast.

#### T7. Failures that say nothing (should fix)

- **Where:** mutations with no `onError` and no catch. The query client has no default handler:
  - Join on the sidebar's meeting card (`layouts/workspace/SidebarFigures.tsx:112`, `openUrl`);
  - a link opened from a note or description (`shared/hooks/use-workspace-editor-host.ts:55`,
    `openUrl`, which refuses an unsafe URL);
  - Show in folder from the workspace menu (`layouts/workspace/WorkspaceMenu.tsx:19`);
  - Sync now (`layouts/workspace/SidebarEntities.tsx:146`), though the sync line may show it;
  - Copy URL (`PillCards.tsx:171-173`, `TaskDetailMenu.tsx:256-258`): `writeText` with no catch.
- **Why it matters:** the user clicks Join and nothing happens.
- **Fix:** `onError: useMutationErrorToast('Couldn't open the link')` (and so on) on each. Or add a
  `MutationCache` `onError` that toasts any mutation without its own handler, which catches the
  next one too. Copy URL catches like the table's copy does ("Couldn't copy the URL").

#### T8. Every toast lasts 5 seconds (should fix, decide)

- **Where:** `Toast.tsx` (`timeout` defaults to Base UI's 5000).
- **What's wrong:** an Undo has to be read, found and reached in 5s, and an error's two lines read.
  Pointing at the stack pauses it, but a keyboard user moving on doesn't.
- **Fix (decide):** 8s for a toast with Undo and for errors; 5s for the rest. Never 0 except for a
  state that lasts, and that belongs on the page (T9). Record it in `Toast.md`.

#### T9. A note's "can't be shown as rich text" is a sticky error toast (should fix)

- **Where:** `editor/RichTextEditor.tsx:196` (`timeout: 0`, tone `error`).
- **What's wrong:** "This text can't be shown as rich text … Nothing was changed." is a state of
  the open note, not an event. It stays after you leave the note, appears again each time it
  mounts, and is drawn as a failure in red though nothing failed.
- **Fix:** show it on the page, as a neutral notice above the editor (`Callout`), for as long as
  the note is open. "Your last change couldn't be saved" is a real failure: keep it as an error
  toast, at T8's error timeout.

#### T10. Copying says it four ways (nit)

- **Where:** "Copied" (Copy as Markdown on a task, project or note), "Copied as Markdown" (a
  table), "URL copied", "Linear URL copied".
- **Fix:** the menu item in the past tense: "Copied as Markdown", "Copied URL", "Copied Linear
  URL".

#### T11. Nothing offers Undo for a row that leaves the view (should fix, decide)

- **Where:** `features/tasks/hooks/use-task-actions.ts`: status, priority, due date and project
  changes push nothing on the undo stack. Only the trash and the calendar's drags do.
- **What's wrong:**
  - Completing a task on Focus folds it into Completed.
  - Moving a task to another project from a project's Tasks tab takes it off the tab.
  - A due date set from Upcoming can take it out of the view.
  - The row is gone and ⌘Z does nothing.
- **Fix (decide):** push these on the undo stack, so ⌘Z takes them back everywhere. When the row
  leaves the view, show "Completed" or "Moved to Billing v2" with "Undo ⌘Z". Show nothing when it
  stays, as the row shows the change.

---

## Rules to add

Where each lives is in its heading. Each fix PR above cites the rule it applies.

### R1. A skeleton is the page with its data left out

For `Skeleton.md`, a "Loading" section in the design-system README, and `docs/renderer/routing.md`
("Pending").

- **A page's loading state is the page.** Its `Page` (with its title), its header and toolbar,
  its frame (the column, the rail or pills by `usePageSize()`, the centred Home column) are drawn
  for real. Only what is read is replaced. Controls that need nothing read (views, Filter,
  Display, tabs, New note, the composer) are the real ones.
- **Rows come from the row's component.** Each row type exports its skeleton on its own grid:
  `TaskRowSkeleton`, a `ListRowSkeleton` for notes, projects and the trash, `BoardColumnSkeleton`,
  a `PropertyRow` skeleton, `HomeRow` and `IntegrationRow` skeletons. A page never lays out bars
  of its own, so a change to the row's grid changes its skeleton too.
- **One per route.** Every workspace route sets a `pendingComponent` built that way, so the router
  never falls back to a generic one. A change of view or filter keeps the header and loads in the
  list (S2).
- **Sheets draw from what's there** (the list's row), and fall back to the one shared
  `SheetBodySkeleton`.
- **Its own count.** Draw as many placeholder rows as the count says, when it's known (subtasks,
  a group's size), and none for an empty one.
- **Still under reduced motion.** No pulse (S13).
- **Checked:** each page has a `Screens/<Page>/Loading` story beside its loaded one. An e2e check
  holds the page's reads (as this review did) and compares the header's and first row's boxes
  loading and loaded.

### R2. When to toast, and how a toast reads

For `Toast.md` and the README's "Feedback".

- **Toast what you can't see:** a change that went somewhere else (the trash, the clipboard, a
  file, another app, another page), a failure (always), or a change that can be undone and whose
  row left the view. **Say nothing** when the page shows the change: a row appears or changes, a
  pill updates, or the page you're taken to is the thing made.
- **The title is what happened,** in the past tense, one line, sentence case, with no name:
  "Moved to trash", "Copied as Markdown", "Deleted forever". **The description is which one**
  (the name, or "3 tasks"), or for a failure why and what to do. A failure's title is
  "Couldn't <verb> <thing>"; "Something went wrong" only when nothing else is known.
- **No** "successfully", exclamation marks or "Oops".
- **Tone:** neutral by default; amber `warning` when part of it didn't happen; red `error` when it
  failed (T4).
- **One action at most:** Undo with its key for what can be undone, Retry or Try again for a
  failure that can be retried, Open for something made or restored elsewhere.
- **Time:** 5s, or 8s with Undo or for an error (T8). A state that lasts is shown on the page, not
  in a toast that never closes (T9).

### R3. A dialog checklist

For `Dialog.md` and `ConfirmDialog.md`, and the README's "Dialogs".

1. **Is it needed?** Confirm only what can't be undone, or a choice that changes what happens
   (which events, keep or remove). Something reversible happens at once, with Undo. Something the
   user is already doing, such as opening a workspace that's already added, just happens.
2. **The title** is a question naming the thing, with the name in curly quotes: "Delete
   “Standup”?".
3. **The body** says what happens to it and to what links to it, from real counts. Say only what
   applies (D3).
4. **"This can't be undone."** goes through `irreversible`, and only when it's true.
5. **The buttons:** a `default` Cancel, then one action. `primary` when nothing is lost (it takes
   ↵), or the tinted `destructive` when something is (no ↵). The action repeats the words of what
   opened it ("Delete forever").
6. **Sentence case,** the app's voice (CLAUDE.md, "Voice").
7. **Built on `ConfirmDialog`** (choices and items as its children) and opened with
   `useModals().open`. No hand-made footers.
8. **A setting that silences a confirmation** says exactly which ones it covers (D5).

---

## Next

After triage, the fixes go as stacked pull requests on this one:

1. Skeletons: S1, S2 and the route pending pages, split by page if large.
2. Row skeletons and sheets: S3–S7, S15.
3. Calendar, Home and Settings: S8–S12, S14.
4. Dialogs: D1–D10.
5. Toasts: T1–T11, and the rules into the guides.

Each lands with its stories and guides. A changed behaviour (Undo, a dialog removed, a route's
pending page) lands with its tests, `docs/renderer/routing.md` where pending changes, and the user
docs where they quote a dialog's or toast's words.
