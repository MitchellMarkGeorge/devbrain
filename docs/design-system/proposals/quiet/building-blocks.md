# Quiet: the building blocks

The controls and overlays of the "Quiet" direction (see the [audit](../../audit-2026-12.md)):
buttons, segmented controls, fields, menus, popovers and tooltips. The Tasks page prototype
(**Proposals/Quiet/Tasks**) is the foundation; these come out of it and it uses them.

They are a proposal, drawn as stand-ins in Storybook (**Proposals/Quiet/Building blocks**, dark and
light) and in place on the Tasks page (**Tasks — quiet, a row's menu** and **a pill's picker**).
Behaviour stays with the design system's components; each part below names the one it would
restyle.

| Dark                                               | Light                                                |
| -------------------------------------------------- | ---------------------------------------------------- |
| ![Building blocks, dark](building-blocks-dark.png) | ![Building blocks, light](building-blocks-light.png) |
| ![A row's menu, in place](tasks-row-menu.png)      | ![A pill's picker, in place](tasks-pill-picker.png)  |

## Rules

1. **Shape says what a thing is.** A capsule acts: a button, a pill, a segment, a filter chip. A
   rectangle holds something: a field holds text, a menu or popover holds choices.
2. **One surface for what a click acts on.** Default buttons, pills, the current view, filter chips
   and the current page in the sidebar are all the _control surface_: a faint fill and a hairline
   edge drawn as a shadow (a white chip with a hairline in light). Tune it once and all of them
   follow.
3. **One primary per view, without colour.** The primary button is the text colour filled
   (`neutral-200` with `neutral-950` on it in dark, `neutral-900` with white in light). The accent
   stays for what is current or chosen (the current page, the selection, focus, today), so it keeps
   one meaning. A drafted indigo primary was the loudest thing on the page and fought that.
4. **Overlays are the one glass.** Menus, popovers and tooltips sit a step above the panel on a
   blurred, nearly opaque fill with a hairline ring and a soft shadow. Nothing else is glass.
5. **Corners nest.** An overlay has 12px corners and 4px padding, so its items have 8px; a field
   has 8px; capsules are round.
6. **Dark mirrors light.** Every value below has a light twin at the other end of the scale.

## Tokens

The building blocks add these to the direction's tokens (`QuietBase.module.css`, as `tokens.json`
would hold them). Every colour is a Tailwind step, or white or black at an opacity.

| Token                      | Dark                                            | Light                         |
| -------------------------- | ----------------------------------------------- | ----------------------------- |
| `control-fill` / `-hover`  | white 2% / 5%                                   | `white` / `neutral-50`        |
| `control-edge` / `-hover`  | white 8% / 12%                                  | black 9% / 13%                |
| `control-shine`            | white 3% (1px, along the top)                   | none                          |
| `control-drop`             | none                                            | 0 1px 1px black 4%            |
| `primary` / `-hover`       | `neutral-200` / `neutral-50`                    | `neutral-900` / `neutral-700` |
| `on-primary`               | `neutral-950`                                   | `white`                       |
| `danger` / `danger-tint`   | `red-400` (6.2:1 on the overlay) / 12%          | `red-600` (4.8:1) / 8%        |
| `overlay`                  | `neutral-900` at 88%, blurred 24px              | `white` at 92%, blurred 24px  |
| `overlay-shadow`           | ring white 8%, highlight white 4%, black 60%    | ring black 8%, black 18%      |
| `item-hover`               | white 6%                                        | black 5%                      |
| `field-fill`               | white 2%                                        | `white`                       |
| `segment-track` / `-thumb` | white 4% / 8%                                   | black 5% / `white`            |
| `focus`                    | 2px of the panel, then 2px of the accent at 60% | the same                      |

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
from a short set that changes a view: Day / Week / Month, List / Board. (The views on a list page
are plain words with the current one on the control surface, as there they lead the page.)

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
  ("Tomorrow · Tue", "Next week · Jun 29"), then the month: 28px round days, today in the accent,
  the chosen day filled as a primary button, days of the months around it in the secondary grey
  at 55%.

## Tooltips (`ui/Tooltip`)

The overlay at its smallest: one 26px line, 8px corners, 12px text in the title colour, the
action's keys after it in the secondary grey. Tooltips follow the theme (light in light), as the
other overlays do; today's are dark in both.

## What is next

The same rules carry to the rest: checkboxes and switches (the control surface, the accent when on),
dialogs and sheets (the overlay's ring and shadow on the panel's colour, 16px corners), toasts (the
overlay as a capsule, like the selection bar), the command palette (a large popover with a field
first) and the hover card (a popover with no search).
