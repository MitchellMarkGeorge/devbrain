# Quiet: pages

The pages of the "Quiet" direction (see the [audit](../../audit-2026-12.md) and the
[building blocks](building-blocks.md)), each built from the Tasks page's frame (the canvas and the
lifted panel, the sidebar, the title bar) and the building blocks, with no part of its own that
the blocks don't already have. Stories under **Proposals/Quiet**: **Tasks**, **Calendar**, **Task
page**. The window and sidebar are shared (`QuietFrame.tsx`).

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
