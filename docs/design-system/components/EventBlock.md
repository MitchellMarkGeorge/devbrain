# EventBlock

A block on the day and week grid (`CalendarView` places it). 48px per hour; a block is 2px shorter
than its slot.

- **An event** is its calendar's colour as a soft tint (16% over `panel`), the colour's 3px bar at
  its start (full height, round ends), `radius-md` (6px) corners and no outline, so the grid reads
  by calendar at a glance. Then the title (12px medium `foreground-strong`) and, under it when
  there's room, the time (12px `muted-foreground`, tabular) and a meeting's camera after it.
  4px padding, 8px at the end, 6px between the bar and the text. Pointed at, the tint deepens to
  24%.
- **`kind`:** `event` (default); `task` (time scheduled for a task on the grid): the control
  surface (`control-fill`, the `control-edge` ring, `shadow-control`; `control-fill-hover` on
  hover) with its 12px `StatusIcon` (`status`) in place of the bar, the title of a completed or
  cancelled one in `muted-foreground`; `focus` (focus time): `muted` with a grey bar and a dashed
  `border-strong` edge.
- **`tentative`:** you answered "maybe": a dashed edge in its colour (50%), faded to 75%; the time
  line ends with "Maybe", 8px after the time.
- **`size="compact"`** for blocks under 40px (30 minutes and less): the title alone, centred on its
  line; the grid drops the time.
- **`appearance`** draws a state without the pointer: `hover`, or `selected` (its card is open):
  the 24% tint and a 1.5px ring in its colour (a task's in `accent`, over a 14% accent tint). The
  grid draws `selected` itself for `selectedEventId`. Focus from the keyboard is the `focus-ring`
  outside a 2px gap.
- **`AllDayEvent`:** the all-day row's 22px item. An event is the block's tint and bar (the bar
  14px), the title 12px medium, spanning the days it covers; a colour that is not a swatch (a
  synced calendar's `#rrggbb`) is tinted the same way. `kind="out-of-office"` is `muted` with a
  grey bar and a `muted-foreground` title. `kind="task"` is a task on the day it is due: a pill on
  the control surface (capsule, 12px normal `foreground`) with its 12px `StatusIcon`, a completed
  or cancelled one's title in `muted-foreground`; selected, it's ringed in `accent`.
- **`NowIndicator`:** now, a 2px `now-indicator` line across today's column, its 8px dot centred on
  the line at the column's start.

**Motion:** hover deepens the tint, and a selected item's ring fades in, at `duration-fast` with
`ease-out`; focus appears at once. Under reduced motion they change at once.

**Base UI:** No Base UI part: `useRender`, so `render` can make a block a link or a button.
