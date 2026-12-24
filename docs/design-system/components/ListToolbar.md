# ListToolbar

The header of a list page (Tasks, Projects, Notes, a project's tabs), in a `PageToolbar`: which
items are shown at the start, the controls that change that and how they are drawn at the end, and
under it the filters that are set, in a bar.

## The header

A row for choosing, and a row for what is chosen (audit **F7**):

- **The views** are a `ToggleGroup variant="views"`: plain words (Open, Upcoming, Completed, All;
  Active, Not started, On hold, Completed, All; a project's tabs), the current one on the control
  surface, sliding to the one chosen. No counts: each group counts its rows. See `ToggleGroup`.
  Notes have no views: their header starts with New note.
- **`ListFilterButton`** and **`ListDisplay`** at the row's end: buttons on the control surface
  with their labels, "Filter" and "Display".
- **`ListFilterRow`**: the filters that are set, in a bar of their own under the views, only
  while any are. The bar is a band in the groups' colour (`group-band`, no edge,
  `radius-xl`, 4px of padding, so one line of chips is `group-height` tall), so it reads with the group headings under it, holding a chip each, then "+" (the Filter menu, named "Add
  filter") and, at the bar's end, "Clear" in `foreground-strong` medium. The chips wrap inside the
  band rather than hiding behind a count, so the reason a list is short is always in view; "Clear"
  stays at the band's top.

### The chip

Rounded, though less than the capsules of the views, Filter, Display and the rows' pills, so the
filters read as their own thing: `control-sm` (24px) tall on the control surface with `radius-lg`
(8px) corners, in segments parted by 1px lines in `control-edge` its full height: "[icon] Priority
│ **High** │ ×". The corners nest: the chip's 8px and the 4px around it make the band's
`radius-xl` (12px). "+" and "Clear" take the chip's radius.

- **The field:** its icon (`ListFilterField.icon`) at 12px in `muted-foreground` and its name in
  `foreground-strong`, regular weight, 4px apart, 8px in. Never cut.
- **The value:** its words in `foreground-strong` medium (the weight tells it from the field), cut with "…" past 200px; "+2" never is.
  It draws no glyph of its own (no status circle, priority bars or project colour): the field's
  icon is the chip's one picture, and the value's glyphs stay in the menus.
- **No operator.** A filter has no "is" or "is not", so the chip draws no word between the field
  and its value.
- **Two targets:** the field and the value are one button opening the field's values; the × (a 24px segment) removes the filter. The chip is a group named "Priority filter", its button
  "Priority High" (its words: the icon is hidden), its × "Remove Priority filter".
- Hovered, or while its menu is open, a segment takes `control-fill-hover`.

The proposals behind it: `proposals/segmented-filter-bar/` (the bar) and
`proposals/quiet/filter-chips.md` (the field's icon, no value glyphs).

- **Motion.** The views' surface slides in `duration-medium` (`ToggleGroup`'s); hover fills in
  `duration-fast`. Under reduced motion each is at once (story **Reduced motion**, on the Motion
  toolbar's `reduce`).

## The pieces

- **`ListFilterButton`**: the Filter button, its icon and "Filter" on the control surface, the same
  whatever is set. Its menu has an item for each field, with what the field is filtered to before
  its chevron ("Priority High ›"), opening the field's values in a submenu: "Any" first, which
  removes the filter. A field whose values are the user's own (projects) gets a search row in its
  menus (`search`) and draws each value's own glyph (a project's folder in its colour). An
  option's `color` tints an icon from `ui/icons`, in the menus (Overdue). The app
  may answer that search itself (`query`, `onQueryChange`): the menu then shows `options` as
  given, which are what the app found (the values filtered to among them, so they keep their
  labels), and says "Searching…" while `searching`. "Clear filters" ends the menu while a filter
  is set. A page gives it and `ListFilterRow` the same
  fields.
- **`ListDisplay`**: "Display". One popover: the layout as a full-width switch (List, Board; List,
  Cards), then "Group by" and "Sort by" as selects, the sort with a button for its direction. A
  layout with nothing else to set (the board) shows a line saying so (`note`) in place of the rows.
  The button reads "Display" whatever is set, a plain button as Filter is.

A field holds one value or several (`ListFilterField`):

- **One value** (the default: Due, Source; a note's Edited and Has tasks). Its values are a choice
  of one: radio items, each drawing a radio button. `value` is the value or `undefined`.
- **Several values** (`multiple: true`: Priority, Project), meaning "any of these". Its values
  tick on their own: checkbox items, each drawing a checkbox. "Any" in the submenu unticks them
  all. `value` is a list, empty when the filter is not set, and `onChange` gets the new list in the
  options' order. Unticking the last value removes the filter and its chip. The chip, the menu's
  item and the tooltip summarise it the same way: one value's label ("High"), two side by side
  ("High, Medium"), and from three the first and how many more ("High +2"). The text is cut with
  "…" when it is long; "+2" never is.

A value's control comes before its icon (`DropdownMenu`'s `indicator="control"`), so the kind of
choice shows before anything is picked. Picking a value never closes the menu, in either kind of
field: several values, and then other fields, are set in one visit, and the list behind the menu
updates as they are. The menu closes on Escape or a click outside it.

A field is one filter however many values it holds: one chip.

Rules:

- The header has no "New …" button, but the Notes page's New note at its start: the title bar's
  New creates.
- The Filter button is with Display, away from the chips, and never changes: adding a filter draws
  its chip in the bar under it, so the button does not move and its menu stays under the pointer
  while values are ticked.
- The header is 8px in from the panel's edges, as the list under it is: the current view's
  surface, Display and the filters' bar end where the groups' bands do. A project's tabs keep the
  same inset on every tab.
- The view is not one of the filters: "Clear" leaves it alone.
- The page owns the state (its URL's search params); the pieces are controlled. A view equal to
  the page's default leaves the URL.
- `defaultOpen` draws a menu open for a picture; the app never sets it.

Stories: `Lists/ListToolbar` (**Chips** for a chip of each kind); in a page, `Screens/Tasks`, `Screens/Lists` and `Screens/Menus/Toolbar
menus`. `lists/ListToolbar/fixtures.tsx` gives stories each page's header over sample choices
(`DemoHeader`, and `DemoToolbarEnd` for its end alone).

**Base UI:** `Menu` (Filter and the chips, with `Menu.SubmenuRoot` for a field and
`Menu.FilterProvider` for its search row), `Popover` and `Select` (Display), `ToggleGroup` (the
views and the layout switch).
