# TaskNoteRow

An item's note as a row (an event's note in its sheet; a task's sheet draws a `TaskNoteCard`, its page a "Task note" pill), drawn as a "Mentioned in" row is (`MentionRow`'s
anatomy), so the page's rows read alike: 32px, 8px in from the sides, 6px corners, a grid of named
areas (`glyph`, `title`, `time`, 8px apart).

- **Glyph**: the 14px file icon in a 20px slot, in `muted-foreground`.
- **Title** in 13px `foreground`, cut to one line.
- **When it was edited** (`updated`), right-aligned in 12px tabular `muted-foreground`: "2h ago", "Yesterday", "Jun 18".
- **No preview text**, as a mention row has none.
- The whole row is one button that opens the note (on its own page). Hover fills it with `hover`, at 8px corners (`radius-lg`); keyboard focus is the hover fill outlined in `focus-ring` (an inset 1px ring), as a list's rows (`TaskRow`, `ListRow`).

The task sheet keeps `TaskNoteCard`, whose pills (the note's project, its linked tasks) suit a
column without a rail. A task with no note shows no row: "Task note" is in the page's
"+ Add" and "…" menus.
