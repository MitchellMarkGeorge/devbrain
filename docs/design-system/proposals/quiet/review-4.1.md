# Quiet 4.1: side by side

Step 4.1 of the [implementation plan](implementation-plan.md) ("Phase 4"): each page of the built
app against its proposal story, to find what still differs. This is a findings report only. Nothing
is fixed here: the user triages which findings to fix, and the fixes come as stacked pull requests
afterwards.

**How it was captured.** The built app (`npm run build`) over the showcase workspace
(`scripts/setup_showcase_workspace.mts`), driven as `e2e/screenshots/website.screens.ts` drives it,
at 1440×1024 and 960×640, in dark and light, at 1x. The clock is set to 10:40 on a weekday of the
showcase week. The proposal stories (**Proposals/Quiet/…**) and the screen stories (`Screens/*`) were
taken from a static Storybook build at the same widths.

Each `pair-*.png` under [`review/`](review/) puts the app on the left and the proposal story on the
right, at half size. The other images are close-ups at full size. 63 pairs and 17 close-ups are
committed; the rest of the about 180 captures repeat what these show.

**What the showcase can't show, and how it was worked around:**

- **Integrations.** The showcase connects none. The review's run added two to the seeded database:
  a Google Calendar account that is signed out, with one calendar, and a Linear account with one
  synced task (`ENG-124`). The app's network was cut off, so nothing reached a provider. The
  Linear row's "Paused until 10:40 AM" comes from that set-up (a retry time that stops it syncing),
  not from the app.
- **Trash.** Two tasks and a note were moved to the trash through the UI. "Trashed 8h ago" and
  "Last opened 8 hours ago" come from the pinned clock.
- **Empty states.** A second, empty workspace ("Side project").
- **Not covered**, as the showcase has no data for them: Join (no meeting has a link), the
  sidebar's meeting card, all-day events, a synced project, Google events, a dragged card,
  Completed folded, and Search's failed state. The 960 light captures cover only onboarding and the
  trash; the dark 960 captures and the light 1440 captures cover the rest.

**Note for 4.6: Motion animations don't run in the website captures.** `website.screens.ts` pins
the clock with `clock.setFixedTime`, which freezes the clock Motion animates by. Anything that
animates in, such as the selection bar, a sheet or a popover's entrance, stays at its first
frame. The review's first run showed no selection bar on any page because of this. Installing the
clock and resuming it (`clock.install({ time })`, then `clock.resume()`) keeps the moment and lets
time run. The website captures retaken in 4.6 should do the same.

## Summary

| Group                                      | Count |
| ------------------------------------------ | ----- |
| Bugs                                       | 12    |
| Drift (no recorded decision)               | 16    |
| Stale proposal stories                     | 10    |
| Decisions made but not written in pages.md | 7     |
| Across pages                               | 8     |

**The top issues:**

1. **The sidebar's sync line is cut off ("Sync fai…") on every page,** and it says a red "Sync
   failed" for an account that Settings calls an amber "Signed out" (B1, B2).
2. **The sheet cuts the task's title to one line** (B4). The rail and the sheet also draw the
   same "Scheduled" value differently (B5).
3. **A trashed task's page offers "Add a description…" and "+ Add subtask"** while it is read-only
   (B6).
4. **The Tasks page opens on a flat list**, and a project's Tasks tab does too; the proposal groups
   them by status (D1). Grouped by project, every row still repeats its project (D2).
5. **The rail turns to pills at a page width of 940px, not about 1,000px.** In a 960px window the
   task page and the project page keep a squeezed rail, where the proposal's narrow stories show
   pills (D10).
6. **On an integration's page, Settings' sidebar marks no page as current** (B3).

## Page by page

Each difference gives what differs, its captures, and whether a recorded decision explains it.
"pages.md N" is a line of [pages.md](pages.md). Where a decision is recorded somewhere else (the
design-system [README](../../README.md), a component guide, a commit), that place is named, and
the decision is listed under [Decided, not in pages.md](#decided-not-in-pagesmd).

### The sidebar (every page)

![Sidebar sync line beside Settings' status for the same account](review/sidebar-sync-line.png)

- **"Sync failed" is cut to "Sync fai…"** beside its Retry button, at every width. The footer row
  is Trash, Settings, Help, then the line (sidebar.md, "Changed in 3.11"). `Screens/States`, "sync
  failed", shows the same cut, so it isn't the data. → **B1**
- **A signed-out account reads as a failure:** the sidebar draws red "Sync failed" with Retry,
  while Settings › Integrations draws the same account as amber "Signed out" with Reconnect.
  `sync-state.ts` maps `needs_reauth` to `error`. → **B2**
- The figures (Focus 12, Calendar 11:00 AM), Favorites, Recents and the footer match sidebar.md.
  New stays in the title bar (sidebar.md, item 4, "Not built"). Explained.

### Home

![Home, app and proposal](review/pair-home--1440-dark.png)

![Home, light](review/pair-home--1440-light.png)

- **The summary sentence wraps to leave one word alone** ("…and 1 task is / overdue.") at some
  lengths. The light capture, a minute later, fits on one line. `Screens/Home` shows the same wrap
  ("2 tasks are / overdue."). → **B7** (close-up:
  [home-summary-wrap](review/home-summary-wrap.png))
- **A meeting's span is "2:00 PM – 3:30 PM"; the calendar writes the same span "2:00 – 3:30 PM".**
  → **X1** ([time-span-format](review/time-span-format.png))
- The countdown "In 20m" is amber, not in the title colour (pages.md 219–221). Explained by the
  design-system README, Home, "Meetings" (commit 53b2bdc).
- The section is "Meetings" and its rows don't select. The tasks section is "Due today", and its
  rows don't select either (pages.md 222–223 says "checkboxes included"). Explained by the
  design-system README, Home, "Meetings" and "Tasks" (commits 6e3ff21, b16d823). Tomorrow's first
  meeting is dimmed under today's (README, "Meetings").
- The composer's priority pill shows the default priority ("Low") where the proposal says
  "Priority". The tip reads "Type a day, like "tomorrow"…" (commit 4a1d97e: the composer reads a
  date and a time only). The composer is taller (commit 422cb64, "more room inside"). Explained by
  commits. The "Low" pill is drift, since an unset value elsewhere names its property: **D15**.
- First run ([pair](review/pair-empty-home--1440-dark.png)) matches.
- 960 ([pair](review/pair-home--960-dark.png)) matches the compact story.

### Tasks (list)

![Tasks, the default list](review/pair-tasks-list--1440-dark.png)

- **The page opens on a flat list,** and on "All" the first time; the proposal opens on Open,
  grouped by status under bands. The settings default is `tasks.defaultView: 'list'`. → **D1**
- Grouped (Display › Group by) draws the bands as proposed
  ([pair](review/pair-tasks-grouped--1440-dark.png)). **Grouped by project, every row keeps its
  project pill**, though its band already names the project; the board leaves the status out
  under its column (pages.md 44), and a project's Tasks tab leaves the project out (pages.md 296).
  → **D2** ([grouped-rows-keep-pill](review/grouped-rows-keep-pill.png))
- Selection and the bar match ([pair](review/pair-tasks-selected--1440-dark.png)).
- **The pickers open on their name ("Priority", "Status") with no search,** and the current value
  shows a check in place of its key. The proposal's pickers open with a search ("Change status…")
  and keep the key beside the check (pages.md 175–179). → **D3**
  ([picker-head](review/picker-head.png), [pair](review/pair-tasks-picker--1440-light.png))
- A project pill draws a folder in the project's colour; the proposal's draws a dot. The folder is
  `EntityPill`'s glyph, used on every page. See **X2** for where a dot remains.

### Tasks (board)

![Board, app and proposal](review/pair-board--1440-dark.png)

- **Every card draws its priority,** low and medium too; the proposal draws it only when high
  (pages.md 43). → **D4** ([board-card-priority](review/board-card-priority.png))
- The toolbar says "Display", not "Board". Explained by pages.md 29–31.
- On Open, the board has no Completed column; the proposal's Open board has one. Open lists open
  tasks, so the column is empty by definition. → **D5** (record it)
- **A long column cuts its last card off flat under the pinned "+ Add task"** (the card's date is
  half hidden), with no fade or edge. → **B11**
- Selection matches ([pair](review/pair-board-selected--1440-dark.png)).
- A task open: the sheet docks, the board keeps its columns
  ([pair](review/pair-board-sheet--1440-dark.png)). See [Sheets](#sheets) for the sheet itself.

### Focus

![Focus, app and proposal](review/pair-focus--1440-dark.png)

- Matches: the period views with their days, the four bands with the "+" on In progress and To do
  (pages.md 726–727), Overdue's days, Completed folded, the parent pill on a subtask.
- Two selected ([pair](review/pair-focus-selected--1440-light.png)) and nothing in focus
  ([pair](review/pair-empty-focus--1440-light.png)) match.
- At 960 the days are hidden. Explained by pages.md 606.

### The task page

![Task page, app and proposal](review/pair-task-page--1440-dark.png)

- The rail is a plain column of named groups (Properties, Linked) with pill values, not a card of
  rows. Explained by pages.md 301–304 (the project page's decision, which names "the task page's
  plain column of named groups") and 432–434.
- No project pill above the title. Explained by pages.md 379–380 ("as on the task page, nothing
  sits above a title").
- **The rail's "Scheduled" pill is cut ("Tue, Dec 15, 12:30 PM…") and drops its "+1";** the
  sheet's draws the same value whole, with "+1". → **B5**
  ([rail-vs-sheet-scheduled](review/rail-vs-sheet-scheduled.png))
- **The first subtask row is drawn highlighted at rest,** with the pointer away from it. It may be
  the list's keyboard row, but nothing on the page has focus. → **B12**, to confirm
  ([task-page-subtask-at-rest](review/task-page-subtask-at-rest.png))
- Changing the status: see **D3** ([pair](review/pair-task-page-status--1440-dark.png)).
- A synced task ([pair](review/pair-task-page-synced--1440-light.png)): the Linear group in the
  rail, as the project page's decision describes (pages.md 305–308).
- **At 960 the rail stays** ([pair](review/pair-task-page--960-dark.png)): the page is 944px wide,
  over `page-wide` (940px), so it isn't narrow. pages.md 172 says "under 1,000px", and the narrow
  story at 960 shows pills. → **D10**

### Calendar

![Calendar week, app and proposal](review/pair-calendar-week--1440-dark.png)

- No time in the gutter for now, and no hour steps aside. Explained by pages.md 83–85. **But
  pages.md 94–96 still says "its time in red in the gutter (the hour's label steps aside…)"**, and
  the proposal story draws "9:45". → **S1**
- Task blocks on the control surface, lines at 10% in light, deeper event tints. Explained by
  pages.md 86–91.
- The card's item is lifted, not ringed. Explained by pages.md 109–112. The stories still ring it.
  → **S1**
- **An event's card** ([event-card](review/event-card.png),
  [pair](review/pair-calendar-event-card--1440-dark.png)): no invitees (explained, pages.md 119–120).
  **Its header has a red trash icon at rest**, where the proposal has ⤢. The trash is explained
  ("the card's trash stays the quick way", pages.md 440); its red at rest is not: red is for
  overdue, today and now. → **D8**
- **A task's card** ([pair](review/pair-calendar-task-card--1440-dark.png)) matches.
- **To schedule** ([to-schedule](review/to-schedule.png),
  [pair](review/pair-calendar-to-schedule--1440-dark.png)): compact cards (explained, pages.md
  91–93) and a "Later" group (pages.md 127–131).
  - **No "To schedule 9" heading:** the popover starts at its search.
  - **A "Due date" grouping menu,** which pages.md doesn't mention.
  - The project as a coloured dot, where every other page draws a folder (**X2**).
  - These three are **D9**.
  - **A card's second line cuts both its parent and its note** ("↳ Ship proration for mid-…",
    "Prorati…"). → **B9**
- The month's popover and the view's menu match
  ([month](review/pair-calendar-month-popover--1440-dark.png),
  [menu](review/pair-calendar-view-menu--1440-dark.png)).
- An event open: see [Sheets](#sheets). With a sheet open, the header keeps "To schedule 9" and
  "Filter" in words; the proposal's, beside its sheet, shows icons. The week still fits. Not a
  finding.

### Projects

![Projects, app and proposal](review/pair-projects-list--1440-dark.png)

- No count on the views, no "+" on the bands. Explained by pages.md 261–264.
- **On Active, every row repeats the "Active" pill.** The view has already said it, as a band
  does (pages.md 252–253). → **D12** ([projects-active-pill](review/projects-active-pill.png))
- Selection matches ([pair](review/pair-projects-selected--1440-dark.png)). Cards match, and don't
  select (pages.md 267; [pair](review/pair-projects-cards--1440-dark.png)).
- None yet ([pair](review/pair-empty-projects--1440-dark.png)): "No active projects", where the
  proposal says "No projects yet" (**D13**). New project shows no key (explained, pages.md
  265–266).

### A project's page

![Project overview, app and proposal](review/pair-project-overview--1440-dark.png)

- The quiet rail, the tile above the name, the description, then Up next, Notes and Mentioned in.
  Explained by pages.md 301–324 (option A). The proposal's **Project, overview** stories (a rail of
  cards with Progress, Notes and a split bar) are superseded. → **S4**
- **Up next's rows are about 44px tall; the Notes rows under them are 36px.** pages.md 316 says
  "as Home's compact rows". → **B8** ([project-up-next-rows](review/project-up-next-rows.png))
- **The Tasks tab is flat,** completed tasks mixed in, not by status (pages.md 296). It has the
  same cause as **D1** ([pair](review/pair-project-tasks--1440-dark.png)).
- The Notes tab matches ([pair](review/pair-project-notes--1440-light.png)).
- At 960 the rail stays (**D10**; [pair](review/pair-project-overview--960-dark.png)).

### Notes

![Notes, app and proposal](review/pair-notes-list--1440-dark.png)

- New note is a default button with no key. Explained by pages.md 351–352. The preview gives way
  first (pages.md 353–354).
- Selection ([pair](review/pair-notes-selected--1440-dark.png)), cards
  ([pair](review/pair-notes-cards--1440-dark.png)) and none yet
  ([pair](review/pair-empty-notes--1440-dark.png)) match their decisions.

### A note's page

![Note page, its tasks open](review/pair-note-page-tasks--1440-dark.png)

- The pills in one row under the title with the project first, "1/4" as the progress pill, "1
  mention", no word count, New alone in the tasks popover, and the popover at 380px. Explained by
  pages.md 379–393. The proposal's **Note** stories (project above the title, "214 words",
  "Mentioned in 4", Link and New) are superseded. → **S5**
- The page itself ([pair](review/pair-note-page--1440-dark.png)) matches.

### Sheets

- **The task sheet cuts its title to one line** ("Ship proration for mid-cycle plan …"); the page
  wraps it. The sheet is where the title is edited in place (pages.md 412). → **B4**
  ([sheet-title-truncated](review/sheet-title-truncated.png))
- Header "Task" with no glyph, "…", ⤢ and ×; one plain list; "+ Add". Explained by pages.md
  523–530.
- **An event's sheet** ([event-sheet](review/event-sheet.png),
  [pair](review/pair-calendar-event-sheet--1440-dark.png)):
  - **"Repeats: Does not repeat" is a row,** though a sheet lists only what's set, with "+ Add"
    for the rest (pages.md 434–436, decision 2 at 524). → **D6**
  - **"UTC" follows the time pills.** The proposal shows no zone. If it is there because the
    event's zone may differ from the system's, it should show only then. → **D7**
- **An event's note** ([event-note-sheet](review/event-note-sheet.png),
  [pair](review/pair-calendar-note-sheet--1440-dark.png)): **the event shows twice:** the meeting's
  card under the title (pages.md 457–459), then the event again as a link pill under it. → **B10**
- **In a compact window the sheet floats over a dimmed page;** the proposal floats it with its
  shadow over the page as it was (pages.md 494–495). → **D11**
  ([pair](review/pair-board-sheet--960-dark.png))
- A trashed item opened from Trash opens its page, not a sheet (Trash is a list page and opens
  pages). Its page has Delete forever and Restore in the title bar and "Trashed 8h ago" under the
  title, as decided. **But it still offers "Add a description…" and an empty Subtasks section with
  "+ Add subtask",** while it is read-only and a task's empty sections are left out (pages.md
  438, 443). → **B6** ([trashed-task-page](review/trashed-task-page.png))

### Settings

![Preferences, app and proposal](review/pair-settings-preferences--1440-dark.png)

- Preferences, General, the start page's menu, Tasks, Calendar, Data & storage match
  ([general](review/pair-settings-general--1440-dark.png),
  [menu](review/pair-settings-preferences-menu--1440-dark.png)). Launch at login isn't in the app,
  and the folder's path wraps (commit 543f67d).

### Integrations

![Integrations, app and proposal](review/pair-integrations--1440-dark.png)

- The index matches: one row per integration, grouped, "Signed out" with Reconnect, GitHub "Coming
  later", All and Connected, the search
  ([connected](review/pair-integrations-connected--1440-light.png),
  [search](review/pair-integrations-search--1440-light.png)).
- None connected ([pair](review/pair-empty-integrations--1440-dark.png)): **Connect is a default
  button**, not a word in the accent (pages.md 565–566). Explained by commit 8f837b2 and
  `IntegrationRow.md`.
- **A provider's page** ([Google](review/pair-integration-google--1440-dark.png),
  [Linear](review/pair-integration-linear--1440-dark.png)):
  - **Settings' sidebar marks no page as current;** the proposal keeps Integrations current.
    → **B3**
  - The signed-out notice is on amber's tint, as proposed. In light the tint reads salmon
    ([notice-amber-light](review/notice-amber-light.png)), which is for 4.2's contrast pass.
  - The API-key notice on Linear's page is neutral. Explained by `IntegrationNotice.md`
    (`tone="info"`).
  - Google's page adds a "What comes in" group (Events), as Linear's has. A calendar row has no
    event count, and Linear's account line no "38 tasks, 4 projects". → **D14** (record it, or add
    the counts)

### Search

![Search, results](review/pair-search-results--1440-dark.png)

- Matches: results, nothing typed, nothing found
  ([at rest](review/pair-search-at-rest--1440-dark.png),
  [none](review/pair-search-none--1440-light.png)), "stays as it is" (pages.md 728–729). Scopes
  with nothing found show "0" where the proposal's story has none at zero. Not a finding.

### Trash

![Trash, two selected](review/pair-trash-selected--1440-dark.png)

- Matches: the kinds as views, Empty trash, the rows, Restore and Delete on a hovered row, the bar
  with Restore and Delete forever, the confirmation
  ([pair](review/pair-trash-confirm--1440-dark.png)), empty
  ([pair](review/pair-empty-trash--1440-light.png)).
- At 1440 the "Moved to trash" toast lands beside the selection bar at the window's foot, about
  24px apart. Not a finding at this size; worth a look in 4.3 with a longer toast.

### Onboarding

![Welcome, app and proposal](review/pair-onboarding-welcome--1440-dark.png)

- Welcome, first run, Create workspace and the compact window match
  ([first run](review/pair-onboarding-first-run--1440-dark.png),
  [create](review/pair-onboarding-create--1440-light.png),
  [960](review/pair-onboarding-welcome--960-dark.png)).

## What's left

### Bugs

| #   | Where              | What                                                                                                                          |
| --- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| B1  | Sidebar, all pages | "Sync failed" cut to "Sync fai…" beside Retry.                                                                                |
| B2  | Sidebar ↔ Settings | A signed-out account: red "Sync failed" in the sidebar, amber "Signed out" in Settings. One state, two colours and two words. |
| B3  | Settings sidebar   | No current page on an integration's page.                                                                                     |
| B4  | Task sheet         | The title is cut to one line.                                                                                                 |
| B5  | Task page ↔ sheet  | "Scheduled" cut and its "+1" lost in the rail; whole in the sheet.                                                            |
| B6  | Trashed task page  | "Add a description…" and "+ Add subtask" on a read-only item; an empty section shown.                                         |
| B7  | Home               | The summary sentence can leave one word alone on its second line (`text-wrap: balance` would fix it).                         |
| B8  | Project overview   | Up next's rows are taller than the Notes rows under them.                                                                     |
| B9  | To schedule        | A card's second line cuts its parent and its note both.                                                                       |
| B10 | Event note sheet   | The event is shown twice: the meeting card and a link pill.                                                                   |
| B11 | Board              | A long column cuts its last card off flat under "+ Add task".                                                                 |
| B12 | Task page          | The first subtask row is highlighted at rest (to confirm: it may be the list's keyboard row, drawn without focus).            |

### Drift

Each has the way I'd go.

| #   | Where                | What differs                                                                           | Which way                                                                                           |
| --- | -------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| D1  | Tasks, project Tasks | Opens flat (and on All the first time); the proposal opens on Open, grouped by status. | Default to Open, grouped by status (`tasks.defaultView: 'group'`), as every proposal story draws.   |
| D2  | Tasks, grouped       | Grouped by project, rows keep their project pill.                                      | Leave the band's property out of its rows, as the board and the project's tab do.                   |
| D3  | Every picker         | Opens on its name with no search; the current value's key gives way to the check.      | Record it for the short pickers (status, priority); keep the key beside the check, as proposed.     |
| D4  | Board                | Priority on every card.                                                                | Only when high, as proposed: a card has less room than a row.                                       |
| D5  | Board                | No Completed column on Open.                                                           | Record it: Open lists open tasks.                                                                   |
| D6  | Event sheet          | "Repeats: Does not repeat" row.                                                        | Leave it out unless the event repeats; "+ Add" offers it.                                           |
| D7  | Event sheet          | "UTC" after the time.                                                                  | Show the zone only when it differs from the system's.                                               |
| D8  | Event card           | Red trash icon at rest.                                                                | Neutral at rest, red on hover, as the destructive buttons are.                                      |
| D9  | To schedule          | No "To schedule n" heading; a "Due date" grouping; the project as a dot.               | Record the grouping; draw the project as everywhere else (**X2**); the heading is optional.         |
| D10 | Task, project pages  | The rail turns to pills under 940px of page, not about 1,000px.                        | Record 940px (`page-wide`) in pages.md 172 and 292; check the 944px layout reads well, or raise it. |
| D11 | Sheets, compact      | A floating sheet dims the page.                                                        | Record it: the floating sheet acts as a dialog there.                                               |
| D12 | Projects             | Active repeats "Active" on each row.                                                   | Leave the status pill out when the view names one status.                                           |
| D13 | Projects, empty      | "No active projects" where the proposal says "No projects yet".                        | "No projects yet" when there are none at all; "No active projects" when only the view is empty.     |
| D14 | Integration pages    | "What comes in" on Google's page; no event or task counts.                             | Record the group; add the counts when core has them.                                                |
| D15 | Home composer        | The priority pill shows "Low" (the default) where the proposal says "Priority".        | Record it: the pill shows the value the task gets.                                                  |
| D16 | Calendar header      | With a sheet open, the header keeps its words.                                         | Record it: the week keeps its seven days, so nothing needs the room.                                |

### Stale proposal stories

Stories that a decision now contradicts. Update them, or note them, before 4.6 deletes them.

| #   | Story                                                  | Contradicted by                                                                                                                                   |
| --- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | **Calendar:** week, event card, task card, To schedule | Now's time in the gutter and a ringed item (pages.md 83–85, 109–112). **pages.md 94–96 still says the time is in the gutter:** fix that text too. |
| S2  | **Calendar — an event's hover card**                   | The click card replaces it (pages.md 119–122).                                                                                                    |
| S3  | **Task page** (all)                                    | The rail as a card of rows and the project pill above the title (pages.md 301–304, 379–380).                                                      |
| S4  | **Projects:** Project overview, narrow, just made      | The quiet rail and option A's sections (pages.md 301–324). **Project overview A** is the reference.                                               |
| S5  | **Notes:** Note, Note (light), Note, its tasks open    | Pills in one row, no word count, "4 mentions", New alone (pages.md 379–386).                                                                      |
| S6  | **Notes (dark, light, selected)**                      | "New note C" as a ghost button (pages.md 351–352).                                                                                                |
| S7  | **Projects (dark, light)**                             | "Active 3": no count on the views (pages.md 261).                                                                                                 |
| S8  | **Board (dark, light)**                                | "Board" on the Display button (pages.md 29–31).                                                                                                   |
| S9  | **Home**, **Home, no meetings**                        | Task rows with checkboxes, the countdown in the title colour (README, Home; pages.md 222 is stale too).                                           |
| S10 | **Settings: Integrations, none yet**                   | "Connect" in the accent (commit 8f837b2, `IntegrationRow.md`; pages.md 565–566 is stale too).                                                     |

The `Screens/*` stories agree with the app, except **Screens/Home**: its title bar reads "Search
or jump to…" where the app shows the page's title.

### Decided, not in pages.md

Decisions the code follows that pages.md doesn't record, or contradicts. Each should be added
under its page's "Decided".

1. **Home's meeting rows don't select** (README, Home, "Meetings"). The plan still lists this
   under "Decisions still open".
2. **Home's tasks section is "Due today", and its rows don't select** (README, Home, "Tasks";
   commits b16d823, 6e3ff21). pages.md 222 says "checkboxes included".
3. **Home's countdown is amber within the hour** (README, "Meetings"; commit 53b2bdc). pages.md
   220 says "in the title colour".
4. **The composer reads a date and a time only**, and its tip says so (commit 4a1d97e).
5. **An info notice is neutral** (`IntegrationNotice.md`, `tone="info"`); a warning keeps amber.
6. **Connect is a default button** (commit 8f837b2). pages.md 565 says "in the accent".
7. **Now has no time in the gutter.** It is recorded at pages.md 83–85 but contradicted at 94–96.

### Across pages

| #   | What                                                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X1  | **Time spans:** Home writes "2:00 PM – 3:30 PM"; the calendar's blocks and the event card write "2:00 – 3:30 PM" and "3:00 PM – 4:00 PM". One format for a span, from one helper.                                                 |
| X2  | **A project's mark:** a folder in its colour in rows, cards, pills and sheets; a coloured dot in To schedule's cards. Pick the folder everywhere.                                                                                 |
| X3  | **Pickers:** status and priority open on their name with no search; Filter's values and To schedule search. The proposal opens every picker with a search (**D3**).                                                               |
| X4  | **Keys in empty states:** "New task C" shows its key; New project and New note show none (decided for those two, pages.md 265, 351). Show it on all or on none.                                                                   |
| X5  | **One state, two words:** a signed-out account is "Sync failed" in red in the sidebar and "Signed out" in amber in Settings (**B2**).                                                                                             |
| X6  | **A group's property repeated on its rows:** Projects on Active (**D12**) and Tasks grouped by project (**D2**). The board and a project's Tasks tab already leave it out.                                                        |
| X7  | **Red at rest:** the event card's trash, and the trashed page's "Trashed" glyph, are red before anything is pointed at; elsewhere red marks overdue, today and now, and a destructive action turns red on hover or in its dialog. |
| X8  | **Rail and pills:** the task page and the project page switch at the same width (`page-wide`, 940px), so they agree with each other; both disagree with pages.md's "about 1,000px" (**D10**).                                     |

Page headers agree: every list page starts with its views or its one action (New note), ends with
Filter and Display (Empty trash on Trash), and has no page title. Empty states sit at the same
height on every list page, with the same drawing, title, line and button.
