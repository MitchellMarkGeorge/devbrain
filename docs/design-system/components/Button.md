# Button

A button on the control surface, the one recipe for everything a click acts on that isn't a row: a fill a step above what it sits on (`control-fill`), a hairline edge drawn as an inset shadow (`control-edge`) and one small soft shadow that seats it (`shadow-control`). Every button is a capsule (`radius-full`): a capsule acts, a rectangle holds something.

- `variant`:
  - `default`: the control surface, its label in the body colour (`foreground`). Toolbar buttons (Filter, Display), Cancel, a filter chip, most actions.
  - `primary`: the text colour filled (`primary`, with `on-primary` on it: `neutral-300` and `neutral-950` in dark, `neutral-900` and white in light), with `shadow-primary`'s highlight along its top and hairline of black at its edge. **One per view**: Create task, Join, a dialog's confirm. The accent stays for what is chosen (selection, a switch that's on, focus), so it is never a button's fill.
  - `ghost`: no surface and its label in the secondary grey (`muted-foreground`) until pointed at, then the `hover` fill and the title colour. Dense rows of actions, icon buttons in headers, "Clear".
  - `destructive`: the control surface with `danger` text; pointed at, its fill tints `danger-tint` and its edge turns `danger` at 30%. Never a solid red: the irreversible confirmation is a dialog's job.
  - `destructive-ghost`: `danger` text with no surface, tinted on hover with no edge, as a menu's destructive item is: a sheet footer's "Delete event".
  - `link`: text alone in `muted-foreground`, lifting to `foreground` ("View all tasks →").
- `size`: `sm` 24px (12px text, 12px icon, 10px sides), `default` 28px (13px medium, 14px icon, 12px sides), `lg` 32px (14px sides); `icon` and `icon-sm` are circles of 28 and 24. Icon-only buttons are `IconButton`s, which always have a label.
- `keys`: the button's shortcut, written as on macOS ("⌘↵"). It is the button's `aria-keyshortcuts` and nothing else: **a button never draws its shortcut** (`docs/copy.md`). The key still works; menus, tooltips, the ⌘K search and the shortcuts list are where keys are shown.
- **States:** hover (and while its menu or popover is open, `data-popup-open`): fill and edge a step up (`control-fill-hover`, `control-edge-hover`), the label to `foreground-strong`. Pressed: the fill a step past hover (`control-fill-pressed`) and the button at 97% while held; a menu trigger stays put as its menu opens. Focus: `shadow-focus`, 2px of the panel then 2px of the accent, outside the edge. Disabled: 45% opacity.
- A default or ghost toggle that is on (`aria-pressed`, or `data-pressed`) keeps the pressed fill, as a toolbar filter that is set does in a compact window (`active`).

**Base UI:** `Button` (`@base-ui/react/button`). Use its `render` prop where shadcn uses `asChild`; set `nativeButton={false}` when rendering a non-button element. Rendered as a link (`render={<Link />}`, for navigation such as Welcome's "Create workspace"), it looks the same as a button: no underline. Styles key off `data-disabled`, `data-popup-open` and `data-pressed`.

- `value` (DevBrain Nova Lists): the current choice after the label, for toolbar buttons: "Status Open", "Display Due date". The label turns `muted-foreground` at 400, the value stays `foreground` at 500. `hideValue` keeps that label look and hides the value (still read out) for the compact toolbar of a narrow window: "Status", "Display"; the value moves to the button's tooltip. `active` says the choice is set away from its default: while the value is hidden, the button draws on (`data-pressed`), so the compact toolbar still shows it.

**Motion:** hover fades the fill, edge and label in `duration-fast` (100ms); a press scales to 97% (`press-scale`) in `duration-instant` (80ms, `ease-out`); the focus ring appears at once. Under reduced motion every duration is 0ms and `press-scale` is 1, so nothing moves (story `ReducedMotion`).
