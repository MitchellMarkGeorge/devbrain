# Input

shadcn's Input as Nova draws it: 28px, 8px corners, an `input` border over an `input`/30 fill, 13px text, `muted-foreground` placeholder.

- Pair with `Field` for a label and an error; invalid inputs take a `danger` border.
- Task and note titles are not Inputs: they are plain text that edits in place.

**Base UI:** `Input`, inside `Field.Root` for labels, descriptions and validation. Styles key off `data-invalid`, `data-focused`, `data-disabled`.
