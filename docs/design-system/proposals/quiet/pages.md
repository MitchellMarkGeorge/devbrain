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
  stepper (‹, Today, ›) at its start; Filter and the Day / Week / Month segmented control at its
  end. No New: the title bar's New makes an event too.
- **The grid** draws its structure faintly: hour lines and a line at each day's start at
  `foreground` 5%, weekends a shade quieter (2%). Hours are 48px; the gutter's labels are 11px in
  the secondary grey.
- **Today and now take the accent:** today's number on an accent chip in the day's header, now as
  a 2px line across today with a dot at its start, and its time in the gutter (the hour's label
  steps aside when they'd touch). Today the app draws both in red (`now-indicator`); the accent
  keeps red for what's overdue.
- **An event** is its calendar's colour as a soft tint (16% over the panel) with the colour's 3px
  bar at its start, 6px corners and no outline: the title (12px medium) and, when there's room,
  its time; a meeting's camera after the time. A short event shows its title alone. Pointed at,
  the tint deepens (24%) and its hover card opens beside it (**Calendar — an event's hover
  card**).
- **Overlaps:** events that start together share the width; one that starts 15 minutes or more
  into another cascades over it (indented 40%, on top), so the first keeps its width, as calendars
  draw a meeting dropped into another.
- **The all-day row:** spanning events as tinted bars on top, then each day's tasks due as pills
  (the control surface, with their status), done ones in the secondary grey.
- **The right panel,** 264px beside a hairline: the month, Monday first so the week shown is one
  row on the range picker's band, today in the accent; **Up next** as a card (the field's fill
  and edge) with "In 14m" in the today colour and Join; then **Today** and **Tomorrow** as 30px
  rows (the calendar's bar or the task's status, the title, the time).

## Task page

| Today (Screens/TaskDetail, Task detail) | Proposed, dark                    | Proposed, light                          |
| --------------------------------------- | --------------------------------- | ---------------------------------------- |
| ![Today](task-page-before.png)          | ![Task page, dark](task-page.png) | ![Task page, light](task-page-light.png) |

- **Two columns, centred together:** the content (at most 680px) and a 272px rail, 48px apart,
  the rail keeping to the top as the content scrolls. Today's page is one column with the
  properties as a row of pills under the title, which wraps ("7 mentions" alone on a second line).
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
- **A narrow window** (no story yet) would move the rail under the title, its cards side by side.
