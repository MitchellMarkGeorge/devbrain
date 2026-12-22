# NoteList

A virtualized list of `NoteRow`s: the Notes page's list view (Figma `7158:11693`) over every note in
a workspace. It is its own scroller: give it a height to fill (`flex: 1` in a column), and it draws
only the rows in view, about ten either side. Rows are `row-height` (36px), so the virtualizer's
estimate is exact.

`<NoteList ref={list} notes={notes} onOpen={open} onOpenEntity={openEntity} onEndReached={fetchNextPage} />`,
where `notes` are core's `NoteListItem`s as they are (`NoteListRow`: a `NoteRow`'s fields and the `id`).
`onOpenEntity` goes to every row, for its pills.

- **Groups.** Pass `groups` in place of `notes` (each an `id`, a `heading`, its `notes`, and
  optionally `collapsed` and a `footer` such as "Show more") and the headings and rows share the
  one virtualized list, as in a grouped `TaskList`: each heading sticks to the top as its group
  scrolls under it, and the next one covers it. The Notes page groups by when each note was last
  edited, with `GroupHeading`s that have no glyph and no "+" (stories **Grouped**, **Grouped
  selected**). Focus, ↑ ↓ and a Shift range move over the notes alone, across the groups; a
  heading breaks a selected block.
- **Its end.** Scrolled to the end, the last row stops `endSpace` (8px, `space-2`) above the list's foot rather than flush with it, as `TaskList`'s does; `endSpace={0}` for one drawn inside a page.
- **Paging.** `onEndReached` fires once the last drawn row comes within `endReachedThreshold` (20)
  of the end, once per length of the list: where a page calls `fetchNextPage()`.
- **Focus.** The focused row is kept as a note id, so it survives scrolling away; the list is one
  tab stop (the focused row, or the list while that row is out of view). It binds no keys but a
  row's Enter (`onOpen`) and X: the app's keymap moves focus and selects through its `ref`
  (`NoteListHandle`, a `ListKeyTarget` for `useListCommands`).
- **Selection**, as `TaskList`'s: each row's checkbox shows on hover and focus, and on every row
  while anything is selected; selected rows next to each other join into one block. X on the
  focused row toggles it. Controlled with `selected` and `onSelectedChange` (note ids), or not,
  with `defaultSelected`. The list draws no `SelectionBar`: the page puts one over its bottom
  with the actions notes have.
- **Leaving and entering.** As `TaskList`'s: `leaving` (note ids) keeps each of those rows listed
  while its height closes up, then calls `onLeft(note)` for the page to drop it (moved to trash,
  filtered out by an edit); `entering` (note ids) opens new rows to their height. The page gets
  them from `useRowPresence`.
- **Menus.** `rowMenu(note)` gives a row's right-click menu items: each row is the trigger of its
  own menu (`ItemContextMenu`), so a right-click between or below the rows opens nothing. Each row
  also carries `data-note-id`.
- **Accessibility.** `role="grid"` with `aria-rowcount` (pass `rowCount` when a count knows the
  total) and `aria-rowindex` on each drawn row.
