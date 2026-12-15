# SelectionBar

Floats over the bottom of a list while rows are selected: a capsule of glass (`overlay`, blurred
24px, `shadow-overlay`, `radius-full`), the only glass on a page. In it: the count ("3 selected",
13px medium, tabular), then the list's own actions, then the "more" and clear icon buttons (28px, 14px icons) in
`muted-foreground` until pointed at.

- **One component; each list passes its actions.** `actions` takes `SelectionBarAction`s: a
  ghost capsule (`selection-bar-action`, 30px) with its 14px icon in `muted-foreground`, its label in `foreground` and its
  key after it in 12px `muted-foreground` ("Status S"). Pointed at or with its menu open it takes
  the `item-hover` fill; pressed it scales to 97% (`press-scale`). An action that opens a picker is a menu's
  trigger: `<DropdownMenuTrigger render={<SelectionBarAction icon={Status} label="Status" keys="S" />} />`;
  Due date's is a `PopoverTrigger`, as it opens the `DatePicker`.
  The sets: tasks Status, Priority, Due date, Move (S, P, D, M); projects Status, Due date,
  Favorite (S, D, F); notes Move, Favorite and Move to trash (M, F, ⌘⌫). A key is shown only
  where the list's keymap binds it. `more` fills the "more" menu; a bar whose actions are all
  shown leaves it out with `showMore={false}` (Trash: Restore and Delete forever).
- **Keys.** It is Base UI's `Toolbar` (`Toolbar.Root`, drawn as Motion's `m.div`), so it is one
  Tab stop: ← → move between its buttons, wrapping (Base UI's toolbar has no Home and End, which
  the ARIA toolbar pattern leaves optional), and the one focused last keeps
  the stop. Every button in it is a `Toolbar.Button`: `SelectionBarAction` is one (so it only works
  inside a `SelectionBar`), and the bar's own "more" and clear buttons render through one. Esc with focus on it clears the
  selection, as Esc in the list does (`onClear`), and the page puts focus back on the list's row,
  as the bar is going (story **Keys**).
- **Showing and hiding:** keep it mounted and drive `open` (true while rows are selected). It
  rises 12px from the foot and fades in over `duration-medium` on `ease-out` as the first row is
  picked; after that only its count changes. Once the selection is cleared it sinks back and
  fades out in `duration-fast`, a third quicker, still showing its last count while it goes
  (Motion's `AnimatePresence`, as motion.md's "Building it" allows for this exit).
- **Placing it:** `floating` (the default) sticks it to the bottom of its scrolling list, 16px
  above the edge, centred. A page that places it itself passes `floating={false}`; on a page it
  sits 16px above the window's bottom edge, centred over the page, and a grouped list shows one
  bar for the whole page (`TaskList selectionBar={false}`). `TaskList`'s own bar takes
  `selectionActions` and `selectionMenu`.
- **Motion.** Rises in `duration-medium` on `ease-out`, leaves in `duration-fast`; an action's
  hover in `duration-fast` and press in `duration-instant`. Under reduced motion (Motion's
  `reducedMotion="user"`) it fades without moving and ends the same (story **Reduced motion**, on the Motion toolbar's `reduce`).

**Names.** A `SelectionBarAction`'s `keys` is drawn for the eye only (`aria-hidden`) and given as the button's `aria-keyshortcuts`, so the button is named "Status", not "Status S".
