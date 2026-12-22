# ProjectList

A virtualized list of `ProjectRow`s: the Projects page's list view (Figma `7158:15157`) over every
project in a workspace, as `NoteList` is the Notes page's. It is its own scroller: give it a
height to fill (`flex: 1` in a column), and it draws only the rows in view, about ten either side.
Rows are `row-height` (36px), so the virtualizer's estimate is exact.

`<ProjectList ref={list} projects={projects} onOpen={open} onEndReached={fetchNextPage} />`, where
`projects` are core's `ProjectListItem`s as they are (`ProjectListRow`: a `ProjectRow`'s fields, the
`id`, and the `stats` its progress bar reads).

- **Grouped** (the Projects page's All view, by status): pass `groups` in place of `projects`, each
  `{ id, heading, projects, footer? }`, where `heading` is a `GroupHeading` and `footer` a "Show
  more" row or a skeleton while the group loads. Headings and rows are one list, as in `TaskList`:
  every heading sticks to the top as it reaches it (on `--list-ground`, the `panel` by default),
  with `group-gap` above every heading but the first, and a row focused with ↑ lands below it.
  `showStatus={false}` leaves each row's status pill out, as its heading names it. Selection spans
  the groups.

- **Its end.** Scrolled to the end, the last row stops `endSpace` (8px, `space-2`) above the list's foot rather than flush with it, as `TaskList`'s does; `endSpace={0}` for one drawn inside a page.
- **Paging.** `onEndReached` fires once the last drawn row comes within `endReachedThreshold` (20)
  of the end, once per length of the list: where a page calls `fetchNextPage()`.
- **Focus.** The focused row is kept as a project id, so it survives scrolling away; the list is
  one tab stop (the focused row, or the list while that row is out of view). It binds no keys but
  a row's Enter (`onOpen`) and X: the app's keymap moves focus and selects through its `ref`
  (`ProjectListHandle`, a `ListKeyTarget` for `useListCommands`).
- **Selection**, as `TaskList`'s: each row's checkbox shows on hover and focus, and on every row
  while anything is selected; selected rows next to each other join into one block. X on the
  focused row toggles it. Controlled with `selected` and `onSelectedChange` (project ids), or not,
  with `defaultSelected`. The list draws no `SelectionBar`: the page puts one over its bottom with
  the actions projects have.
- **Leaving and entering.** As `TaskList`'s: `leaving` (project ids) keeps each of those rows listed
  while its height closes up, then calls `onLeft(project)` for the page to drop it (moved to trash,
  filtered out by an edit); `entering` (project ids) opens new rows to their height. The page gets
  them from `useRowPresence`.
- **Menus.** `rowMenu(project)` gives a row's right-click menu items: each row is the trigger of
  its own menu (`ItemContextMenu`), so a right-click between or below the rows opens nothing. Each
  row also carries `data-project-id`.
- **Accessibility.** `role="grid"` with `aria-rowcount` (pass `rowCount` when a count knows the
  total) and `aria-rowindex` on each drawn row.
- Stories: `Default`, `Selected`, `Long` (1,000 rows), `Grouped` (by status).

**Base UI:** No Base UI part: plain markup in a `ScrollArea`.
