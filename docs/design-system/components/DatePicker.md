# DatePicker

The picker for a Start or Due date, 260px (`picker-width`): what a task's due date pill opens (see `DateRange`), in a `PopoverContent size="auto"` (the popover draws the overlay's glass, its ring and shadow, 12px corners). Parts are split by `border` hairlines inset 12px:

- **The typed date first,** as a picker's search: a 32px field with no box, 12px in, over a hairline ("Tomorrow, next Fri, Jun 30…"). Enter reads it with `parseNaturalDate`, built on [chrono](https://github.com/wanasit/chrono) as chrono reads it, looking forward (tomorrow, in 3 days, next friday, Jun 30, an ISO date; a typed time is dropped), or your `parse`. Focused, it keeps its hairline: the caret is enough, as in a menu's search. The proposal's due picker doesn't draw this field; typing a date is a real path, so it stays, as the picker's search.
- **Quick choices** as menu items (28px, 8px corners, a 16px icon in the secondary grey), each with the day it lands on at its end in 12px `muted-foreground`: Today · Mon, Tomorrow · Tue, This weekend · Sat (the coming Saturday, Monday to Thursday; from Friday the weekend is today or tomorrow), Next week · Jun 29 (the same weekday a week on): `pickerQuickPicks`, or your `quickPicks`. With `quickPicks={[]}` (a date submenu's "Pick a date… ›", whose menu lists them already) there are none, and nor is the hairline under them: the field's own parts it from the month. The day is the weekday within the week, else the date (`quickPickDay`). `defaultQuickPicks` (Today, Tomorrow, Next week) stays what a task's date submenu and the default due date read. Highlighted: `item-hover`.
- **The month:** `Calendar`'s `picker` variant (‹ June 2026 ›), the panel's full width (8px in), its days spread across it: 28px round days, today on the calendar's red chip, the chosen day filled as a primary button (today chosen: the red chip, ringed), the days of the months around it in the secondary grey at 55%.
- Optional **time row**: "Time" in 12px `muted-foreground`, then a `Select` of times with a clock icon.
- Optional **footer**: small ghost "+ Add start date" (turns the due date into a range) and "Clear" at its end.

The start pill opens `DateRangePicker` instead, which shares these parts and lines.

**Base UI:** `Popover`; the month is `Calendar` (react-day-picker).

**Motion:** the popover's (see `Popover`); a quick choice's highlight changes at once. Under reduced motion nothing moves (story `ReducedMotion` of `Calendar`, and `InPopover`).
