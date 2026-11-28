# MeetingStepper

Which meeting of a repeating event the event sheet shows, under the event's title. **Draft:**
mocked in `Screens/Meeting series` to settle the UI; nothing loads it yet.

A 36px bar with the `edge` outline and `radius-lg` on `card`:

- **‹** and **›** (xs muted `IconButton`s, "Previous meeting" and "Next meeting") either side,
  disabled at the ends of what is loaded;
- between them, centred, the meeting's day (14px medium, tabular: "Tue, Jun 23") and how far off it
  is (12px `subtle-foreground`: "Tomorrow", "6 days ago"). The series' next meeting starts that with
  **Next** in `date-today`; a cancelled one is struck through and says "Cancelled";
- with `menu`, the day is a button (a chevron after it, `accent` on hover and while open) that
  opens the series' meetings in a `Popover` as wide as the sheet's content, scrolling past 420px: a
  `SeriesTimeline`, and a way to the series itself.

It replaces the sheet's Date row: the day is the stepper's, and Time and Repeats follow under it.

- `startAt`: when the meeting is (a moved one's own start); `next`, `cancelled` as above.
- `onPrevious`, `onNext`: show the meeting before or after; a button is disabled without its own.
- `menu`: the popover's content. `defaultMenuOpen` draws it open, for pictures.
- Times read `useFormat('minute')`.

**Base UI:** `Popover` (Root, Trigger, Popup) for the list of meetings; the rest is the design
system's `IconButton`.
