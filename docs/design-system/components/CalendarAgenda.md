# CalendarAgenda

A list of the calendar's items under a small heading: the groups of the "To schedule" popover
(**Overdue**, **Today**, **This week**, **Later**, **No date**). The day's agenda and a task's
`detail` rows were the calendar's right panel's, which 3.4 removed; they stay for a page that
lists a day (Home's section, if it wants them).

- **`CalendarAgenda`** `{ title, count?, tone? }`: the heading (12px medium `muted-foreground`),
  its `count` after it in the regular weight, `tone="overdue"` in `date-overdue` red ("Overdue 2");
  then its `CalendarAgendaItem`s, 4px under it. Groups sit 12px apart in the popover.
- **A row** is 30px, its hover fill (`hover`) reaching 8px past the text on either side with 8px
  corners: a 14px glyph (the event's `ColourBar`, or a task's `StatusIcon`), the title (13px
  `foreground-strong`, cut with "…") and the end. Focus from the keyboard rings it inside in
  `focus-ring`. Each row is drawn from core's shape as it is: `event` (an `Event` or an occurrence,
  `AgendaEventData`: `title`, `startAt`, `endAt`, `allDay`, `color`) with an optional
  `calendarColor`, or `task` (`AgendaTaskData`: `title`, `status`, `dueDate`).
  - **An event:** its start at the end (12px `muted-foreground`, in the time format from settings:
    "9:00 AM", "All day"); its bar takes its own colour, else `calendarColor`, else green.
  - **A task to schedule** (given `due`, "To schedule"'s row): one line, its status, title, a
    `pill` (its `SourcePill` with its key, `size="sm"`: the 22px row pill), then when it's due ("Jun 18", "Today", "Thu", or
    nothing) in a 44px column of its own at the end, right-aligned, so the dates line up whether a
    row has a key or not; `detailKind="overdue"` draws it red.
  - **A task with a `detail`** (the panel's): two rows, the title, then the detail under it (12px
    `muted-foreground`): what it is waiting on ("Due Jun 30"; red when `overdue`) or when it is
    scheduled (`scheduled` puts a 12px clock before it).
  - **A task** with neither: its `StatusIcon` and "Due".
- **`dragId`** makes a task's row a drag source for [`CalendarView`](CalendarView.md)
  (`data-calendar-drag`, with its title and status for the preview): a grab cursor, and a 12px grip
  at its end on hover or focus. While it is dragged, the copy that follows the pointer is a card of
  its own (`dialog` with `shadow-overlay`), its grip shown. The list it is in calls
  `useCalendarDragSource(ref)`. The page fades the popover out while a drag is on (`motion.md`).
- `data-state="hover"` draws a row pointed at, for static pictures.

**Motion:** a row's fill and its grip fade in on hover (`duration-fast`, `ease-out`); focus appears
at once. Under reduced motion they show at once.

**Base UI:** No Base UI part: a list.
