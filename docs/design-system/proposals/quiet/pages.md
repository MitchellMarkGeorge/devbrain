# Quiet: pages

The pages of the "Quiet" direction (see the [audit](../../audit-2026-12.md) and the
[building blocks](building-blocks.md)), each built from the Tasks page's frame (the canvas and the
lifted panel, the sidebar, the title bar) and the building blocks, with no part of its own that
the blocks don't already have. Stories under **Proposals/Quiet**: **Tasks**, **Calendar**, **Task
page**, **Home**, **Projects**, **Notes**. The window and sidebar are shared (`QuietFrame.tsx`);
so are the task row and its group (`QuietRows.tsx`), and notes and projects as rows and cards
(`QuietEntities.tsx`).

## Tasks

The foundation; see the audit's findings and **Proposals/Quiet/Tasks**.

## Calendar (week)

| Today (Screens/Calendar, Week — tasks due) | Proposed, dark                       | Proposed, light                             |
| ------------------------------------------ | ------------------------------------ | ------------------------------------------- |
| ![Today](calendar-before.png)              | ![Calendar, dark](calendar-week.png) | ![Calendar, light](calendar-week-light.png) |

- **The header** is the Tasks page's views-and-controls row: the month (15px semibold) and the
  stepper (‹, Today, ›) at its start; Filter and the view at its end. The view is a button with
  its menu ("Week ⌄": Day D, Week W, Month M, then Go to today T), not a segmented control: the
  keys are how it's mostly changed, and the menu keeps the header quiet (**Calendar — the view's
  menu**). No New: the title bar's New makes an event too.
- **The grid** draws its structure faintly: hour lines and a line at each day's start at
  `foreground` 5%, weekends a shade quieter (2%). Hours are 48px; the gutter's labels are 11px in
  the secondary grey.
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
- **The agenda is a sheet.** It is the resting content of the shell's sheet column, docked beside
  the week at `sheet-width` like any sheet: the month in its header (‹ ›), then the month's days
  (Monday first, the week shown on a band, today's red chip), **Up next** as a card with "In 14m"
  in the today colour and Join, then **Today** and **Tomorrow** as 30px rows. Opening an event or
  a task puts its sheet in the same column, at the same width; closing it brings the agenda back
  (**Calendar — an event open**). The week never reflows between them; today's page drops its
  panel when a sheet opens, and everything shifts. The cost is the column's width: 380px, not the
  panel's 264px, so the days are about 15px narrower.
- **An event's sheet:** its calendar as a pill and the sheet's actions (Open in Google Calendar,
  More, Close); the title and when; the properties as rows (Repeats, Calendar, People, Meeting,
  Task); Join; then its notes (the last one, and "New note for today").

| An event open, dark                  | The view's menu                            |
| ------------------------------------ | ------------------------------------------ |
| ![An event open](calendar-event.png) | ![The view's menu](calendar-view-menu.png) |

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

## Home

| Today (Screens/Home/Home) | Proposed, dark    | Proposed, light                |
| ------------------------- | ----------------- | ------------------------------ |
| ![Today](home-before.png) | ![Home](home.png) | ![Home, light](home-light.png) |

- **One column, left-aligned** (640px, centred in the panel), like every other page's text: the
  day ("Monday, June 22") in the secondary grey, the greeting (28px, the task page's title), and
  the summary sentence (15px), its counts and names a step brighter and "2 are overdue" in the
  date's red. The logomark goes: the workspace at the top of the sidebar already says where you are.
- **The time of day's light stays**, at half its strength and masked to the top 420px, so it
  colours the greeting and nothing you read (it is the one place the app has any warmth; keeping
  it costs nothing elsewhere).
- **The capture field** is a field (a rectangle: it holds what you type), 44px, the field's fill
  and edge, with "+" and an ↵ key at its ends; the tip is a line under it.
- **Home keeps its one section**, chosen as today (what comes up soonest), drawn with the parts
  the pages already have: a section's name and count, a ghost link to its page ("Calendar →",
  "All tasks →"), its rows, and "1 more meeting today" under them.
  - **Meetings:** the time, the calendar's colour as a short bar, the title, when ("in 12 min" in
    the title colour for the next one, else its span), and **Join**, the page's one primary
    button, on the next meeting only.
  - **Tasks:** the Tasks page's rows, in their compact form (no checkbox strip and no link pill: a
    short list on Home doesn't select, and the pills it keeps are the ones that say which task it
    is) (**Home, no meetings**).
  - **Recent notes:** the Notes page's cards, three across (**Home, a free day**, light).
  - **Get started:** a row per step, the provider's tile, its line, one default button
    (**Home, first run**).
- **The footer:** "⌘K to search", and only while one needs it, "Google Calendar paused" with a
  ghost Reconnect.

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
- **All groups by status** under the Tasks page's bands, and a row then leaves its status pill
  out, as a task under a project's band leaves out its project.
- **Cards** (Display › Cards) are rectangles with the field's fill and edge: folder and name, two
  lines of the description, then the status pill and progress (**Projects as cards**).
- **None yet:** the `box` illustration, a line, and New project (C).

## Project page

| Today (Screens/Projects, Overview) | Proposed, dark               | Proposed, light                           |
| ---------------------------------- | ---------------------------- | ----------------------------------------- |
| ![Today](project-page-before.png)  | ![Project](project-page.png) | ![Project, light](project-page-light.png) |

- **Laid out as a task's page:** the project as a document in the centred column, a rail of cards
  beside it. A page that shows one thing reads the same whether it's a task or a project.
- **The tabs** (Overview, Tasks, Notes, with counts) are the Tasks page's views at the top of the
  page, not a tab bar with its own line: the current one on the control surface. The tab's own
  actions sit at the row's end (Filter and Display on Tasks, New note on Notes).
- **The column:** the source pill, the project's tile (its folder in its colour on a 14% tint of
  it) with the title, the description, then **Up next**: the open tasks due soonest, as compact
  rows, with "All tasks →". Today's Overview lists no tasks; this is the one addition, as the
  overview should answer "what's next on this?" without a tab change. Drop it if the Tasks tab is
  enough.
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
- **Just made:** each empty part says what goes there ("Add a description…", "Add a task, or move
  tasks here", "Add date", "No notes yet.") (**Project, just made**).
- **The Tasks tab** is the Tasks page's list, by status, each row without its project; **the Notes
  tab** is the Notes page's rows, without their project.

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
- **Cards** (Display › Cards): title, three lines of the note, its link or project, when.
- **None yet:** the `pages` illustration, a line, and New note (C).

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
