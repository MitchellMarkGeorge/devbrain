# SeriesStrip

The series one meeting of a repeating event belongs to, in that meeting's sheet. **Draft:** mocked
in `Screens/Meeting series` to settle the UI; nothing loads it yet.

Each meeting of a series has its own note and linked tasks, and the series has its own too, for
what carries from one meeting to the next (a standing agenda). The strip is how a meeting reaches
the series: it takes the place of the sheet's Repeats row, under Date, Time and Meeting, and a
click shows the series in the sheet. There is no list of the series' meetings; the calendar is
where they are.

A full-width button, `card` with the `edge` outline and `radius-lg`, 8px in (12px on the left):

- the event's `ColourBar` (32px tall), in its own colour or else its calendar's;
- its title (14px medium `foreground-strong`) over how it repeats and when, in the Repeats row's
  words (12px `muted-foreground`): "Every week on Tuesday · 10:30 – 11:00 AM". Both are cut
  with "…";
- "Series" (12px `subtle-foreground`) and a chevron, saying where the click goes.

It fills with `accent` on hover; focus draws the `ring`. It is drawn the way the note sheet's strip
draws the meeting a note is for, so the two read as one kind of link.

- `title`, `repeats`, `times` (left out for an all-day series), `color`.
- `onClick`: shows the series.

**Base UI:** No Base UI part: a native button.
