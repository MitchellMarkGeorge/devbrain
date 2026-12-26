# Textarea

A field for longer text, drawn as `Input` (`field-fill`, the control's edge, 8px corners; the accent's edge and ring on focus, red when invalid), growing with its content from 64px.

- `variant="ghost"`: no box at all, for a create dialog's description and a page's "Add a description…".

**Base UI:** `Field.Control` with `render={<textarea />}`. Styles key off `data-invalid`, `aria-invalid`, `data-disabled`.

**Motion:** as `Input`'s: the edge and ring fade in 100ms, at once under reduced motion (story `ReducedMotion`).
