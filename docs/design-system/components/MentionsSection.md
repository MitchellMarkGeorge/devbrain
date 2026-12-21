# MentionsSection

What mentions an item, the two ways it is shown: **`MentionsSection`** in an event's sheet and on a project's page, and **`MentionsPill`** on a task or a note, page and sheet alike (under the task page's title beside its "Task note" pill, ending its links line where the page is narrow; the note page's header). Both take core's `Mention[]` as `mentions.list` returns it and `onOpen(mention)`, and draw a `MentionList`.

- **`MentionsSection`**: a collapsible `DetailSection` titled "Mentioned in", with the count as a secondary `Badge`, folded to its heading line until opened (`defaultOpen` opens it), so a sheet stays short. It sits last in the sheet. Rows: the first 5, then "Show n more" (`limit`).
- **`page`** (a detail page, among its sections): open and not foldable, the count as plain text ("Mentioned in 2"), the first 3 rows, then "Show n more". The rows hang 8px either side, so their glyphs and words start under the heading and the hover fill reaches past them. An event's sheet passes it; a page whose headings are a section's own passes it with the default tone (13px `foreground`). The task page draws no section: what mentions it is a `MentionsPill` under its title.
- **`tone="quiet"`** (a project's Overview): the same, the heading quiet (12px `muted-foreground`); it implies `page`.
- **`MentionsPill`**: a `PillPopover` with the `AtSign` glyph and "7 mentions" ("1 mention", `mentionsLabel`), opening "Mentioned in" with every row, scrolling past 360px.
- The app leaves both out while nothing mentions the item.
- A row opens its source where it lives: a task's, project's or note's page, an event in the calendar on its day.

- Stories: `Folded`, `Open`, `Page`, `Quiet`, `Empty`, `Pill`.

**Base UI:** `Collapsible` through `DetailSection`; `Popover` through `PillPopover`.
