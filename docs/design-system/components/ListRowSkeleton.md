# ListRowSkeleton

A `ListRow` while its list loads, drawn on `ListRow`'s own grid and classes (`ListRow.module.css`), so each placeholder sits where the row's part will and a change to the row's grid moves its skeleton with it: the 24px checkbox slot (empty), the glyph's square (`iconSize`, 14px, or 16px for a task's status in Trash) in the 24px slot 32px in, a 12px title bar (`titleWidth`, 200px by default) and an excerpt's bar after it (`excerptWidth`, none by default), then on the right a 20px pill per width in `pills` and a 40px bar right-aligned in the meta's column (`metaWidth`, 60px; `meta={false}` leaves it out). 36px tall, as the row; nothing in it reacts to the pointer.

Rows built on `ListRow` set it up as they are: `NoteRowSkeleton`, `ProjectRowSkeleton`, `TrashRowSkeleton`. Stack them with no gap and vary the widths row to row, so the placeholders read as a list rather than one row repeated. A list shows them under its real header once its read has run 150ms (README, "Loading"). A list of tasks uses `TaskRowSkeleton`.

**Base UI:** none; plain markup over `Skeleton`.

**Motion.** `Skeleton`'s pulse.
