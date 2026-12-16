# NoteRow

A note in the Notes list, on the shared 36px `ListRow`: the 14px file-text icon, the title ("Untitled" when it has none), its `preview` cut to one line in `muted-foreground` (it shortens first), the pills of what the note links to (its `link`, a task or an event, then its `project`, as `EntityPill`s at `size="sm"`) and when it was edited (`formatRelative`: "2h ago", "3 days ago") right-aligned in 60px (the widest, "11mo ago", is about 58px). It stays relative on purpose, unlike the task and project lists, which show the date: for a note, how recently it was edited is what matters. The checkbox fades in on hover; hover, selection and focus are `ListRow`'s (the `hover` fill, the `accent-tint`, the accent focus line). Its pills open their `EntityHoverCard` after about 400ms of pointing, from the `PillHoverCardsProvider` around the page.

`<NoteRow note={note} onSelect onOpen onOpenEntity />`, where `note` is core's `NoteListItem` as it is (`NoteRowData`: `title`, `preview`, `updatedAt`, `project`, `link`). A click on a pill calls `onOpenEntity` with its summary (pages pass the app's `useOpenEntity()`) and doesn't open the note.

**Motion.** `ListRow`'s: the fill and the checkbox in `duration-fast`. Story **Reduced motion**, on the Motion toolbar's `reduce`.

**Loading.** `NoteRowSkeleton`: `ListRowSkeleton` with the note's glyph, the title and a first line's bar (`excerptWidth`), a project's pill (`pill`, leave it off some rows) and the edited time's column (story **Loading**).
