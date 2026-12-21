# Popover

The floating surface pills and pickers open (`DatePicker`, `DateRangePicker`, `PillPopover`): the overlay, the one glass, as menus are: `overlay` (blurred 24px) with `shadow-overlay`'s hairline ring and soft shadow, 12px corners, `foreground` text, never wider than the window less 16px.

- **Sizes.** `default`: 260px (`picker-width`) with 12px padding, for a title and a description. `auto`: as wide as its content with no padding, for content that draws its own insets (a `Calendar`, a date picker, a list).
- **In a docked sheet.** A popover opened in a sheet is drawn in the sheet's column and may hang over the page. Its positioner is `max-content` wide, so the 380px column doesn't squeeze an `auto` popover (the dates' two months) down to its own width; the window still bounds it. Its ground there is `overlay-opaque`, which `WorkspaceShell` sets for the column: the column clips, so the glass could blur only the sheet, and the page would show through it sharp.
- **Placement.** Portalled over the page, below its trigger, aligned to the trigger's start edge, 4px away. `side`, `align`, `sideOffset` and `alignOffset` move it. `anchor` places it beside something other than its trigger: the calendar opens an item's card beside the block clicked, with no trigger at all (story `Anchored`). `collisionBoundary` keeps it inside an element rather than the window: it flips to the anchor's other side, and shifts along it, to stay in. The calendar keeps an item's card on the calendar, never over a docked sheet.
- **PopoverTitle**: 13px medium `foreground-strong`. **PopoverDescription**: 13px `muted-foreground`. Neither adds space around itself; stack them (4px apart in the stories).
- **PopoverTrigger** renders as the control that opens it through `render` (a `Button`, a `Badge`, an `EntityPill`). **PopoverClose** closes it.

`EntityHoverCard` is not a popover: it uses Base UI's `PreviewCard`.

**Base UI:** `Popover.Root`, `Popover.Trigger`, `Popover.Portal`, `Popover.Positioner`, `Popover.Popup`, `Popover.Title`, `Popover.Description`, `Popover.Close`. Styles key off `data-starting-style` / `data-ending-style` on the popup.

**Motion:** as every overlay: it grows from its anchor, from 96% and 4px toward it, as it fades in (`duration-normal`, `ease-out`), and leaves in `duration-fast`; under reduced motion it only appears and goes (story `ReducedMotion`).
