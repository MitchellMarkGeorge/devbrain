# SeriesTimeline

A repeating event's meetings. Each meeting of a series has its own note and linked tasks, and the
timeline is how one is reached from another: it lists them newest first, the one the sheet shows
selected. It is the `MeetingStepper`'s popover, and the **Meetings** section of a series opened
with no meeting chosen. **Draft:** mocked in
`Screens/Meeting series` to settle the UI; nothing loads it yet.

Each meeting is a 44px row (a button), on a three-column grid:

- its day, right-aligned in `font-mono` 12px `muted-foreground`, the weekday above it in 10px
  uppercase `subtle-foreground` ("TUE / Jun 23"). This is the day it has in the series; a moved
  meeting says where it went on the second line;
- a 9px dot on a 1px `border` rule running through the list: filled in the event's colour when the
  meeting has a note, hollow (`border-strong`) when it has none, dashed while the meeting is still
  to come. The selected meeting's dot has a 3px ring of its colour;
- the note's title (14px `foreground`), or "No note yet" / "No note" in `subtle-foreground`, then a
  12px `subtle-foreground` line: how far off it is ("Tomorrow", "6 days ago", "Last week",
  "3 weeks ago"), "Moved to Wed, Jun 10", or "No longer in the series". The first meeting still to
  come starts that line with **Next** in `date-today`;
- its task counts as 18px `pill-fill` chips: "3 tasks", then "2 open" in `status-in-progress`.

A cancelled meeting reads "Cancelled", struck through. One that is `detached` (the series no
longer meets at that start, after its time changed) keeps its note's title and says so. Both stay
listed only because something links to them.

The row fills with `accent` on hover and `row-selected` when it is the meeting shown
(`aria-current`); focus draws the `ring`. **Show earlier** under the list (an xs text button,
aligned with the titles) loads the page before the oldest shown, and is left out without
`onShowEarlier`.

- `occurrences`: one page of `SeriesOccurrenceData` (`originalStartAt`, `startAt`, `state`,
  `note`, `tasks`), newest first. Core will return these shapes from the series route; the type
  moves to `@common/types` then.
- `current`: the `originalStartAt` of the meeting shown. Left out when the series is opened on its
  own, with no meeting chosen.
- `color`: the event's colour (a swatch or `#rrggbb`), else `indigo`.
- `onOpen(occurrence)`: the sheet shows that meeting.
- Times read `useFormat('minute')`, so "Next" and "Tomorrow" follow the clock.

**Base UI:** No Base UI part: an ordered list of native buttons.
