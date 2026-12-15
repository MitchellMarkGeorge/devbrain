# Quiet: the building blocks

The controls and overlays of the "Quiet" direction (see the [audit](../../audit-2026-12.md)):
buttons, segmented controls, fields, checkboxes, radios and switches, menus, popovers, tooltips,
dialogs, hover cards, toasts, sheets, the command palette, the date range picker and empty
states. The Tasks page prototype
(**Proposals/Quiet/Tasks**) is the foundation; these come out of it and it uses them.

They are a proposal, drawn as stand-ins in Storybook (**Proposals/Quiet/Building blocks**, dark and
light, in two sheets) and in place on the Tasks page (**Tasks — quiet**: a row's menu, a pill's
picker, creating a task, an event's hover card, toasts, a task's sheet, ⌘K, empty states).
Behaviour stays with the design system's components; each part below names the one it would
restyle.

| Dark                                                         | Light                                                          |
| ------------------------------------------------------------ | -------------------------------------------------------------- |
| ![Building blocks, dark](building-blocks-dark.png)           | ![Building blocks, light](building-blocks-light.png)           |
| ![A row's menu, in place](tasks-row-menu.png)                | ![A pill's picker, in place](tasks-pill-picker.png)            |
| ![More building blocks, dark](building-blocks-more-dark.png) | ![More building blocks, light](building-blocks-more-light.png) |
| ![An event's hover card, in place](tasks-hover-card.png)     | ![Creating a task, in place](tasks-create.png)                 |
| ![Toasts, in place](tasks-toasts.png)                        |                                                                |

## Rules

1. **Shape says what a thing is.** A capsule acts: a button, a pill, a segment, a filter chip, a
   switch, a toast. A rectangle holds something: a field holds text, a checkbox a state, a menu or
   popover its choices, a dialog a task.
2. **One surface for what a click acts on.** Default buttons, pills, the current view, filter chips
   and the title bar's search (which keeps its 8px corners) are all the _control surface_: a fill a step above what it sits on, a faint edge
   that keeps the shape, and one small soft shadow that seats it. No bevel: a light line along
   the top and a lip along the bottom were tried and read as cartoonish. Tune it once and all of
   them follow.

   ![Flat (before), the control surface now, and the bevelled version that was dropped, dark](controls-dark.png)

   ![The same in light](controls-light.png)

3. **One primary per view, without colour.** The primary button is the text colour filled
   (`neutral-200` with `neutral-950` on it in dark, `neutral-900` with white in light). The accent
   stays for what is chosen (the selection, a switch that's on, focus), so it keeps
   one meaning. A drafted indigo primary was the loudest thing on the page and fought that.
4. **Overlays are the one glass.** Menus, popovers, tooltips, hover cards and toasts sit a step
   above the panel on a blurred, nearly opaque fill with a hairline ring and a soft shadow.
   Dialogs are too large for glass to stay calm: they are opaque. Nothing else is glass.
5. **Corners nest.** An overlay has 12px corners and 4px padding, so its items have 8px; a field
   has 8px; capsules are round.
6. **Dark mirrors light, depth included.** Every value below has a light twin at the other end of
   the scale, and dark gets its depth the way light does: a lifted thing is a step brighter than
   what's under it and casts a shadow; its edge only keeps the shape. A pill or button is drawn the
   same way in both: a fill a step off the surface, a soft edge (white 6% in dark, black 9% in
   light), and one small soft shadow. The
   sidebar's current page is a chip in both, and the panel lifts off the canvas by a ring as clear
   as light's hairline, with a highlight along its top in dark where light's shadow would show.
   Only what floats (menus, dialogs) casts a deep shadow.

## Tokens

The building blocks add these to the direction's tokens (`QuietBase.module.css`, as `tokens.json`
would hold them). Every colour is a Tailwind step, or white or black at an opacity.

| Token                      | Dark                                          | Light                                         |
| -------------------------- | --------------------------------------------- | --------------------------------------------- |
| `control-fill` / `-hover`  | white 3% / 5.5%                               | `white` / `neutral-50`                        |
| `control-edge` / `-hover`  | white 6% / 9%                                 | black 9% / 13%                                |
| `control-shine`            | none                                          | none                                          |
| `control-drop`             | 0 1px 2px black 30%                           | 0 1px 2px black 5%                            |
| `primary` / `-hover`       | `neutral-200` / `neutral-50`                  | `neutral-900` / `neutral-700`                 |
| `on-primary`               | `neutral-950`                                 | `white`                                       |
| `danger` / `danger-tint`   | `red-400` (6.2:1 on the overlay) / 12%        | `red-600` (4.8:1) / 8%                        |
| `overlay`                  | `neutral-900` at 88%, blurred 24px            | `white` at 92%, blurred 24px                  |
| `overlay-shadow`           | ring white 6%, highlight white 4%, black 60%  | ring black 8%, black 18%                      |
| `item-hover`               | white 6%                                      | black 5%                                      |
| `field-fill`               | white 3%                                      | `white`                                       |
| `segment-track` / `-thumb` | white 4% / 8%                                 | black 5% / `white`                            |
| `accent`                   | `blue-500` (5.3:1 on the panel)               | `blue-600` (5.2:1 on white)                   |
| `focus`                    | 2px of the panel, then 2px of the accent      | the same                                      |
| `check-edge` / `-hover`    | `neutral-600` (2.5:1) / `neutral-500` (4.2:1) | `neutral-400` (2.6:1) / `neutral-500` (4.7:1) |
| `on-accent`                | `white` (a check or dot on the accent)        | `white`                                       |
| `switch-off` / `-thumb`    | white 14% / `neutral-200`                     | black 14% / `white`                           |
| `dialog`                   | `neutral-900`, opaque                         | `white`                                       |
| `dialog-shadow`            | ring white 6%, highlight white 4%, black 70%  | ring black 8%, black 28%                      |
| `backdrop`                 | black 55%                                     | black 25%                                     |

### The control surface's variants

Three were tried. **Medium** is the one to build (the table above); **flat** is kept here as the
fallback, should medium read as too much in a busy list; **bevelled** was dropped.

| Variant            | Dark                                                                                        | Light                                                                      | How it read                                                      |
| ------------------ | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **Medium** (build) | fill white 3% / 5.5%, edge 6% / 9%, drop 0 1px 2px black 30%                                | white chip, edge black 9% / 13%, drop 0 1px 2px black 5%                   | A shape, not an outline, seated by one soft shadow               |
| Flat (fallback)    | fill white 1.5% / 4%, edge 7% / 10%, shine white 2% along the top, drop 0 1px 1px black 25% | white chip, edge black 9% / 13%, drop 0 1px 1px black 4%                   | Calm, but in dark the pills read as outlines                     |
| Bevelled (dropped) | fill white 3%, edge 6%, top light white 4.5%, drops black 35% and 20%                       | white chip, a black 2.5% lip inside its bottom edge, drops black 4% and 3% | Cartoonish: a top light and a lip read as an old-style 3D button |

Moving between them is a change to the five `control-*` values in each theme, nothing else: every
control reads them.

## Buttons (`ui/Button`, `ui/IconButton`)

- **Sizes:** 24px (`sm`, 12px text, 12px icon), 28px (default, 13px medium, 14px icon), 32px
  (`lg`). An icon button is a circle of the same height.
- **Variants:**
  - **Default:** the control surface, its label in the body colour. Toolbar buttons (Filter,
    Display), Cancel, most actions.
  - **Primary:** the text colour filled, with a 1px highlight along its top and a hairline of black
    at its edge. One per view: Create task, Join.
  - **Ghost:** no surface until pointed at, then the hover fill. Dense rows of actions, icon
    buttons in headers, "Clear".
  - **Destructive:** the control surface with red text; on hover the fill tints red and the edge
    turns red at 30%. Never a solid red; the irreversible confirmation is a dialog's job.
- **States:** hover (fill and edge a step up, label to the title colour), pressed (fill a step past
  hover), focus (the focus ring, outside the edge), disabled (45% opacity).
- **A shortcut** may follow the label in the secondary grey ("New task C", "Create task ⌘↵").

## Segmented control (`ui/ToggleGroup`)

A capsule track (`segment-track`) with 2px padding; segments are 24px capsules with 12px medium
labels; the current one is a thumb (`segment-thumb`, with the control's edge). For a quick choice
from a short set seen at once: List / Board, 12 / 24 hour. (The views on a list page are plain
words with the current one on the control surface, as there they lead the page; the calendar's
Day / Week / Month is a button with a menu, as its keys D, W and M are how it's mostly changed.)

## Fields (`ui/Input`, `ui/Textarea`, search fields)

A 28px rectangle with 8px corners: `field-fill` and the control's edge; 13px text, the placeholder
in the secondary grey, an optional leading 14px icon. Focus turns the edge to the accent at 80%
with a 3px ring of the accent at 22%; an invalid value does the same in red.

## Menus (`ui/DropdownMenu`, `ui/ContextMenu`)

- **The surface:** the overlay, 224px wide, 4px padding, 12px corners.
- **Items:** 28px, 8px corners, 8px of padding; a 16px icon in the secondary grey, the label in
  the body colour. Highlighted: the `item-hover` fill, the label to the title colour, the icon to
  the body colour.
- **At the end of an item,** in the secondary grey: its shortcut ("⌘D"), a submenu's chevron, or,
  for the current choice, a check in the title colour.
- **A glyph that is state keeps its colour:** the Status submenu draws each status's own icon in
  its colour.
- **Destructive items** (Move to trash) are red, label and icon, and highlight with the red tint.
  They come last, after a separator.
- **Labels** are 12px medium in the secondary grey; **separators** are a 1px `border` line inset
  8px, between groups only.
- **A submenu** opens beside its item, its top in line with the item's, overlapping the menu by
  6px.

## Popovers (`ui/Popover`, the pickers)

- **The surface:** the same overlay, 260px wide.
- **A picker** (project, status, priority, link, people) opens with its search as the first row: a
  32px field with no box, a hairline under it. Then the choices as menu items, the current one
  checked; creating ("New project") comes last, after a separator. Each choice shows what it is:
  a project's dot, a status's icon.
- **The date picker** offers quick choices first, each with the day it lands on at the end
  ("Tomorrow · Tue", "Next week · Jun 29"), then the month: 28px round days, today on the calendar's red chip (a white number on
  `now-indicator`, 4.8:1),
  the chosen day filled as a primary button, days of the months around it in the secondary grey
  at 55%.

## Tooltips (`ui/Tooltip`)

The overlay at its smallest: one 26px line, 8px corners, 12px text in the title colour, the
action's keys after it in the secondary grey. Tooltips follow the theme (light in light), as the
other overlays do; today's are dark in both.

## Checkboxes and radios (`ui/Checkbox`, the selection strip)

They hold a state, so they aren't the control surface. A checkbox is 16px with 4px corners, a
radio its round twin.

- **Subdued at rest, found when needed:** the edge rests a step off the middle of the scale
  (`neutral-600` in dark, `neutral-400` in light, about 2.5:1) and comes up to `neutral-500` on
  hover and focus (4.2:1 and 4.7:1, over the 3:1 WCAG asks of a control's boundary). In a list the
  checkbox only shows on a pointed-at, focused or selected row, so it is at full strength whenever
  it is there to be found; a settings checkbox always has its label beside it.
- **Checked, mixed or chosen takes the accent,** as a switch that's on: `accent` (`blue-500` in
  dark, `blue-600` in light) with a white mark (`on-accent`): a 12px check, a dash, a 6px dot. The
  accent means chosen, and a checked box is chosen.
- **In a list** the checkbox sits in a 16px strip before the status, 8px from the row's edge (it
  stays in its column when a subtask steps in), and shows on a pointed-at, focused or selected
  row, then on every row once any is selected (story **Tasks — quiet, selected**).
- **States:** hover and focus bring the edge up; focus adds the focus ring; disabled is 45%.

## Switches (`ui/Switch`)

A 28 × 16 capsule with a 12px thumb. Off: `switch-off` with the thumb in `switch-thumb`. On: the
accent, the thumb white (3.1:1, over the 3:1 a control needs), sliding 12px in `duration-normal`.
A switch changes a setting at once; a setting's row is its label (body colour) and hint (secondary
grey), the switch at the end.

## Dialogs (`ui/Dialog`, `ui/ConfirmDialog`, the create dialogs)

- **The surface:** opaque `dialog` with 16px corners, 20px padding, `dialog-shadow`, over a
  `backdrop`; centred on the window, hanging 160px from its top (create dialogs 140px), as today.
- **Inside:** the title (15px semibold) and what it means (13px, secondary grey); the body; then
  the actions at the end of the last row: Cancel (default), then the action. No footer band:
  space separates them.
- **What can't be undone is confirmed** ("Delete 3 tasks forever?" from Trash). Moving to Trash
  is confirmed while "Ask before moving to trash" is on (its default, so you can stop yourself),
  with the primary button, as nothing is lost; either way it offers Undo in a toast. A destructive
  confirmation's action is the destructive button tinted at rest (`danger-tint`, the red edge),
  never solid red, and takes no ↵.
- **The create dialog** is 560px: the title as a large borderless field (17px medium), a quiet
  description field, the properties as 24px pills on the control surface (unset ones in the
  secondary grey, "Link"), then "Create more" (a switch) at the start of the last row and Cancel
  and the primary ("Create task ⌘↵") at its end.

## Hover cards (`entities/EntityHoverCard`)

A popover with no search, 340px, 12px padding, shown after a pointer rests on a pill:

- **A task:** its status and title, its source, project and due date as pills, the start of its
  description (two lines), then, under a hairline, its subtasks ("3 of 4 subtasks done").
- **An event:** its calendar's colour bar and title, when ("Today, 10:30 – 11:00 AM · In 42m"),
  then who and which calendar, with Join (a small default button) while it's on or about to be.

## Toasts (`ui/Toast`)

The overlay as a 40px capsule, like the selection bar, at the window's bottom right, 20px in;
toasts stack upwards 8px apart, so they never meet the selection bar at the bottom centre. Each
is an icon in its state's colour (done in `status-completed`, failed in `danger`, working in the
secondary grey), what happened, one small default button with its keys ("Undo ⌘Z", "Retry") and
a ghost close. One line of title; a wrapped one takes 12px corners as one with a description does.
Toasts with an action, and errors, stay 8s; the rest 5s. When to toast, and how one reads:
`Toast.md`.

## Sheets (`ui/Sheet`, `sheets/TaskSheet`, `NoteSheet`, `EventSheet`)

A second panel docked beside the page (story **Tasks — quiet, a task's sheet**, dark and light),
`sheet-width` (380px) and 8px from the page, the page narrowing beside it; in a compact window it
floats over the page instead, as today, with the overlay's shadow.

- **The surface:** the panel's own (`panel`, its ring and soft shadow, 12px corners): a sheet is a
  page beside the page, not a dialog.
- **The header,** 44px: the item's source as a pill (a task's provider and key), then the sheet's
  actions as ghost icon buttons: Open as page, Favorite, More, Close.
- **The body,** 20px in, scrolling under the header: the title (20px semibold, edited in place);
  the properties as rows, an 88px name in the secondary grey and a value that opens its picker
  (a row-shaped hover, its glyph or colour inside; an empty one invites, "Add start date"); the
  description; then the item's sections, each a 13px medium heading with its count and a ghost
  "+": subtasks as 32px compact rows (done ones dimmed), the task's note as a rectangle with the
  field's fill and edge.
- **The open item's row** in the list keeps the hover fill while its sheet is open.

## Command palette (`ui/Command`, the search dialog)

⌘K (stories **Tasks — quiet, ⌘K**, dark and light):

- **The surface:** a dialog's (opaque, 16px corners, the dialog's shadow), 600px wide, hanging
  120px from the window's top over the backdrop, centred on the window.
- **The search first:** a 52px field with no box, 15px text, the search icon and an "Esc" key at
  its end.
- **The scopes** (All, Tasks, Notes, Projects, Events) as plain words under it, the current one on
  the control surface; Tab moves to the next. A hairline under them.
- **Results grouped by kind** under 12px labels: 36px rows with the item's glyph (a status in its
  colour, a note, a project's dot), the title with the match in the title colour and semibold,
  where it sits in the secondary grey, and its key or date at the end. The first is highlighted.
- **Actions last:** what can be done with the query ("Create task “pkce”" with ⌘↵).
- **The foot,** 36px under a hairline: the keys (↑↓ Move, ↵ Open, ⇧↵ Open beside, Tab Next scope).

## Date range picker (`ui/DateRangePicker`)

For a task's start and due dates, a project's dates (sheet **date range, empty states**):

- **The overlay,** with quick ranges in a 160px column at its start (Today, This week, Next 7 days,
  Next 2 weeks, This month, Next month; then Custom, checked while the dates are your own), a
  hairline, then the main part.
- **The two dates as fields** first, so either can be typed ("Mon, Jun 22" → "Fri, Jul 3"); the one
  being set has the focus ring.
- **Two months side by side,** the previous and next arrows at their outer corners. The range's
  ends are the primary's ink, as the due date picker's chosen day is; the days between sit on a
  band of `item-hover`, which runs out of the ends towards each other and rounds at a week's edge.
  Today keeps its red chip unless it is an end.
- **The foot,** under a hairline: how long it is ("12 days", counting both ends), then Cancel and
  Apply (primary, ↵).

## Empty states (`ui/EmptyState`)

Centred where the content would be, a little above the middle (stories **Tasks — quiet, no tasks
yet**, **nothing matches**, **⌘K with no results**). They keep the design system's own drawings and
its rule for when to use them (`docs/design-system/components/EmptyState.md`), which already suit
the direction:

- **Nothing to show** (nothing yet, nothing matching, nothing found) takes the `EmptyIllustration`
  for it: one object in outline, 80 × 64, the secondary grey at 1.5px, no colour: `checklist` for
  no tasks (and nothing left today), `filter` for filters that hide everything, `search` for a
  search with no results. Its sheets are filled with the surface under them: the panel on a page,
  the dialog's surface in ⌘K (`--empty-illustration-surface`).
- **A read that failed** ("Tasks couldn't be loaded", with Retry) keeps the icon in a 40px tile,
  here on the control surface with 12px corners, so a failure never looks like an empty list.
- **The title** (14px medium) says what isn't here ("No open tasks", "No tasks match these
  filters"); **one line** in the secondary grey says how it gets here or what to try ("Tasks you
  create, and those synced from Linear, show up here."); **one action**, a default button with its
  keys ("New task C", "Clear filters").
- **Filters that match nothing** keep their chips in the header, so the reason is in view.
- **An empty group** is left out of a grouped list (decided in the 4.4 review: no list drew the
  proposed "No tasks in ML Platform" row, so it was removed); a board's empty column says so in
  one quiet line.
- **⌘K with nothing found** shows the `search` drawing at 64 × 52 and says so ("No results for
  “rotate keys”"), then still offers what can be done with the query, the first highlighted.

## What is next

The component set is complete. Next are the pages built from it: the task page, Home, the calendar,
notes and projects, each starting from the Tasks page's frame.
