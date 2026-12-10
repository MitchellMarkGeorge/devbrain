# ListToolbar

The toolbar of a list page (Tasks, Projects, Notes), in a `PageToolbar`: which items are shown at
the start, the controls that change that and how they are drawn at the end.

## The Quiet header (step 2.7; the pages move to it in phase 3)

A row for choosing, and a row for what is chosen (audit **F7**):

- **`ListViews`** — the views as plain words (Open, Upcoming, Completed, All; a project's tabs),
  13px medium in `muted-foreground`, the current one in `foreground-strong` on the control
  surface (`control-fill`, `control-edge`, `shadow-control`, a capsule). No counts: each group
  counts its rows. The surface is one element shared between the words (Motion's `layoutId`), so
  choosing another view slides it there in `duration-medium` on `ease-move`; the list below
  changes at once. Pointing at another word gives it the `hover` fill. A `role="group"` of
  buttons with `aria-pressed`.
- **`ListFilterButton`** and **`ListDisplay`** at the row's end: buttons on the control surface
  with their labels, "Filter" and "Display".
- **`ListFilterRow`** — the filters that are set, on a row of their own under the views, only while
  any are. A chip each, on the control surface as a 26px capsule: "Priority **High**" (the
  field's name in `muted-foreground`, its value in `foreground-strong` medium) opening the
  field's values, then its ×. Then "+ Filter" (the Filter menu) and, at the row's end, "Clear",
  both quiet 12px words that take the `hover` fill. The row wraps rather than hiding chips behind
  a count, so the reason a list is short is always in view.
- **Motion.** The views' surface slides in `duration-medium`; hover fills in `duration-fast`.
  Under reduced motion the surface is at the chosen view at once (story **Reduced motion**).

## Today's toolbar

Until the pages move, they draw these pieces, all 28px buttons:

- **`ListStatusChip`** — "Status Open". First in the row and always there (a list always has a
  status scope, so the chip has no ×). Its menu is one choice: the scopes that span several
  statuses (Open, All; Active, All), a separator, then each status alone. Notes have no status:
  their chip is the note's type, "Type All" (`label="Type"`), with All, then Standalone, Task
  notes and Event notes (what the note is linked to). So every list page starts with one chip
  that picks one value, and it is not one of the filters: "Clear" leaves it alone.
- **`ListFilters`** — at the start, after Status: a chip for each filter that is set. A chip is
  "Priority High, Medium" joined to its ×: its value opens its field's values straight away (no
  "Any": the × removes the filter); a long value is cut with "…". The chips are in the fields'
  order, whatever order they were set in. With no filter set it draws nothing. A chip filtered to
  one value leads with that value's own icon (a project's folder in its colour, a priority's
  gauge, a status's circle); with several values, or a value that has no icon, it keeps the
  field's. The Status chip does the same: one status alone shows its icon, a scope (Open, All)
  the chip's own.
- **`ListFilterButton`** — at the end, before Display: the Filter button, its icon and "Filter"
  on the control surface, the same whatever is set. Its
  menu has an item for each field, with what the field is filtered to before its chevron
  ("Priority High ›"), opening the field's values in a submenu: "Any" first, which removes the
  filter. A field whose values are the user's own (projects) gets a search row in its menus
  (`search`) and draws each value's own glyph (a project's folder in its colour). "Clear filters"
  ends the menu while a filter is set. A page gives both pieces the same fields.
- **`ListDisplay`** — "Display Priority". One popover: the layout as a full-width switch (List,
  Board; List, Cards), then "Group by" and "Sort by" as selects, the sort with a button for its
  direction. The button's value is what orders the page: the sort, or the layout when it orders
  itself. A layout with nothing else to set (the board) shows a line saying so (`note`) in place of
  the rows.

A field holds one value or several (`ListFilterField`):

- **One value** (the default: Due, Source; a note's Edited and Has tasks). Its values are a choice of one: radio items, each
  drawing a radio button. `value` is the value or `undefined`.
- **Several values** (`multiple: true`: Priority, Project), meaning "any of
  these". Its values tick on their own: checkbox items, each drawing a checkbox. "Any" in the
  submenu unticks them all. `value` is a list, empty when the filter is not set, and `onChange`
  gets the new list in the options' order. Unticking the last value removes the filter and its
  chip. The chip, the menu's item and the tooltip summarise it the same way: one value's label
  ("High"), two side by side ("High, Medium"), and from three the first and how many more
  ("High +2"). The text is cut with "…" when it is long; "+2" never is.

A value's control comes before its icon (`DropdownMenu`'s `indicator="control"`), so the kind of
choice shows before anything is picked. Picking a value never closes the menu, in either kind of
field: several values, and then other fields, are set in one visit, and the list behind the menu
updates as they are. The menu closes on Escape or a click outside it.

A field is one filter however many values it holds: one chip.

Rules:

- The toolbar has no "New …" button: the title bar's New creates. The exception is a project's
  Tasks tab, which keeps New Task after Display because it files the task in that project.
- Order at the start: Status, the chips, "+2" for the chips that don't fit, then "Clear" at the
  row's end. At the end: the Filter button, then Display. Nothing else goes in either.
- The Filter button is with Display, away from the chips, and never changes: adding a filter
  draws its chip at the other end of the row, so the button does not move and its menu stays under
  the pointer while values are ticked.
- The toolbar is always one row. `ListFilters` takes the room left after Status, and its chips
  follow three rules:
  1. A chip is as wide as its text: nothing caps a long value while there is room for it.
  2. When the row is short, the chips shrink and their value text is cut with "…". The row's
     flex layout shares the room out, a long value giving way more than a short one, and no chip
     goes below a few letters of its value.
  3. When the chips don't fit even so, they are hidden, from the end, behind an outline "+2"
     after the last chip shown (how many are hidden). Its menu has the hidden fields, each
     opening its values in a submenu, so a hidden filter is still two clicks away; it comes back
     as a chip when there is room (the window widens, or a chip before it is removed).
- A chip of two values cut so short that the second no longer shows ("High…") says "High +1"
  instead, so it still says there is another value.
- While a menu of the row is open (a chip's, or the "+2" marker's), the number of chips shown is
  held: ticking a value there changes what a chip says, and a chip that hid then would take its
  open menu with it. The row is laid out again when the menu closes.
- A hidden chip stays in the row, unseen and absolutely positioned, so it takes no room but keeps
  its own width. How many chips fit is then counted from the page as it is each time the filters or
  the row's width change, with no widths remembered that could go stale. Being unseen also takes a
  hidden chip out of the accessibility tree and the tab order.
- A chip is a `ButtonGroup` of two outline buttons. (`ButtonGroup` squares corners by `data-slot`,
  not by position, so the chip keeps its shape while its menu is open.)
- While a filter is set, a quiet "Clear" sits at the end of the filters' row, just before Display,
  and removes them all, the hidden ones too, as "Clear filters" in the menu does. It leaves
  Status alone.
- In a compact window (`compact`) Status and Display keep their names and drop their values
  (`Button`'s `hideValue`; Status draws pressed while it is off its default), which leaves the
  chips more room.
- The page owns the state (its URL's search params); the pieces are controlled. A status equal to
  the page's default leaves the URL.
- `defaultOpen` draws a menu open for a picture; the app never sets it.

Stories: `Lists/ListToolbar`; in a page, `Screens/Tasks` and `Screens/Menus/Toolbar menus`.
`lists/ListToolbar/fixtures.tsx` gives stories each page's toolbar over sample choices.

**Base UI:** `Menu` (Status, Filter and the chips, with `Menu.SubmenuRoot` for a field and `Menu.FilterProvider` for its
search row), `Popover` and
`Select` (Display), `ToggleGroup` (the layout switch).
