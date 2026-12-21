# TaskNoteCard

A task's note, under its subtasks in the task sheet (`layout="row"` and `density="compact"`, with "Edited 2d ago" as its `updated`; the full card is drawn by the Series screen; the task page draws its note as a "Task note" pill under the title, an `EntityPill` with the note glyph, which opens the note in the sheet beside the task): a card in the board card's recipe (`board-card`, an inset 1px `board-card-edge` and `shadow-board-card`, 8px corners, 12px × 16px padding, 12px gaps) laid out like a task row.

- **Row.** The 16px `muted-foreground` file icon, the note title in 13px medium `foreground-strong` (cut with "…", the full title in its tooltip), then on the right pills for the note's `project` (`EntityPill entity={{ type: 'project', title, color }}`, in the project's colour through `resolveColor`) and `tasksSummary`, then the edit time (`updated`: "2h ago", "Jul 1") in 12px tabular `muted-foreground`. The summary is a plain `EntityPill` with the `circle-check` icon ("2 tasks, 1 in progress"), the same pill the note editor shows under its title. `pills` adds more after them; the pills wrap 6px apart.
- **Opening.** The title is a button whose click area covers the whole card: clicking anywhere but the pills calls `onOpen`. The pills sit above it, so they stay clickable.
- **Layout.** `row` keeps one line; `stacked` puts the pills on a second line under the title (4px below it), with the icon and time centred on both lines, for a narrow side sheet; `auto` (the default) stacks when the card is narrower than 440px: a container query on the card (`@container task-note-card`), as it depends on the card's own width wherever it is placed, not the page's (README "Sizes").
- **`density="compact"`** (the task sheet): one 40px line among the sheet's rows, 12px in, the file icon 14px and 8px before the title, the title in a row's weight (regular, `foreground`), then "Edited 2h ago"; no pills. Story `Compact`.
- **States.** Hover fills it with `board-card-hover` (`duration-fast`); keyboard focus on the title rings the whole card (`shadow-focus`).

Without a note, the sheet shows no section: "Add task note" is in its "…" menu.

**Base UI:** No Base UI part: a `div` holding a `button` and `EntityPill`s.
