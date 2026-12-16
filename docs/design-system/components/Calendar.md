# Calendar

react-day-picker as the pickers' month: Monday first, 12px numerals (proportional, as the calendar draws every number) in 28px round days (`control-md`, `radius-full`), rows 2px apart, single-letter weekdays (20px row), the days of the months around it in the secondary grey at 55%. Today is the calendar's red chip: a white medium number on `now-indicator` (4.8:1), in every picker. The chosen day is filled as a primary button (`primary`, with `on-primary`; `primary-hover` when pointed at); today chosen (a day, or a range's end) keeps its red chip and takes a 1.5px red ring 1px outside it. Inside a range, today keeps its chip on the band (a red number on the band's fill fell under 4.5:1; story `TodayInRange`). A range is one continuous `item-hover` band per week, drawn on the cells so there are no gaps between days, running from the centre of its start to the centre of its end; the two ends are the primary's ink, and a band that crosses weeks rounds off at each row's edge. A day pointed at takes `item-hover`; today, pointed at, stays red a step deeper, so its white number still reads. Focus is `shadow-focus`.

- `band` (a `{ from, to }` range): what a view shows, drawn as a range's band with no ends filled, from the edge of its first day to the edge of its last, rounded off where a row or the band ends; its numbers in `foreground-strong`, today's red chip kept. It is not a choice: `selected` draws over it. The calendar page's month popover shows the week on one (story `Band`).
- `variant="mini"` (the calendar sidebar): "June 2026" in 13px medium `foreground` on the left, 24px round ‹ › ghost buttons with 12px chevrons at the right, 4px apart; 8px down to the grid.
- `variant="picker"` (DatePicker, DateRangePicker): ‹ June 2026 › with the month centred; with two months the arrows sit at the outer edges. A month is 224px unless the picker sets `--calendar-month-width` (DatePicker fills its panel with `100%`).
- A calendar without `mode` (a picture) still draws its days in their circles.

**Base UI:** Base UI has no calendar: keep react-day-picker, inside a Base UI `Popover` for date pickers (see `DatePicker`).

**Motion:** a day's fill fades in `duration-fast`; nothing else moves. Under reduced motion it changes at once (story `ReducedMotion`).
