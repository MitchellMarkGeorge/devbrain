# Quiet: pages

The pages of the "Quiet" direction (see the [audit](../../audit-2026-12.md) and the
[building blocks](building-blocks.md)), each built from the Tasks page's frame (the canvas and the
lifted panel, the sidebar, the title bar) and the building blocks, with no part of its own that
the blocks don't already have. Stories under **Proposals/Quiet**: **Tasks**, **Board**, **Calendar**, **Task
page**, **Home**, **Projects**, **Notes**. The window and sidebar are shared (`QuietFrame.tsx`);
so are the task row and its group (`QuietRows.tsx`), and notes and projects as rows and cards
(`QuietEntities.tsx`). **Focus**, **Search**, **Trash** and **Onboarding** (step 3.10) came after
phase 2, so their stories are built from the real components in `src/renderer/components` instead,
as are **Sheets**'.

How things move: [motion](motion.md). The icons: [icons](icons.md). How this ships: the [implementation plan](implementation-plan.md).

## Tasks

The foundation; see the audit's findings and **Proposals/Quiet/Tasks**.

## Board

| Today (Screens/Tasks, Tasks board) | Proposed, dark      | Proposed, light                  |
| ---------------------------------- | ------------------- | -------------------------------- |
| ![Today](board-before.png)         | ![Board](board.png) | ![Board, light](board-light.png) |

The Tasks page's third layout (Display › Board), drawn from Linear's board (columns as faint lanes,
cards lifted on them, hidden columns folded away) and Plane's and Todoist's quiet "+ New" row closing
each column.

- **The header is the Tasks page's:** the views, Filter, and Display naming the layout ("Board").
  As built (3.1), the button keeps the word "Display" on the board too: its popover holds more than
  the layout, and every list page uses the same label.
- **A column is a lane:** a faint step off the panel (white 2.5% in dark, neutral-900 3.5% in light),
  12px corners, holding its cards. Its header gives the status's glyph and name and the count, with
  "+" and "…" at the end; "+ Add task" closes it as a ghost row, not a dashed slot. Lanes share the
  width between 272px and 340px each, as on any board: they don't stretch across a wide window, and
  below 272px the board scrolls sideways.
- **A card is the task row folded into a rectangle,** lifted off its lane the same way in both
  themes: a fill a step above the lane and a soft drop shadow. In dark its edge is its own and only
  just there (white 2.5%, not the pills' 7%, which on a card this size reads as an outline), so the
  fill and the shadow do the lifting, as in light; 10px corners.
  - The title first (up to three lines).
  - The same pills as the row: the key, the subtasks, the link, the project.
  - Priority, only when high, and the date (red overdue, the today colour today).
  - It leaves out its status: the column says it, as a row under a group leaves out its group.
- **Every card selects,** as every row does: the checkbox at its top right on hover, on every card
  once any is selected. A selected card takes the accent's tint and edge, and the selection bar
  floats over the board (**Board, two selected**).
- **Dragging a card** (**Board, dragging a card**): the card in the hand, tilted 1.5° and lifted on
  the floating shadow; its own place a faint copy; the column under it tinted in the accent, with a
  chip saying where it lands ("Moves to In progress, by due date"). The column's order is the page's
  sort, so the chip names it rather than offering a place among the cards.
- **Completed folds** to a 44px strip (its glyph, count and name upright) from its "…", or by
  default, so the open columns get the room. A card dropped on the strip completes the task
  (**Board, Completed folded**).
- **An empty column** says so ("No tasks in progress.") and keeps "+ Add task".
- **A task open** docks its sheet beside the board, its card ringed; the columns keep their width and
  the board scrolls sideways (**Board, a task open**).

| Two selected                    | Dragging (light)                             | Completed folded            |
| ------------------------------- | -------------------------------------------- | --------------------------- |
| ![Selected](board-selected.png) | ![Dragging, light](board-dragging-light.png) | ![Folded](board-folded.png) |

| A task open                   | A compact window              | An empty column (light)   |
| ----------------------------- | ----------------------------- | ------------------------- |
| ![Task open](board-sheet.png) | ![Compact](board-compact.png) | ![Empty](board-empty.png) |

## Calendar (week)

| Today (Screens/Calendar, Week — tasks due) | Proposed, dark                       | Proposed, light                             |
| ------------------------------------------ | ------------------------------------ | ------------------------------------------- |
| ![Today](calendar-before.png)              | ![Calendar, dark](calendar-week.png) | ![Calendar, light](calendar-week-light.png) |

- **The week has the whole page.** No right panel: what it held moves into the header.
- **The header** is the Tasks page's views-and-controls row. At its start, the month (15px
  semibold) as a button whose popover is the month (Monday first, the week on a band, today's red
  chip), then the stepper (‹, Today, ›). At its end, **To schedule n**, Filter and the view. The view is a button with
  its menu ("Week ⌄": Day D, Week W, Month M, then Go to today T), not a segmented control: the
  keys are how it's mostly changed, and the menu keeps the header quiet (**Calendar — the view's
  menu**). No New: the title bar's New makes an event too.
- **The grid** draws its structure faintly: hour lines and a line at each day's start at
  `foreground` 5%, weekends a shade quieter (2%). Hours are 48px; the gutter's labels are 11px in
  the secondary grey.
- **Decided after 3.4 (the user):** the gutter shows the hours alone, as a calendar's does. Now
  is the red line across today; its time isn't written in the gutter, and no hour's label steps
  aside for it. The grid's lines are `foreground` at 10% in light (5% vanished on white), 5% in
  dark. Time scheduled for a task is drawn on the control surface, as its pill in the all-day row
  is, but laid over the panel so it is opaque where items overlap. Tried and dropped, to come back
  to later: a grey tint (dull beside events), the project's colour, hatching, a status rail, and
  one task colour chosen in Settings. The Filter shows each calendar's colour beside its name.
  Events are tinted deeper in dark (`event-tint-amount`, 28%; 16% in light), where 16% toward
  near-black sank blue, indigo and pink into one navy; titles stay `foreground-strong`. "To schedule" draws its tasks as compact cards (the board card's edge
  and drop on `overlay-card`, the title on up to two lines, the key and what tells a task apart on
  one line under it), not the board's own cards, which are twice as tall.
- **Today and now stay red,** as the app draws them: today's number on a red chip in the day's
  header (a white number on `now-indicator`, 4.8:1), now as a 2px red line across today with a dot
  at its start, and its time in red in the gutter (the hour's label steps aside when they'd touch).
  Every date picker's today takes the same red chip.
- **An event** is its calendar's colour as a soft tint (16% over the panel) with the colour's 3px
  bar at its start, 6px corners and no outline: the title (12px medium) and, when there's room,
  its time; a meeting's camera after the time. A short event shows its title alone. Pointed at,
  the tint deepens (24%) and its hover card opens beside it (**Calendar — an event's hover
  card**).
- **Overlaps:** events that start together share the width; one that starts 15 minutes or more
  into another cascades over it (indented 40%, on top), so the first keeps its width, as calendars
  draw a meeting dropped into another.
- **The all-day row is part of the grid:** the days' columns run through it (the line at each
  day's start, the weekend's shade), with spanning events as tinted bars on top, then each day's
  tasks due as pills (the control surface, with their status), done ones in the secondary grey.
- **Clicking an event or a task opens its card** beside it, and the event or task is lifted off
  the grid (`shadow-lift`, up 1px) rather than ringed: the card floats above the page and its item
  rises with it. Tried: a ring (the item's colour, a task's in the accent), a solid fill and dimming
  the rest. Nothing docks, so nothing moves. Most clicks are a
  look, so a card is enough for most of them.
  - **An event's card:** the title, when and how soon ("In 1h 44m"), whether it repeats; who, the
    calendar, its task and its last note; Join, and Open ↵ (or ⤢) for the full sheet.
  - **A task's card:** its status and title; its status, due date and time scheduled; its key,
    project, priority and the times blocked for it; Mark done, Schedule, and Open ↵.
  - Esc or a click elsewhere closes it.
  - **As built (3.4):** an event's card leaves out who is invited, as core's events have no
    attendees (adding them is a sync and data change of its own). The click card replaces the
    hover card the proposal also drew: it holds the hover card's content plus actions, so both
    would show the same thing twice.
- **To schedule** opens a popover listing every open task without a time, by when it's due
  (**Overdue** in red, **Today**, **This week**, **No date**), with a search. A row shows its
  status, title, key and due date, and a grip on hover. Drag it onto the week to give it a time
  (the popover steps aside while you drag); click it for its card. "All tasks ↗" goes to Tasks.
  - **As built (3.4):** it reads the panel's queries (open tasks overdue, due within a week or in
    progress, with no time from today on), so **No date** holds the tasks in progress with no due
    date. While a later week is shown, what is due by its end is listed too, under a fifth group,
    **Later**, after This week. It shows in the week and day views only, as the month has no
    hours to drop on.
- **Open** on a card docks the item's sheet beside the week, as on any page. The week narrows only
  when you ask for the full item, never on a click.
- Up next and the day's agenda live on Home, not here.
- **An event's sheet:** its calendar as a pill and the sheet's actions (Open in Google Calendar,
  More, Close); the title and when; the properties as rows (Repeats, Calendar, People, Meeting,
  Task); Join; then its notes (the last one, and "New note for today").

| An event's card                        | An event's card (light)                             | A task's card                        |
| -------------------------------------- | --------------------------------------------------- | ------------------------------------ |
| ![Event card](calendar-event-card.png) | ![Event card, light](calendar-event-card-light.png) | ![Task card](calendar-task-card.png) |

| To schedule                              | To schedule (light)                                   | The month                        |
| ---------------------------------------- | ----------------------------------------------------- | -------------------------------- |
| ![To schedule](calendar-to-schedule.png) | ![To schedule, light](calendar-to-schedule-light.png) | ![The month](calendar-month.png) |

| An event open                        | The view's menu                            |
| ------------------------------------ | ------------------------------------------ |
| ![An event open](calendar-event.png) | ![The view's menu](calendar-view-menu.png) |

### How the calendar got here

Today the panel disappears when a sheet opens, and the week reflows twice. Other calendars avoid
this in three ways: a column that always holds the selection (Rise, Motion); a card beside the
event, with the full view one step further (Microsoft Teams, Front, Amie, Superhuman); and a
"to plan" list the user opens from the header (Todoist's Plan, Asana's No date, Jira's Unscheduled
work). Two combinations were drawn first: the agenda kept in a column, and a full-width week with a
docked tray. The design above combines them: the full-width week, cards for events and tasks, and
"To schedule" as a popover, so nothing docks unless you open an item.

## Task page

| Today (Screens/TaskDetail, Task detail) | Proposed, dark                    | Proposed, light                          |
| --------------------------------------- | --------------------------------- | ---------------------------------------- |
| ![Today](task-page-before.png)          | ![Task page, dark](task-page.png) | ![Task page, light](task-page-light.png) |

- **Two columns, centred together:** the content (at most 680px) and a 272px rail, 48px apart,
  the rail keeping to the top as the content scrolls. Today's page is one column with the
  properties as a row of pills under the title, which wraps ("7 mentions" alone on a second line).
- **Where the rail doesn't fit, it is a pill row** (**Task page, a narrow window**). The page
  measures itself (a container query, so a docked sheet counts as much as the window): under
  1,000px, the width the column and the rail need, the rail's properties become pills under the
  title (status, priority, the dates as one pill, the event, "+ Link"), each opening the same
  picker, and the Linear card's actions move to the source pill's menu.
- **How a property is edited:** its value is a button. Pointed at, it takes the hover fill and a
  chevron at its end; clicking it, or its key where a task is focused (S status, P priority, D
  dates, M project), opens that property's picker under it, the same picker the task's row and its
  menu open: a search first, the current value checked, each choice's key (**Task page, changing
  the status**). The start and due dates open one range picker for both, the current range on its
  band and how long it is in its foot (**changing the dates**). A change is saved as it's made;
  Esc closes the picker. The title and description are edited in place, as today.
- **The rail holds the properties as the sheet does:** a card (a rectangle with the field's fill
  and edge, it holds rows) with a name in the secondary grey and a value that opens its picker,
  an empty one inviting ("Add link"). The page and the sheet read alike. For a synced task a second
  card says where it comes from (Linear's mark, the key, its status there and when it last synced)
  with Open in Linear and Detach.
- **The content:** the project and the source as pills over the title (28px semibold, tracked
  in); the description as running text (14px on 22px); then the sections, each a 13px medium
  heading with its count: **Subtasks** as compact 32px rows with their source pills and dates and
  an "Add subtask" row at the end, **Task note** as a card, **Mentioned in** as rows saying where
  and when.
- **The title bar** keeps the page's title in its search field and the star and "…" at its end,
  as ghost icon buttons.

| A narrow window                 | Changing the status             | Changing the dates, light     |
| ------------------------------- | ------------------------------- | ----------------------------- |
| ![Narrow](task-page-narrow.png) | ![Status](task-page-status.png) | ![Dates](task-page-dates.png) |

### Next steps (Phase 4, proposal)

A synced task with nothing of DevBrain's on it ends after its description. The quiet sections hide
while they are empty, and a Linear task has no local subtasks, so the page offers no next step.
Linking a task to your notes, your time and what it came out of is what DevBrain is for, and a
synced task is where you'd most want to. Stories: **Proposals/Quiet/Task page, next steps**, built
from the real components.

**Today**, from the built app over the showcase workspace, as the 4.1 review took it (one task made
a Linear one in the seeded database; nothing syncs):

| A synced task, wide (dark)                           | The same, light                                              | A narrow window                                      |
| ---------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------- |
| ![Today, synced](task-page-4-before-synced-dark.png) | ![Today, synced, light](task-page-4-before-synced-light.png) | ![Today, narrow](task-page-4-before-narrow-dark.png) |
| **Its sheet, beside the board (light)**              | **A local task with its sections empty (light)**             |                                                      |
| ![Today, sheet](task-page-4-before-sheet-light.png)  | ![Today, local](task-page-4-before-local-light.png)          |                                                      |

What's wrong, besides the empty column:

- **Priority is missing for a synced task whose issue has none.** `useTaskPills` draws a synced
  task's priority only when it isn't `TaskPriority.NONE`, which only sync sets (Linear's "No
  priority"). A local task always has one, so this is synced tasks only (and a detached copy of
  one, where "+ Add" offers Priority instead).
- **The pill rows drop a synced task's start date.** On a narrow page a synced task's dates are its
  due date alone (`dates = due`); the rail and the sheet show Start.
- **"+ Add" ends the rail, under the Linear group,** though what it adds are the task's properties
  and links.
- **The rail's values start at three x's.** A pill's glyph is 8px into its cell and its words 26px;
  a read-only value (`PropertyValue`: a synced status, priority, date) has them at 4px and 22px;
  "2d ago", which has no glyph, starts at 10px; the key's `SourcePill` at 6px and 24px.

**Proposed:**

| A synced task, nothing added                                | The same, light (the first line pointed at)          |
| ----------------------------------------------------------- | ---------------------------------------------------- |
| ![Synced](task-page-4-synced-empty-dark.png)                | ![Synced, light](task-page-4-synced-empty-light.png) |
| **After writing a task note and scheduling time**           | **A narrow window**                                  |
| ![A note and time added](task-page-4-synced-added-dark.png) | ![Narrow](task-page-4-synced-narrow-dark.png)        |
| **A local task, its sections empty (light)**                | **The sheet**                                        |
| ![Local](task-page-4-local-empty-light.png)                 | ![Sheet](task-page-4-sheet-synced-dark.png)          |

- **Next steps under the description:** one quiet line for each thing the task can still have,
  in this order:
  1. **Write a task note…** (creates the task's note and opens it, as "+ Add" → Task note does
     today). First: writing is the main thing you do with a task in DevBrain, and the note lands
     right there, in the column.
  2. **Link a note or event…** (opens the link picker, `TaskLinkPicker`, on the line). Then: tie it
     to what exists.
  3. **Schedule time…** (opens the Schedule time dialog). Last: find it time once you know what it
     is.
- **How they look:** each a row of the list it follows, drawn as "+ Add subtask" is
  (`TaskComposerTrigger`'s metrics: 36px, the glyph in a 24px slot 8px in, the words 40px in), with
  its own glyph (Notes, LinkTo, Scheduled; the "+" stays the sign of adding a row to a list). The
  words are in `muted-foreground`, as an action that's a button (decided); the glyph in the
  placeholder grey. Pointed at, the row takes the hover fill and the words lift. The block sits a
  section's 32px under what's above it, with no heading: they invite, they aren't a section.
- **Once done, a line goes, and its result shows where it always has:** the task note as the Task
  note section, in the line's place (its `TaskNoteRow`); the link as the rail's Linked group (the
  pills when narrow); the time as the rail's Scheduled row, whose pill schedules more. The lines
  left keep their order. With all three done, there are none.
- **Which tasks have which:** a synced task, all three (they're DevBrain's, not Linear's). A local
  task, all three too, after its Subtasks, so the two pages read alike. A local subtask has no "Link
  a note or event…", as core gives it its parent's links (`canLinkTask`). A task in the trash has
  none, as its "+ Add" has nothing (its description's placeholder is left as it is: B6).
- **"+ Add" ends Properties,** under its rows (in the sheet, under the list, as now), and offers only
  what the rail draws and the lines don't: Due date, Start date, Project, Parent task, Pull request.
  Priority goes (it always shows), as do Schedule time, Event or note and Task note (the lines offer
  them). A synced task has none of these, so it has no "+ Add". The page's "…" menu keeps every
  item, as the complete list.
- **Priority always shows:** a synced task with none reads "No priority" (Linear's word), a
  `PropertyValue` with the empty priority glyph, in the rail, the pills and the sheet.
- **Every value starts on one line:** a `PropertyValue` sits where a pill's contents do (8px in), a
  value with no glyph starts where the others' words do (26px), and a key's `SourcePill` takes the
  pills' 8px. **The rail, today and proposed** draws a line at the glyphs and one at the words.

| The rail, today, proposed, and the Linear option (dark) | Light                                      |
| ------------------------------------------------------- | ------------------------------------------ |
| ![Rail](task-page-4-rail-dark.png)                      | ![Rail, light](task-page-4-rail-light.png) |

**The Linear group (optional, for a decision):** core syncs the issue's key and URL, its status and
priority in Linear's words, and when it last synced (`ExternalRef`); nothing else reaches the
renderer. The status in Linear's words is already the Status row ("In Progress"), so repeating it
in the group would say it twice. What's left to add is an **"Open in Linear"** action ending the
group (the third column above). The key's pill already opens the issue, and the "…" menu has Open
in Linear, so I'd leave the group as it is: a third way to the same place is filler.

**In the sheet:** the same lines, after the description and before the sections, as the sheet is
the page in one column. Its "+ Add" follows the rail's.

**Building it (Part B), stacked:**

1. **The rail:** priority always (rail, pills, sheet), a synced task's start date in the pills, "+
   Add" at the end of Properties, the values on one line. Changes `PropertyRow` (`PropertyValue`,
   `PropertyGroup`) and `SourcePill`, with their stories and guides.
2. **Next steps:** a `NextStep` row in `components/detail` (story, guide), a `TaskNextSteps` section
   in `features/tasks` used by `TaskPage` and `TaskSheet`, "+ Add" offering what's left; routing
   tests that each line opens its picker or makes the note, on the page and in the sheet.
3. **The Linear group,** only if wanted.

## Home

| Today (Screens/Home/Home) | Proposed, dark    | Proposed, light                |
| ------------------------- | ----------------- | ------------------------------ |
| ![Today](home-before.png) | ![Home](home.png) | ![Home, light](home-light.png) |

Home is the one page with a voice, and keeps it: everything else in the direction is quiet so that
this page can be the one that isn't.

- **Centred, as today:** the logomark, the greeting (36px), and the summary sentence (15px), its
  counts and names a step brighter and "2 are overdue" in the date's red.
- **The time of day's light at its full strength**, behind the whole page, as today.
- **The composer** keeps today's anatomy, drawn with the building blocks: what to add (Task, Note,
  Event) as the Tasks page's views; "What needs doing?" at 15px; the new item's properties as
  pills that open their pickers (No project, Today, Priority); and **Add task** (↵), the page's one
  primary button. It is a panel of glass over the light (the panel's colour at 72%, blurred), a
  rectangle with 14px corners, and the tip sits centred under it.
- **Home keeps its one section** (what comes up soonest), built from the other pages' parts: a
  section's name and count with a ghost link to its page ("Calendar →", "All tasks →"), its rows,
  and "1 more meeting today" under them.
  - **Meetings:** the time, the calendar's colour as a short bar, the title, when ("in 12 min" in
    the title colour for the next one, else its span), and Join (a default button: Add task is
    the primary) on the next meeting only.
  - **Tasks:** the Tasks page's rows, checkboxes included; only the link pill is left out, so the
    title keeps its room in the narrower column (**Home, no meetings**).
  - **Recent notes:** the Notes page's cards, three across (**Home, a free day**, light).
  - **Get started:** a row per step, the provider's tile, its line, one default button
    (**Home, first run**).
- **The footer**, centred: "Press ⌘K to search.", and only while one needs it, "Google Calendar
  paused" with a ghost Reconnect.

| Today's tasks            | A free day (light)             | First run                        |
| ------------------------ | ------------------------------ | -------------------------------- |
| ![Tasks](home-tasks.png) | ![Free day](home-free-day.png) | ![First run](home-first-run.png) |

## Projects

| Today (Screens/Lists, Projects list) | Proposed, dark            | Proposed, light                        |
| ------------------------------------ | ------------------------- | -------------------------------------- |
| ![Today](projects-before.png)        | ![Projects](projects.png) | ![Projects, light](projects-light.png) |

- **The Tasks page's list.** The header is its views and controls: the status filter as views in
  plain words (Active, Not started, On hold, Completed, All; Active by default, with its count),
  Filter and Display at the end. No breadcrumb and no "Status: Active" chip: the title bar names
  the page and the current view is on the control surface.
- **Rows** are 36px, inset, no dividers: the folder in the project's colour, the name, a "Linear"
  source pill for a synced project (where a synced task's key sits), the status pill, progress
  as the subtask count's ring and a percent (the 120px bar goes: a ring says the same in 14px),
  and the due date, red once it has passed.
- **Every row selects**, as a task's does: a checkbox in a strip before the folder, shown on the
  row pointed at, and on every row once any is selected; selected rows join into one block on the
  accent's tint, and the selection bar floats over the list with the projects' actions (Status S,
  Due D, Favorite F) (**Projects, two selected**).
- **All groups by status** under the Tasks page's bands, and a row then leaves its status pill
  out, as a task under a project's band leaves out its project. The grouping is the default, not
  forced: Display › Group by › None lists All flat, each row with its pill (the user, 3.5).
- **Cards** (Display › Cards) are rectangles with the field's fill and edge: folder and name, two
  lines of the description, then the status pill and progress (**Projects as cards**).
- **None yet:** the `box` illustration, a line, and New project (C).

**Decided (3.5):**

- **No count on the views.** Active shows no count, as the Tasks page's views show none (and there is
  no count of projects to read).
- **No "+" on the status bands.** Create project takes no starting status, so a band can't file one
  in its status.
- **No page-local C.** C stays the app's New task; New project is in the title bar's New (and the
  empty state's button, which shows no key).
- **Cards don't select;** only rows do, as the proposal's cards story shows.

## Project page

| Today (Screens/Projects, Overview) | Proposed, dark               | Proposed, light                           |
| ---------------------------------- | ---------------------------- | ----------------------------------------- |
| ![Today](project-page-before.png)  | ![Project](project-page.png) | ![Project, light](project-page-light.png) |

- **Laid out as a task's page:** the project as a document in the centred column, a rail of cards
  beside it. A page that shows one thing reads the same whether it's a task or a project.
- **The tabs** (Overview, Tasks, Notes, with counts) are the Tasks page's views at the top of the
  page, not a tab bar with its own line: the current one on the control surface. The tab's own
  actions sit at the row's end (Filter and Display on Tasks, New note on Notes).
- **The column is the project's description**, and nothing else: the source pill, the project's
  tile (its folder in its colour on a 14% tint of it) with the title, then the description in the
  editor (what it's for, "Done when", decisions, what's out of scope). Its tasks are in the Tasks
  tab and its figures in the rail, so the page reads as the document it is.
- **The rail:**
  - **Properties:** status, start, due and colour, each a value button that opens its picker, as
    on a task's page.
  - **Progress:** the percent (24px), "3 of 12 done", a bar of the statuses in their colours, then
    a row each (Completed, In progress, Not started), and "2 overdue" in the date's red, each
    opening the Tasks tab filtered.
  - **Notes:** the three edited last, and "All notes →".
  - **Synced from Linear:** as a synced task's card.
- **Narrow** (under about 1,000px of page): the rail's properties and progress become pills under
  the title, as on a task's page (**Project, overview in a narrow window**).
- **Just made:** each empty part says what goes there ("Add a description…", "Add date", "No tasks
  yet.", "No notes yet.") (**Project, just made**).
- **The Tasks tab** is the Tasks page's list, by status, each row without its project; **the Notes
  tab** is the Notes page's rows, without their project.

**Decided (3.5, the user):**

- **Laid out as the task page is now:** a content column and a rail where the page is wide, pill
  rows under the name where it's narrow, switching on the page's own width (`usePageSize()`,
  `data-page-size`), not the window's. The rail is the task page's plain column of named groups,
  not the cards drawn above.
- **A quiet rail: only what's needed.** One Properties list (status, start, due, Progress, and
  Overdue only when some tasks are), then for a synced project the task page's Linear group (the
  project, opening it in Linear, and when it last synced, or that edits stay in DevBrain once
  detached). Progress is a
  property like the rest, drawn as a project's row and card draw it: the ring and "3 of 12 · 25%",
  opening the Tasks tab; with no tasks, "No tasks" in the empty value's grey, and Move tasks here
  in "+ Add". No big figure and no bar split by status: red marks only the overdue tasks, and the
  split by status is the Tasks tab's. Everything else has a home of its own and is left out: the
  colour is the tile's, the notes are the Notes tab's, and the time left is the due date's tone.
- **The column (option A of Proposals/Quiet/Project overview):** the tile above the name, the
  description, then the task page's sections: **Up next** (the open tasks, in progress first, three
  at most, as Home's compact rows, counting them all), **Notes** (the three edited last, as the
  Notes page's rows) and **Mentioned in**. Up next and Notes link to their tabs; a section with
  nothing is left out, and with none the description reaches the page's foot. What mentions it is
  this section, not a pill under the name.
- **Narrow:** the same pills: status, the dates as one range, progress and the overdue tasks, then
  "+ Add"; the second line is where it comes from and what mentions it.
- **The tabs** (3.5's second step): the views at the top, in plain words, with no counts; Filter
  and Display end the row on Tasks, New note on Notes. The Tasks tab holds every task (it has no
  views of its own); the Notes tab draws the Notes page's rows.

| Narrow                             | Just made                          | Tasks tab                   |
| ---------------------------------- | ---------------------------------- | --------------------------- |
| ![Narrow](project-page-narrow.png) | ![Just made](project-page-new.png) | ![Tasks](project-tasks.png) |

## Notes

| Today (Screens/Lists, Notes list) | Proposed, dark      | Proposed, light                  |
| --------------------------------- | ------------------- | -------------------------------- |
| ![Today](notes-before.png)        | ![Notes](notes.png) | ![Notes, light](notes-light.png) |

- **The Tasks page's list**, grouped by when each note was last edited: Today, Yesterday, This
  week, Earlier. A group by date has no "+" on its band (a note isn't added to "Yesterday").
- **The header:** New note (C) as a ghost button at its start, Filter and Display at its end.
  Notes have no views.
- **Rows** are one 36px line, not 48px with an excerpt under the title: the file glyph, the title,
  then its preview on the same line in the secondary grey, which gives way first as the window
  narrows; the link (a task, by its status, or an event, by its calendar's colour) and project as
  pills; when it was edited.
- **Every row selects**, as on every list: the checkbox strip, the joined tint, and the selection
  bar with the notes' actions (Move M, Favorite F, Trash ⌘⌫) (**Notes, two selected**).
- **Cards** (Display › Cards): title, three lines of the note, its link or project, when.
- **None yet:** the `pages` illustration, a line, and New note (C).

### Decided (3.6)

- **New note is a default button** (the control surface), not a ghost, and shows no key, in the
  header or the empty state. (Its key is N, not C: C is New task everywhere.)
- **A row's preview takes at most half the room after its glyph** and gives way first, so the title
  stays whole and the pills keep space before them (`ListRow`'s excerpt).
- **The selection bar has no "…":** Move, Favorite and Trash are all on it, as on Trash's bar.
- **Display can turn the groups off** (Group by › None); the cards are one grid, ungrouped. Each
  group is sorted by the page's sort.
- **Type is a filter,** in the Filter menu with the others, not a chip of its own: notes have no
  views.

## Note page

| Today (Screens/Notes, Note editor) | Proposed, dark         | Proposed, light                     |
| ---------------------------------- | ---------------------- | ----------------------------------- |
| ![Today](note-page-before.png)     | ![Note](note-page.png) | ![Note, light](note-page-light.png) |

- **The document alone in its column** (680px): a note has nothing to set but what it links to,
  so it has no rail. Its project as a pill above the title; the title (28px); "Edited yesterday ·
  214 words"; then what it links to as pills: the task or event it belongs to, its tasks ("3 tasks
  · 2 in progress", with a ring), "Mentioned in 4", and "+ Link".
- **A pill opens a popover under it.** The tasks pill's lists the tasks with their keys and due
  dates, with Link and New in its head (**Note, its tasks open**).
- **The text** is the editor's, unchanged: the panel and tokens around it are all that move.

![The tasks popover](note-page-tasks.png)

### Decided (3.6, the note page)

- **The pills are one row under the title, the project first** (or "+ Add to project"), not a pill
  above the title: as on the task page, nothing sits above a title.
- **Its tasks are the progress pill** a task row's subtasks have: the ring, then "1/3" (done of
  all), opening the popover.
- **What mentions it keeps its words,** "4 mentions", which reads more clearly than "Mentioned in 4".
- **No word count:** "Edited yesterday" alone.
- **The tasks popover's head has New alone:** an existing task is linked from "+ Link", so the
  popover doesn't offer the same thing twice.
- **"+ Link"** offers New task linked to this note, Link existing task ›, then Link to › (Change
  link › once it has one) for the event or task the note itself belongs to. A note with no tasks
  has no tasks pill: "+ Link" is how its first one is made or linked.
- **The note's sheet draws the page's pills,** "4 mentions" among them, in place of a folded
  "Mentioned in" section, so the page and the sheet read alike.
- **The tasks popover's rows show a synced task's key** (`LinkedTaskRow`), so the popover is 380px
  (`pill-popover-width`), as is every pill's list.

## Sheets

| Today (Screens/Sheets, task)             | Proposed, dark             | Proposed, light                         |
| ---------------------------------------- | -------------------------- | --------------------------------------- |
| ![Today](sheets-before-task.png)         | ![Task](sheets-task.png)   | ![Task, light](sheets-task-light.png)   |
| ![Today, event](sheets-before-event.png) | ![Event](sheets-event.png) | ![Event, light](sheets-event-light.png) |

Stories: **Proposals/Quiet/Sheets**, built from the real components. Compare with
**Screens/Sheets**, the sheets today.

### What a sheet is for now

The pages around the sheets changed under them. The calendar's click now opens a **card**, so the
quick look is the card's; the task and note pages were rebuilt with a rail, quiet sections and
pills. A sheet is no longer the glance: it is where you **work on an item without leaving the
page** you're on (the board you're sorting, the week you're planning, the note you're writing).

- **Over the card,** the sheet adds everything you'd change or read at length: the title edited in
  place, every property with its picker, the description in the editor, the subtasks and the
  event's tasks (adding from their foot), the note, what mentions it. The card answers "what is
  this, and when?" and offers two or three actions; the sheet is the item.
- **How close to the page: the page, in one column.** The same parts, in the same order, from the
  same components: the head, then the task page's rail's rows and pills as one plain list (only
  what's set, "+ Add" at the foot, a synced task's key as a row), then the description, then
  the page's quiet sections (`tone="quiet"`). The rail moves above the content because the sheet is
  380px; the title is 20px, not 28px. A note's sheet is its page's head and pills over its text.
  Nothing in a sheet is drawn differently from its page, so one guide describes both.
- **What it leaves to the page (⤢, open in full):** the room. A long description or note reads
  better at 680px, and mentions past the first three ("Show n more") are the page's. No action is
  only the page's: the page's "…" menu is the sheet's "…", and the star is its first item, "Add to
  favorites".
- **How the three kinds stay alike:**
  - **Header:** the kind's name ("Task", "Note", "Event", with no glyph: the user, Part B; an event's note keeps
    "‹ Event"), then the item's actions, then ×. An item with a page has ⤢ and "…"; an event has
    "…" (and, synced, Open in Google Calendar where ⤢ would be). A trashed item has Delete forever
    and Restore there, as its page's title bar does.
  - **Head:** the title, then at most one quiet line: a subtask's parent, a note's "Edited 2h ago",
    a meeting's countdown with Join, or "Trashed 3m ago" (`TrashedStatus`).
  - **Properties:** the rail's rows as one plain list, no group labels (`PropertyList`,
    `PropertyField` with the pills), for an event
    too (Date, Time, Repeats, Calendar, Location, Meeting); read-only values as `PropertyValue`
    words; "+ Add" for what's unset. A note's are its pills.
  - **Sections:** the page's quiet ones, each adding from its foot (`TaskComposerTrigger`). A task's
    empty sections are left out and "+ Add" offers them, as on its page. An event has no page, so
    its Note and Tasks always show and invite ("Add a note", "+ Add task").
  - **No footer.** Delete event moves into the event's "…" (the card's trash stays the quick way),
    as a task's and a note's Move to trash are in theirs. The event note's "Type / for blocks ·
    Notes save as you type" goes, as the note page has neither.
  - **Empty and gone:** a trashed item is shown as its page shows it (read-only, Restore in the
    header), never "deleted or moved to the trash" (the note sheet's today); only an item deleted for
    good says so, in one line: "This task was deleted."

### Each kind

- **Task** (**Task**): title; Properties (status, priority, dates, project, the time scheduled),
  Linked (the event or note, the pull request); "+ Add"; the description; Subtasks with "+ Add
  subtask"; Task note as the page's row; Mentioned in, three rows. **Synced** (**Task, synced from
  Linear**): its key first among the properties ("Linear ENG-124", opening the issue), Linear's
  values as words, the project and link still pills, and "Synced 3 min ago". The key is said once,
  there, not as a pill under the title; its subtask rows leave theirs out, so their titles keep the
  room at 380px.
- **Note** (**Note**): the title, "Edited 2h ago", the page's pills (project first, the tasks'
  progress pill, "4 mentions", "+ Link"), the text. **An event's note** (**Note of an event**):
  "‹ Event", then the meeting in a `SheetCard` under the head (its countdown amber within the hour,
  Join a default button).
- **Event** (**Event, recurring with a meeting link**): the title on its calendar's bar; under it how
  soon ("In 18m", amber within the hour) and, with a meeting link, Join as a default button at the
  line's end, so the sheet's main action is where the eye starts. Then the rows (Date, Time as two
  pills, Repeats, Calendar, Meeting, "+ Add" for Location), the description, **Note**, **Tasks**
  (renamed from "Event note" and "Linked tasks": the sheet already says it's the event's) with what
  the meeting before left open, and Mentioned in. **From Google Calendar** (**Event, from Google
  Calendar**): the same rows as words, and its Note and Tasks, which are DevBrain's.
- **A trashed item** (**Trashed item**): "Trashed 3m ago" under the title, the rest read-only,
  Delete forever and Restore in the header. A trashed note is the same.

| Synced from Linear (light)         | A trashed task                 | A note (light)                 |
| ---------------------------------- | ------------------------------ | ------------------------------ |
| ![Synced](sheets-synced-light.png) | ![Trashed](sheets-trashed.png) | ![Note](sheets-note-light.png) |

| An event's note                      | From Google Calendar (light)       |
| ------------------------------------ | ---------------------------------- |
| ![Event note](sheets-event-note.png) | ![Google](sheets-google-light.png) |

**As built (Part B):** the note sheet in the app, an event's note opened from the calendar (the
built app over the showcase workspace, as the website's captures are taken).

| Dark                                          | Light                                           | Its "…" menu (light)                        |
| --------------------------------------------- | ----------------------------------------------- | ------------------------------------------- |
| ![Note sheet, dark](sheets-note-app-dark.png) | ![Note sheet, light](sheets-note-app-light.png) | ![Its menu](sheets-note-app-menu-light.png) |

### Beside the page

The page never jumps: a sheet docks beside it in the shell's column, and the page narrows.

- **Beside the Tasks board** (**Beside the Tasks board**): the columns keep their width and the board
  scrolls sideways. The card whose sheet is open is **lifted** (`shadow-lift`, up 1px), as the
  calendar lifts its clicked item: today the board doesn't mark it at all.
- **Beside the calendar** (**Beside the calendar**): opened from a card (Open, ↵, a double-click),
  the week narrows with its seven days kept, and the event stays lifted.
- **A medium window** keeps the sheet docked; **a compact one** (under 1,080px) floats it over the
  page, as today (**…, a compact window**).
- Where sheets open is unchanged: the Tasks board (and a project's Tasks tab in board layout, both
  `TasksView`; the list opens the task's page), the calendar after a card's Open, and the note page
  for a task made from the note (each route's `sheetParam`). No new place opens one. The routing, `useSheet`, `EntitySheet` and `loadSheet` stay as they are.

| Beside the board           | Beside the board (light)                |
| -------------------------- | --------------------------------------- |
| ![Board](sheets-board.png) | ![Board, light](sheets-board-light.png) |

| Beside the calendar              | Beside the calendar (light)                   | A compact window (light)             |
| -------------------------------- | --------------------------------------------- | ------------------------------------ |
| ![Calendar](sheets-calendar.png) | ![Calendar, light](sheets-calendar-light.png) | ![Compact](sheets-compact-light.png) |

### What changes in the components (Part B)

- `SheetHeader`: an `actions` slot before × and the kind's glyph; `SheetFooter` is no longer used
  by a sheet (kept or removed with its guide).
- `TaskSheet` draws the rail's rows as one list (`useTaskPills`, as `TaskRail` does, without its
  groups; the synced task's key a row) and the page's `TaskDetailMenu` in "…", with Add to
  favorites first (as the event's and note's "…"); `TaskPropertyList`, used only by the sheet, goes.
- `TaskList`: a way to leave the key out of its rows (a sheet's Subtasks). `EventSheet` moves from `DetailRow`/`ReadOnlyRow` to `PropertyList`;
  `DetailRow` goes once nothing uses it.
- `BoardCard`: a `lifted` state for the card whose sheet is open.
- `NoteSheet`: a trashed note shown read-only, as its page; the event note's footer goes.
- Guides: `Sheet.md`, `PropertyRow.md`, `BoardCard.md`, `DetailRow.md`.

### Decided (the user, on the proposal)

1. **No group labels in a sheet:** the properties are one plain list (the rail keeps its groups).
2. **Only what's set,** with "+ Add", in place of the inviting "Add start date" rows.
3. **The star is in "…"**, its first item ("Add to favorites"), not in the header
   (**Task, its "…" menu**; **Event, its "…" menu**).
4. **Delete event is in "…"**, and the sheet has no footer.
5. **A synced task's key is a property row** ("Linear ENG-124"); a sheet's subtask rows leave
   their keys out.
6. **No glyph in the header** (the user, on Part B): the panel's name alone, for every kind.

| The task's "…" menu                | The event's "…" menu (light)               |
| ---------------------------------- | ------------------------------------------ |
| ![Task menu](sheets-task-menu.png) | ![Event menu](sheets-event-menu-light.png) |

## Settings

| Today (Screens/Settings, Preferences) | Proposed, dark                           | Proposed, light                                       |
| ------------------------------------- | ---------------------------------------- | ----------------------------------------------------- |
| ![Today](settings-before.png)         | ![Preferences](settings-preferences.png) | ![Preferences, light](settings-preferences-light.png) |

- **Settings' own sidebar** takes the app's, drawn as the app's: Back to app where the workspace
  sits, then **Current workspace** (General, Integrations, Import & export) and **All workspaces**
  (Preferences, Tasks, Calendar, Data & storage), the current one on the sidebar's fill. The title
  bar reads "Settings · Preferences".
- **A section's page** is a 640px column: its title (24px) and what it covers, then its groups.
- **A group** is its name in the secondary grey, then a card (a rectangle: it holds its rows, with
  the field's fill and edge, 12px corners), its rows split by hairlines inset from its sides.
- **A row** is 56px: its label, a line on what it does, and its control at the end:
  - a switch for on and off;
  - a segmented control for two or three short choices (12 hour / 24 hour, Sunday / Monday,
    List / Grouped / Board);
  - a select for more: the default button with its value and a chevron, opening a menu with the
    current choice checked (**Preferences, the start page's menu**);
  - a field for text, swatches for a colour, a default button for an action (Show in Finder), the
    danger button for one that can't be undone, its label red too.
- **The theme** is the one row with a picture: three small windows (Dark, Light, System), drawn in
  each theme's canvas and panel, the current one ringed in the accent.
- **Integrations** has two levels, as Linear's settings and Todoist's calendars do: an index of
  integrations, and a page for each.
  - **The index lists each integration once**, connected or not: no "Connected" list beside an
    "Add an account" list that repeats it. A row is 60px: the provider's tile, its name, and one
    line (whose it is once connected, "mitchell@surveymonkey.com" or "2 accounts · Acme,
    Personal"; what it brings before). At its end, how it's doing: a dot and a few words (green
    "Synced 3 min ago", amber "Signed out", grey "Off"), or "Connect" in the accent before it's
    connected, then a chevron, as every row opens the integration's page. Only a row that needs
    you carries a button (**Reconnect**, the page's one primary); one still to come says "Coming
    later" and opens nothing.
  - **It stays short as integrations are added.** All and Connected (the Tasks page's views, with
    the count) narrow it to the ones in use, and a search field to a name. The rows are always in
    groups by what they bring in (Calendars, Issues & tasks, Code, Messages), so each new
    integration has a place to go and the page reads the same with three as with thirty (**Integrations, with many more**, which is illustrative, and **searching**).
  - **An integration's page** (**› Google Calendar**, **› Linear**): "‹ Integrations" back to the
    index, then the tile (44px), the name (24px) and what it does. When an account needs you, a
    notice on amber's tint says what happened and what stays, with Reconnect. Then:
    - **Accounts:** a row each, its initial in a circle, its name and how it signs in, its status,
      and a "…" menu (Sync now, Update key…, Turn off, Disconnect…); then "+ Add another account".
      Several accounts of one provider (work and personal) live here, not as rows of the index.
    - What it brings in: Google's **Calendars** (each with its colour as a short bar, its name,
      "Primary" on the first, how many events, its switch) and **In DevBrain** (show tasks on the
      calendar); Linear's **What comes in** (tasks, with their projects).

| General                          | Integrations                               | The start page's menu      |
| -------------------------------- | ------------------------------------------ | -------------------------- |
| ![General](settings-general.png) | ![Integrations](settings-integrations.png) | ![Menu](settings-menu.png) |

| Connected only (light)                            | With many more                          | Searching (light)                           |
| ------------------------------------------------- | --------------------------------------- | ------------------------------------------- |
| ![Connected](settings-integrations-connected.png) | ![Many](settings-integrations-many.png) | ![Search](settings-integrations-search.png) |

| Google Calendar, signed out             | Google Calendar (light)                              | Linear, two accounts           |
| --------------------------------------- | ---------------------------------------------------- | ------------------------------ |
| ![Google](settings-google-calendar.png) | ![Google, light](settings-google-calendar-light.png) | ![Linear](settings-linear.png) |

## Focus

| Today (Screens/Tasks/Focus, Focus) | Proposed, dark      | Proposed, light                  |
| ---------------------------------- | ------------------- | -------------------------------- |
| ![Today](focus-before.png)         | ![Focus](focus.png) | ![Focus, light](focus-light.png) |

Focus is the Tasks page narrowed to a period, so it is the Tasks page's list: its header, its bands
and its rows.

- **The header:** the period as views in plain words (Next 7 days, Next 14 days, This week; the
  Focus period setting's by default, and it leaves the URL when it is), its days beside them in the
  secondary grey ("Jun 22 – 28", hidden in a compact window), then Filter and Display. The views
  are the period where the Tasks page's are which tasks, so the Period chip goes.
- **Grouped by Focus** (its own grouping, and its default): In progress, To do, Overdue and
  Completed as the Tasks page's neutral bands, the colour on the glyph alone (In progress's status,
  Overdue's alert in red, To do and Completed neutral). In progress and To do keep their "+";
  Overdue says the days it reaches back over ("Jun 15 – 21").
- **Completed is folded** by default, and opens from its chevron (**Focus, Completed open**).
- **Every row selects,** as on Tasks: the checkbox strip, the joined tint, and the selection bar
  floating over the page with Status S, Priority P, Due D and Move M (**Focus, two selected**).
- **Grouped any other way** (Display › Grouping: project, status, priority, due date), the same
  bands, and **Board** is the Tasks page's board (**Focus, grouped by
  project**).
- **Nothing in focus:** a drawing of its own, `focus` (new in `EmptyIllustration`): Focus's
  target, the sidebar's icon, lying on the stack of sheets, its bullseye dashed as nothing is in it;
  then "No open task is due or scheduled in the next 7 days.", and New task (C).

What the proposal doesn't show, and keeps as today: a group's "Show more" and subtasks as a tree.

| Two selected (light)                  | Completed open                    | Grouped by project                  |
| ------------------------------------- | --------------------------------- | ----------------------------------- |
| ![Selected](focus-selected-light.png) | ![Completed](focus-completed.png) | ![By project](focus-by-project.png) |

| Nothing in focus (light)        | A compact window              |
| ------------------------------- | ----------------------------- |
| ![Empty](focus-empty-light.png) | ![Compact](focus-compact.png) |

## Search

| Today (Screens/Search, results) | Proposed, dark         | Proposed, light                     |
| ------------------------------- | ---------------------- | ----------------------------------- |
| ![Today](search-before.png)     | ![Results](search.png) | ![Results, light](search-light.png) |

Search stays as it is: the ⌘K palette (building blocks, "Command palette") at its size today,
drawn here in the window over a page, in every state the search dialog has. Only its buttons' case
changes.

- **The search first,** with no box, then the scopes as plain words (All, Tasks, Notes, Projects,
  Events) with their counts once something is typed; Tab and ⇧Tab move between them.
- **Results by kind** under 12px labels with their counts: 36px rows with the item's glyph (a
  status, a note, a project's folder in its colour, an event's bar), the title with the match
  semibold in the title colour, a synced task's key, a note's or project's matching words on a
  second line, and an event's day at the end. The first is highlighted.
- **Nothing typed** (**Search, nothing typed**): Recent, what was opened last, then Go to, each page
  with its keys (G H, G F, …).
- **Nothing found:** the `search` drawing, what to try, then New task "oauth3" and New note as
  buttons (**Search, nothing found**). **Failed:** the failure's icon in its tile, and Retry.
- **The foot:** ↑↓ Navigate, ↵ Open, Tab Change filter.

| Nothing typed                  | Nothing found (light)                      | Failed                       |
| ------------------------------ | ------------------------------------------ | ---------------------------- |
| ![At rest](search-at-rest.png) | ![No results](search-no-results-light.png) | ![Failed](search-failed.png) |

## Trash

| Today (Screens/Trash, Trash) | Proposed, dark      | Proposed, light                  |
| ---------------------------- | ------------------- | -------------------------------- |
| ![Today](trash-before.png)   | ![Trash](trash.png) | ![Trash, light](trash-light.png) |

- **The Tasks page's list.** The header is the kinds as views in plain words (All, Projects, Tasks,
  Notes), and Empty trash at the end. Today's Sort goes: it offers one order, Date trashed.
- **Rows** are the 36px rows every list shares: the item's glyph (a task's status, a project's
  folder in its colour, a note), the title, a note's first line in the secondary grey, a synced
  task's key, its project or a project's status as pills, and "Trashed 3 days ago". Pointed at, a
  row shows Restore and Delete; a right-click still opens Open, Restore and Delete.
- **Every row selects**, as on every list: the checkbox strip, the joined tint, and the selection
  bar floating over the rows with Restore and **Delete forever** (both shown, so no "…")
  (**Trash, two selected**).
- **Delete forever** asks once for them all; the confirmation's action is the destructive button
  (**Trash, deleting two forever**).
- **Nothing in the trash:** the `bin` drawing, a line, and Empty trash disabled.
- "Items in the trash are kept until you delete them." stays under the last row.

| Two selected                    | Deleting two forever          | Empty (light)                   |
| ------------------------------- | ----------------------------- | ------------------------------- |
| ![Selected](trash-selected.png) | ![Confirm](trash-confirm.png) | ![Empty](trash-empty-light.png) |

## Onboarding

| Today (Screens/Onboarding, Welcome) | Proposed, dark             | Proposed, light                         |
| ----------------------------------- | -------------------------- | --------------------------------------- |
| ![Today](onboarding-before.png)     | ![Welcome](onboarding.png) | ![Welcome, light](onboarding-light.png) |

Onboarding is drawn in the new `AppShell` (the canvas, the lifted panel, one centred column), after
Linear's onboarding and the quieter tools' (Typeform, Superhuman Docs, Elicit): each screen says one
thing and offers one way on.

- **No panel:** the whole window in the page's colour (`AppShell`'s `surface="plain"`), as
  Linear's onboarding is; a lifted panel framed an app page with nothing around it. The mark sits
  24px over the title, so it reads as the title's.
- **One narrow column (360px), no cards:** the mark, the title and a line, then what to do.
- **Welcome, with workspaces:** "Welcome back"; the recent workspaces as plain rows under a quiet
  label ("Recent workspaces", "Created" over the dates), the first pointed at, then All workspaces
  when there are more than five; a hairline; then the two ways in. "What's a workspace?" stays at
  the foot.
- **The two ways in:** **Create workspace**, the window's one primary, as wide as the column, and
  Open existing folder… under it as a ghost.
- **Welcome, first run:** the mark, "Welcome to DevBrain", one line, and the two ways in. Nothing
  else (**Welcome, first run**).
- **Choose a workspace:** every workspace as rows, Show more, and **Back** in the window's top
  left corner, as Linear's and Typeform's way back is.
- **Create workspace is one form, bare in the column:** the workspace's tile in place of the mark
  (it follows the name and colour), "Create a workspace" and its line, the name and the colour, then
  **Create workspace (↵)** as wide as the column. Back in the corner. A missing name is said
  under its field.

What changes from the first draft: no card around the recent workspaces or the first run's setup
rows, and no dialog surface around Create workspace. Linear's welcome is the mark, a title, a line
and one button, and the quieter tools' create forms are one field and one button, so the cards
added weight without saying anything.

| First run                              | Create workspace                 | Create workspace (light)                      |
| -------------------------------------- | -------------------------------- | --------------------------------------------- |
| ![First run](onboarding-first-run.png) | ![Create](onboarding-create.png) | ![Create, light](onboarding-create-light.png) |

| Choose a workspace               |
| -------------------------------- |
| ![Choose](onboarding-choose.png) |

### Decided (3.10)

- **Focus** keeps the Tasks page's bands, with the "+" under In progress and To do, rather than
  Home's sections.
- **Search stays as it is:** its size, its empty state, and New task and New note as buttons when
  nothing matched.
- **Buttons are in sentence case:** Create workspace, Open existing folder…, Empty trash, New task,
  Show more, Delete forever. The website's docs change with them.
