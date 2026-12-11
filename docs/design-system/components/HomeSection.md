# HomeSection

Home's one section (README "Home"), chosen by what comes up soonest, or else what you just did. It is built from the other pages' parts.

- **Header (28px):** the name in 13px medium `foreground-strong` ("Meetings", "Tasks", "Recent notes", "Projects due soon", "Recent projects", "Get started"), then `count` in `muted-foreground`, for how many there are in all ("Meetings 4", "Tasks 6"). At the end, `link`, a ghost sm `Button` with an arrow, to the section's page ("Calendar →", "Focus →" or "All tasks →", "All notes →", "All projects →"). Its capsule hangs out past the column as the rows do, so its label lines up with their right edge. "Get started" has no link. The header sits 4px above the rows.
- **Rows:** at most three. They hang 8px out to each side, as a list's rows do, so their text lines up with the name:
  - `HomeMeetingRow`s for meetings;
  - `HomeRow`s for projects;
  - the Tasks page's `TaskRow`s for tasks, in their `compact` form: no selection strip and no link pill;
  - `SetupRow`s;
  - or, for Recent notes, `HomeCards`: three small `NoteCard`s (`size="sm"`) in equal columns 12px apart, which keep to the column.
- **More:** `more` adds a line under the rows for what didn't fit ("3 more tasks today", "1 more meeting today"), in 12px `muted-foreground`, 4px below and 8px in.

**Base UI:** none. It is a `section` with a heading and a `Button`.
