# Field

A label over a control, with an optional description and error: the label in 13px medium `foreground`, 6px above the control; the description (what it means, or how to fill it) and the error (how to fix the value) in 12px under it, the description in `muted-foreground` and the error in `danger`. An invalid field turns its control's edge red.

**Base UI:** `Field.Root`, `Field.Label`, `Field.Control`, `Field.Description`, `Field.Error` (`@base-ui/react/field`). Styles key off `data-invalid`, `data-touched`, `data-dirty`.

**Motion:** none of its own; its control's (story `ReducedMotion`).
