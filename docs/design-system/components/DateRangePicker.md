# DateRangePicker

The start and due date picker (a task's start pill, a project's dates; see `DateRange`), in a `PopoverContent size="auto"` (the popover draws the overlay's glass, its ring and shadow, 12px corners).

- **Quick ranges** in a 160px column at its start, a `border` hairline after it: Today, This week (to Sunday), Next 7 days, Next 2 weeks, This month (to its last day), Next month (`defaultQuickRanges`, or `quickRanges`; `[]` for none); then, after a separator, Custom, checked while the dates are your own. They are menu items (28px, 8px corners, `item-hover` when pointed at), the current one checked at its end in `foreground-strong`. Picking one calls `onChange` with its range.
- **The two dates as fields** first in the main part ("Start Mon, Jun 22" → "Due Wed, Jul 1", a 16px `muted-foreground` arrow between them): drawn as `Input` (28px, 8px corners, `field-fill` and the control's edge), a 12px `muted-foreground` label and the 13px date, or "None" while that end is unset. Clicking a field makes it the end being set (`active`, `onActiveChange`), which takes the field's focus ring (the accent's edge and a 3px ring at 22%).
- **Two months side by side**, 24px apart, without outside days, the previous and next arrows at their outer corners: `Calendar`'s `picker` variant in range mode. The range's ends are the primary's ink, as the due date picker's chosen day is; the days between sit on a band of `item-hover` that runs out of the ends towards each other and rounds at a week's edge. Today keeps its red chip; an end that is today adds a red ring around it. The first month is `defaultMonth`, or the start's month (else the due date's, else today's).
- **One month** (`months={1}`), where two don't fit: a sheet, which is 380px wide. The picker is a single 320px column: the quick ranges first, in two columns with a hairline under them and without Custom (the fields below say what is set), then the fields, one month and the foot. A task's sheet uses it (`TaskDatesPopover`'s `months`), keeping the popover inside the sheet (`collisionBoundary`); the task's page keeps two months (story `OneMonth`).
- **The foot**, under a hairline: how long it is in 12px `muted-foreground` ("12 days", both ends counted; "1 day"), or your `summary`; then at its end, as given, a small ghost Clear (`onClear`), a small default Cancel (`onCancel`) and Apply, the primary with its key ↵ (`onApply`).

Picking a day calls `onChange` with the range (`from` is the start date, `to` the due date) and, as its second argument, the day clicked (none for a quick range), for an owner that sets the end it is on rather than taking the calendar's range (a task's start and due dates, `TaskDatesPopover`); the picker does not move `active` on its own. `rangeLength` gives the foot's count.

**Base UI:** `Popover`; the months are `Calendar` (react-day-picker).

**Motion:** the popover's (see `Popover`). Under reduced motion nothing moves (story `ReducedMotion`).
