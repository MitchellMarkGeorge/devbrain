# CalendarAgenda

The calendar page's right panel under the month picker and [`CalendarUpNext`](CalendarUpNext.md): a day's heading ("Today", "Tomorrow", 12px `muted-foreground`) over 28px rows 4px apart. A row has a 16px glyph (the event's `ColourBar`, or a due task's `StatusIcon`), the title (14px `foreground`, cut with "…") and the time on the right (12px `subtle-foreground`: "9:00 AM", "All day", "Due"). Rows fill with `item-hover` on hover.

- `CalendarAgenda` `{ title }` wraps `CalendarAgendaItem`s, each drawn from core's shape as it is: `event` (an `Event` or an occurrence, `AgendaEventData`: `title`, `startAt`, `endAt`, `allDay`, `color`) with an optional `calendarColor`, or `task` (a `Task` due that day, `AgendaTaskData`: `title`, `status`, `dueDate`).
- A task given a `detail` is two rows, 4px of padding: the title with the row's width, and under it the detail (12px `subtle-foreground`): what it is waiting on ("Due Jun 30"; `detailKind="overdue"` draws it `destructive`) or when it is scheduled (`detailKind="scheduled"` puts a 12px clock before it). The calendar's panel lists the tasks to schedule and the tasks scheduled this way.
- `dragId` makes such a row a drag source for [`CalendarView`](CalendarView.md) (`data-calendar-drag`, with its title and status for the preview): a grab cursor, and a 12px grip on the right, centred on the row's two lines, on hover or focus. While it is dragged, the copy that follows the pointer is a card of its own: a `popover` fill, a `border` line and `shadow-md`, its grip shown. The list it is in calls `useCalendarDragSource(ref)`.
- An event's bar takes its own colour, else `calendarColor`, else green (`resolveColor`); its time is its start in the time format from settings (`useFormat()`'s `formatTime`) or "All day". A task shows its `StatusIcon` and "Due".

**Base UI:** No Base UI part: a list.
