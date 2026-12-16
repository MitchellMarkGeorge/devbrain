# Input

A field: a rectangle, as it holds text (a capsule acts). 28px (`control-md`) with 8px corners (`radius-lg`), `field-fill` with the control's hairline edge (`control-edge`, an inset shadow) and `shadow-control`; 13px text in `foreground-strong`, the placeholder in `placeholder-foreground`, a step quieter than secondary text, so an empty field never reads as filled.

- **States:** pointed at, the edge steps up to `control-edge-hover`. Focused, the edge turns to the accent at 80% with a 3px ring of the accent at 22%. An invalid value (`invalid`, or a `Field`'s invalid state) does the same in `danger` (the ring at 18%). Disabled: 45%.
- `icon`: a leading 14px icon (`icon-button`) in the secondary grey, 10px in, for a search field (`icon={Search}`).
- `variant="bare"`: a picker's search, part of the popover it is in ("To schedule"'s "Search tasks"): no box, edge or ring, 32px (`control-lg`) with the text 12px in, and a `border` hairline under it to the popover's edges. Focus shows as the caret. With `icon`, the icon is 12px in.
- `variant="inline"`: a value edited in place among a sheet's properties (an event's location and meeting link): 24px (`control-sm`) with 8px corners, 12px text in `foreground` 8px in, no box, edge or shadow at rest. Pointed at or focused it takes the panel's `hover` fill; focus adds the accent edge at 80% without the outer ring, as it sits in a line of pills. With `icon`, the icon is 8px in. Stories `Inline`, `InlineFocus`.
- Pair with `Field` for a label, a description and an error.
- Task and note titles are not Inputs: they are plain text that edits in place. A picker's search is a field with no box, part of the picker (see `Popover`).

**Base UI:** `Input`, inside `Field.Root` for labels, descriptions and validation. Styles key off `aria-invalid`, `data-invalid`, `data-disabled`.

**Motion:** the edge and ring fade in `duration-fast` (100ms); at once under reduced motion (story `ReducedMotion`).
