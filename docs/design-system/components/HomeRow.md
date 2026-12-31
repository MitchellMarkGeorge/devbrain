# HomeRow

Home's rows for meetings (`HomeMeetingRow`) and projects (the generic `HomeRow`, given its parts). Each is a list's row: `row-height` tall, 8px in, with 8px corners, a rounded `hover` fill, and no dividers. With `onOpen`, the row takes focus (the list rows' focus: the `hover` fill and a 1px `focus-ring` line, as `TaskRow`'s), and Enter or a click opens it.

**Meeting** (`HomeMeetingRow`) is drawn from core's `Event` as it is (`event`, typed `HomeMeetingData`: `title`, `startAt`, `endAt`, `allDay`, `meetingUrl`, `color`). Its parts sit in columns that line up from row to row:

- **The start**, 72px wide, in 12px `muted-foreground`, in the time format from settings ("10:00 AM"). Another day's start has its weekday ("Tue 9:30 AM"); an all-day event says "All day".
- **The calendar's colour** as a short bar (`ColourBar`, 16px tall), centred in a 16px column. The colour is the event's own, else `calendarColor`, else green (`resolveColor`). Time scheduled for a task is a `HomeMeetingRow` too, among the meetings: `glyph` puts the task's status icon in the bar's place.
- **The title**, in 13px `foreground-strong`, on one line ending in "…".
- **When:**
  - the span, in `muted-foreground` ("10:30 AM – 11:00 AM", `eventTimeRange`);
  - for the `current` meeting (the next or running one), a countdown ("In 12m", "Now", `eventCountdown`): in `date-today` (amber) within the hour and while it runs, as the calendar's up-next and a sheet's event strip show it, else in the title colour.
- **Join**, after when, on the row that has one; a row without it ends at when, flush with the section's right edge (no column is kept empty for it). It is a default sm button with the video icon: Home's Add task is the page's primary. It shows when the row has `onJoin` and the event has a `meetingUrl`. The page passes `onJoin` on the next meeting only, from 5 minutes before the start until the end.

The page leaves finished meetings out. Tomorrow's first meeting is `muted`: dimmed by tier, not opacity, as it is still content to read. Its title steps down to `muted-foreground` (the times are already there) and only its colour bar or glyph fades to 50%.

**Project** (`HomeRow`) draws:

- a 16px glyph (`icon`): the project's folder, in its colour;
- the title;
- its own parts (`children`): a 96px `Progress` bar and "3/12" as a 36px `HomeRowNote`;
- `meta` at the right: the due date ("Due Jul 1") or the status ("On hold"), in 12px `muted-foreground`, right-aligned in a 104px column: wide enough for a date in another year ("Due Dec 31, 2027"), so the bars and counts before it line up from row to row. Anything longer widens the column; it never runs out of the row. `metaTone="today"` or `"overdue"` colours it.

**Motion:** the hover fill fades in `duration-fast`.

**Loading.** `HomeRowSkeleton`, on the row's own classes: the 16px glyph's square, the title's bar and a bar in the meta's 104px column. Home draws three under its section's heading while its reads are slow (story **Loading**).

**Base UI:** none. It is plain markup around the `Button`.

**Accessibility.** Home's rows open and don't select, so they are no grid rows: with `onOpen`, the title is the button that opens the item, stretched over the row (its `::after`), so a click anywhere on the row opens it and Tab reaches the title (Enter or Space opens it). The row's own buttons (Join) sit above the stretch, beside the title, never inside it. The row draws its focus (the hover fill and a 1px `focus-ring` line) while its title has keyboard focus.
