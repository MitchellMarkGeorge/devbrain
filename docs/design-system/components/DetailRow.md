# DetailRow

A sheet's property row (Figma: DetailRow, ReadOnlyRow; PropertyField and DateField as the vertical form). Rows sit in `DetailRows` with no gap between them, so they read as one group.

- **`DetailRow`**: a 76px label in 12px `muted-foreground`, 12px gap, then the value in 13px, so the value is what is read first: pills (`EntityPill`, `DateRange`) that open their pickers. At least 24px tall; several pills wrap 6px apart. An unset value is a muted "+ Add …" pill, never a blank.
- **`ReadOnlyRow`**: a synced item's property: the provider's own value ("In Review", "Urgent") as 13px `foreground` text after its 14px glyph (status and priority icons keep their colours; icon-set glyphs are `muted-foreground` unless given a colour), nudged 2px in to line up with a pill's glyph. No pill, no hover, nothing to click. The sheet's `SourcePill`, under the title, says where it is synced from; its hover card opens it there. Links the user made locally (the event) stay `DetailRow`s. `tone` (from `dueTone`) draws a synced task's Due date and its glyph in `date-overdue` or `date-today`, as every due date is.
- **`orientation="vertical"`**: a 12px `muted-foreground` label over the value, 8px apart, for a card of properties (Figma's PropertyField and DateField; the dates are a `DateRange`).

**Base UI:** No Base UI part: a `div` with `role="group"` named by its label.
