# CalendarView

The calendar's week, day and month views: [FullCalendar](https://fullcalendar.io) 7
(`@fullcalendar/react` with its `timegrid`, `daygrid` and `interaction` plugins), themed to the design system and
drawing its events with `EventBlock` and `AllDayEvent`. It replaces the hand-made `TimeGrid` and
`MonthGrid`, whose look it keeps. Presentational: the page passes the events and callbacks and
drives `view` and `date`; FullCalendar's own header toolbar is off.

## Week and day

A 56px gutter, then one column per day (seven for the week, one for the day). The grid draws its
structure faintly: the hour lines and a line at each day's start in `grid-line` (`foreground` at
5% in dark, 10% in light), the weekend's columns a shade quieter (`grid-weekend`, 2%), through the all-day row as through
the hours.

- **Day headers** (36px): the weekday (12px `muted-foreground`) and the date (13px medium
  `foreground-strong`); today's date sits on a 22px red chip (`now-indicator`, 6px either side of
  the number) with a white number, as every date picker's today does. No lines between or under
  the headers.
- **All-day row**: "All day" in the gutter (`muted-foreground`, right-aligned), the days' columns
  running through it, `AllDayEvent`s spanning the days they cover, 4px in from the column lines,
  stacked in 22px rows 4px apart (32px for one row), then each day's tasks due as pills.
  More than `maxEvents` on a day → "+N more". With `onAllDayExpandedChange` the row collapses
  and expands (`allDayExpanded`): while a day holds more than it shows (`allDayOverflows`), a 24px
  muted chevron sits at the foot of the gutter, level with the row's last line (the "+N more" it
  expands, or the last item once expanded), its glyph under the label's end: "Show all" (down) or
  "Show fewer" (up), with `aria-expanded`; "+N more" expands the row too, and expanded it lists every item.
  Without it "+N more" opens that day (`onDayClick`), whose row lists them all. Stories **All-day
  row, collapsed** and **expanded**. One `border` line under the row, where the hours start.
  While its items are still being read, `allDayRows` holds it at least that many lines tall: the
  calendar page passes the lines the row had when it was last drawn (kept per workspace), so the
  hours don't move down when the all-day items arrive.
- **Hours**: 48px each (`slotMinHeight`), the label (12px `muted-foreground`)
  right-aligned 8px from the gutter's edge and centred on its line. The first hour's line is the
  all-day row's, at the top of the scroller, so its label is hidden rather than cut in half. Only
  the hour lines are drawn, though a click or drag snaps to 15 minutes.
- **Events** are placed by start and end: 3px in from the column's sides, 1px clear of the slot
  above and below (2px shorter than their time), 16px at the least. Overlapping events cascade
  (FullCalendar's `slotEventOverlap`): one that starts inside another is drawn over its right part,
  with a 1px ring in the panel's colour between them, and the earlier one keeps most of the column's
  width (20px clear at its right, where a click still creates an event), so a short meeting inside
  a long one no longer squeezes both titles to a few letters. Under 40px (30 minutes and less) they use the compact `EventBlock` (title only).
  An event or a task's time that lasts past midnight is a block on each day, each sized on its own:
  the last half hour of a day is compact, however long the whole event (the `Across midnight` story).
  A timed out-of-office event is drawn as focus time.
- **Now**: the red `NowIndicator` (a 2px line, its 8px dot centred on the day's start line) in
  today's column, at `now`. The gutter shows the hours alone, as a calendar's does: now's time is
  not written there, and no hour's label steps aside for it. Today's column has no tint.

The headers and all-day row stay put while the hours scroll; the view opens scrolled to a
quarter hour above `scrollToHour`, so that hour's label shows whole under the all-day row rather
than cut in half. FullCalendar's scrollers hide their native scrollbar, so it takes no width on any
platform (README, "A scrollbar never takes width"); the hours scroll with the wheel, the trackpad
and the keyboard.

## Month

A 32px row of weekday names (12px `muted-foreground`, 8px in) over a `grid-line`, then five or six
equal weeks of cells split by `grid-line`s (no outer frame), the weekend's a shade quieter. Each
cell (6px padding) shows its date in a 22px box (13px medium; today on the red chip, other months'
days `muted-foreground`), then up to
`maxEvents` (3) 20px event lines, 2px apart (in a view too short for six weeks of them, about 760px, as
many as the cell fits, so a 640px window shows the whole month without scrolling): the calendar's `ColourBar`, the start time ("9:30",
`muted-foreground`) and the title (12px `foreground`, cut with "…", the whole of it in a tooltip on hover). All-day events come first, each as its
`AllDayEvent` (the all-day row's, 20px here: the calendar's tint, its bar and the title, no time); one that
spans days is one chip across them, and across each week's part of it. A task due that day is a line with its
12px `StatusIcon` in place of the bar and no time, after the all-day events and before the timed
ones; a completed or cancelled one is struck through in `muted-foreground`. A timed out of office and focus time have a grey
bar and a `muted-foreground` title (an all-day out of office is the neutral chip); tentative events are at 70%. More than `maxEvents` → "+2 more"
(`muted-foreground`), which calls `onDayClick` (or opens FullCalendar's popover when there is none).
The date is a link to the day when `onDayClick` is set.

## Events

Each event's look comes from its `extendedProps` (`CalendarViewEventProps`), which the adapter's
`toEventInputs` sets from core's event:

- `kind`: `event` (default), `task` (its `status` icon in place of the bar: all-day on the day it
  is due, from the adapter's `toTaskInput`, or time scheduled for it on the grid, from
  `toTimeBlockInput`, struck through once the task is completed or cancelled), `focus` (neutral bar,
  dashed), `out-of-office` (a neutral chip all-day, focus time when timed).
- `timed`: a timed item a day or longer is drawn across its days, on the all-day row and as a chip
  in the month, as Google Calendar draws one: its input is `allDay: true` over those days, and
  `timed` holds the instants it starts and ends (the adapter's `timedInput`). On the hours it was a
  full-height column on each of its days, and a calendar of them (holidays, each a day in its own
  zone) hid the week. The view hands the item on as the timed one it is (`start`, `end`,
  `allDay: false`) and compares `selectedStart` with its start. Its chip says when it starts, after
  the title, where its first day is drawn ("DE – Boxing Day, 6 PM"; "6:30 PM", or "18:00" on the
  24-hour clock): it is not the whole of that day. A part that began before the days shown names
  no start. Story **Timed, a day or longer**.
- `tentative`: dashed at 70%, the time line ending with "Maybe" after a gap.
- `declined`: the whole event at 50%.
- `suggested`: a time offered, nobody's yet: a dashed outline (`border-strong`) with nothing in it,
  a "+", its title and its hours in `muted-foreground` (12px, the title medium); `item-hover` and
  `foreground` when pointed at, the focus ring when focused. Give its input `interactive: true`
  (so Tab reaches it and ↵ takes it) and `editable: false`. A click or ↵ calls `onSuggestionTake`,
  not `onEventClick`. Schedule time draws the next free hours so ("Add time"). Timed items only.
- `meeting`: the video icon.
- `occurrenceOf`: drawn from a series' rule, with the series' id. The view hands that on as the
  item's `id` (to `onEventClick`, `onEventChange`) and matches `selectedEventId` against it. The
  input's own `id` is still its own: FullCalendar draws inputs sharing an `id` as one, and drags
  items sharing a `groupId` together (the `Recurring series sharing a groupId` story: drag one
  standup and the series goes with it). Its `start` is its start in the series.
- `selectionId`: what `selectedEventId` also matches, besides the item's own `id`. Time scheduled
  for a task carries the task's id, so every stretch of it is selected while its sheet is open.

The colour is FullCalendar's: the event's own `color`, else its source's (one source per calendar); a timed event's block is tinted with it (`EventBlock`).
A swatch name (`'green'`) or a `#rrggbb` both work. FullCalendar's own event chrome (fill, border,
shadow) is removed. The selected item (`selectedEventId`: its card or sheet is open) is lifted off
the grid, with no ring: `shadow-lift`, raised 1px, an event's tint a step deeper
(`event-tint-amount-hover`), a task (its time on the grid or its pill on its day) in the control's
hover fill and edge. A focused item takes the
`focus-ring` outside a 2px gap. Of a
repeating event only the occurrence starting at `selectedStart` is selected, not the whole series
(the `Recurring series, one occurrence selected` story). It narrows only occurrences drawn from the
rule (`occurrenceOf`): a moved occurrence, drawn from a row of its own at its new time, is selected by its id.

Items that start together and last as long are ordered events first, then open tasks, then
completed and cancelled ones, then by title (`eventOrder`), so a day's open tasks are not pushed
into "+N more" by the ones already done.
Events are focusable and open on Enter when `onEventClick` is set. With `onEventRemove`, each selected timed item has an 18px × in its top right corner (`dialog` fill, `danger` on hover), shown on hover or focus and named by `removeLabel`; it calls `onEventRemove(event)` in place of `onEventClick`.

## Props

`view` (`'week' | 'day' | 'month'`), `date` (a day in the range; later changes call
`changeView`), `events` (FullCalendar
`EventInput[]`: every event and task that may occur in the range, each with its own `color`; see
below), `firstDay` (1 Monday, 0 Sunday,
from `firstDayOfWeek`), `timeFormat` (`'12' | '24'`: "9:00 – 10:00 AM" or "09:00 – 10:00", hour
labels "8 AM" or "08:00"), `hideWeekends` (FullCalendar's `weekends: false`), `now`, `startHour`/
`endHour` (0–24), `scrollToHour` (8), `maxEvents` (3), `selectedEventId`, `selectedStart`, `allDayLabel`,
`onEventClick(event, info)` (the occurrence clicked: its `id`, `start` as drawn,
`end`, `allDay` and `props`), `onSelect({ start, end, allDay })` (a drag on empty grid, or a click,
which selects one 15-minute slot or one day; selecting is off without it), `onDayClick(day)`,
`onDrop({ id, start, allDay })` (a row dragged in from outside and let go on the view),
`onEventChange({ kind, event, oldEvent, revert })` (an item on the grid moved or resized).

**Dragging rows in.** `useCalendarDragSource(ref)` makes every `[data-calendar-drag]` row inside
`ref`'s element draggable onto the view (a `CalendarAgendaItem` with a `dragId` is one). Over the
grid the row is previewed as a task's hour (`CALENDAR_DRAG_MINUTES`), snapped to 15 minutes;
`onDrop` is given the row's id and where it was let go, and the page adds what it stands for. A press that became a drag is not a click: the click that may follow it, on the row or on what was added where it was let go, is ignored. Its third argument, `onDragChange(dragging)`, hears the drag start (once the press has moved 5px) and end (after the view has heard the drop): "To schedule"'s popover fades out meanwhile, so the grid under it takes the row, and comes back without closing.

**Moving and resizing.** With `onEventChange`, items on the grid move (dragged, snapped to 15
minutes) and resize by either end, timed ones by 15 minutes and all-day ones by days; without it nothing on the grid moves. An item's input
turns either off: `editable: false` for both, `startEditable: false` or `durationEditable: false`
for one. Its `dropOn` hint says where a drag may let it go: `'days'` (the all-day row and the month's
days), `'times'` (the hours) or `'both'`; by default it stays where it is drawn (`dropAllowed`).
The view draws the item where it was let go at once and calls `onEventChange` with it as drawn now
(`event`) and before (`oldEvent`); the page saves the change, or calls `revert` to put it back.
A timed item's resize handles are 6px strips along its top and bottom edges, drawn as nothing
(FullCalendar's `columnEventBeforeClass`/`AfterClass`, given only where it resizes) with the
resize cursor; an all-day item's are 6px strips at its left and right ends
(`rowEventBeforeClass`/`AfterClass`). An all-day item let go on the hours is drawn an hour long (`CALENDAR_DRAG_MINUTES`).
A drag is not a click: `onEventClick` is not called for it. The `Moving` story moves a task's time,
a task due on a day and an all-day event, beside an event that stays.

`events` is the one way events reach FullCalendar: the component loads nothing, and takes no
`eventSources`. FullCalendar compares the array item by item: the same objects are no change, and
for a changed array it keeps each event's element by its `id` and draws the rest again. So keep the input object of an event that did not change, as
the page's `useCalendarItems` does.

`calendarEventInput(event)` turns a `CalendarEvent` (the shape the stories and screens use) into
FullCalendar input.

## Theming

FullCalendar 7 draws nothing of its own look: `@fullcalendar/react/skeleton.css` lays it out, and
every part takes its classes from a `…Class` option. `CalendarView` passes its own (`THEME` in
`CalendarView.tsx`), all from `CalendarView.module.css` on the tokens, in place of one of
FullCalendar's themes: the header row (no divider under it but in the month), the all-day and hour gutters
(`allDayHeader…`, `slotHeader…`, at least 56px; `nowIndicatorHeader…` hidden), the hour
lines (`slotLane`), the day columns (`dayLane`, a `grid-line` at each one's start, and the
weekend's shade by its day of the week), the month's rows and cells (`dayRow`, `dayCell`, with 6px
of padding in its top and bottom spacers), bare event frames (`blockEvent`, `rowEvent`,
`columnEvent`) and "+N more". No rule reaches into FullCalendar's own class names, which are
mangled and change between versions. The CSS ships in the app's bundle; FullCalendar 7 injects no
`<style>` element and no font, so the renderer's CSP needs nothing for it.

Differences from the old grids: the first and last hour lines have no label, the hours start right
under the all-day row (no 8px gap above the first line), and a multi-day all-day event in the
month is one spanning chip rather than a line each day.

**Motion:** what's on the grid moves as `EventBlock` does (hover and selection at `duration-fast`).
A new `date` or `view` that shows another range moves the view. A step moves the days alone (their
headers, the columns' contents, all-day items, a month's day numbers and "+n more"): they slide
12px the way time went as they fade (`duration-fast`, linear), then the new range comes in from the
other side (`duration-normal`, `ease-out`). The hour gutter, the "All day" label and the grid's
lines stay where they are. A change of view fades the whole view, out then in, as its layout is
new. A date in the range shown (Today on this week) moves nothing. While the old range leaves it
keeps its own events, so it never empties first. A step taken while it moves waits for that move
to end (150ms at most), then moves from there: a move is never cut short, so no animation is
cancelled, and steps taken quickly land on the last of them.
Under reduced motion only the fades remain. There is one FullCalendar, so it is the same one
leaving and arriving (Motion's `animate` on the element around it, setting `--step-x` and
`--step-opacity` that the days read while the view is `data-moving`; not `AnimatePresence` over
two): its scroll stays where it was. The `Stepping` stories have their own controls.

**12px, not 11px:** the gutter's hour labels and "All day" are `text-xs` (12px), where the proposal
draws 11px: the type scale has no 11px step, and fewer sizes read better than a smaller one.

**Overlaps, still FullCalendar's:** Quiet's rule (`pages.md`) has events that start together share
the width, and one that starts 15 minutes or more into another cascade over it, indented 40%.
FullCalendar's `slotEventOverlap` cascades every overlap, indented by its own levels (50% for two),
and has no option for either part; the view keeps its placement for now (the plan's open
decisions: revisit after phase 3).

**Base UI:** No Base UI part: FullCalendar.
