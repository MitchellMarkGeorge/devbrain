# Badge

shadcn's Badge, drawn as DevBrain's pill: a capsule on the control surface (`control-fill`, the `control-edge` hairline, `shadow-control`; in dark it has no fill at rest, `pill-fill-amount`, and the edge alone draws it), 12px regular text with tabular figures, a 12px icon, 6px gap, 8px before the glyph and 10px after the label. Filled badges (`default`, `secondary`, `destructive`) are Nova's 20px tags.

- `variant`: `outline` is the DevBrain pill used everywhere (projects, status, dates, counts); `subtle` is a quiet tint (`segment-track`, no edge or shadow, its label in `muted-foreground`) for a fact beside controls that must not read as one of them, such as the Focus page's days beside its period views (never interactive); `default`, `secondary` and `destructive` (tinted, red text) exist for the rare filled tag.
- `size`: `default` 24px (`control-sm`: a dialog's properties, a page's links), `sm` 22px (`pill-sm`: in a list row or a card, so it sits inside the 36px row).
- The label sits in `badge-foreground`: `muted-foreground` in light and a step above it in dark (`neutral-400`), so it leads the dates and property names around it. An interactive pill (`interactive`, an `onClick`, or a trigger rendered as one) steps its fill and edge up on hover and while its popover or menu is open, and lifts the label to `foreground-strong`; pressed, it takes `control-fill-pressed` at 97%; focused, `shadow-focus`; disabled, 45%.
- Additions: an `icon` node (status icon, progress ring), a `prefix` that leads the pill, before its glyph, in the label's grey ("Due", "Linked to"), `muted` labels (`badge-foreground`), and an event colour bar.
- A `suffix` ends the pill in the label's grey, 6px after the label: a count of more ("+2" scheduled times). It never shrinks, so where a narrow column (a page's rail) cuts the label, the label ends in "…" and the count stays.
- Labels truncate at 240px (320px with a `prefix`, so the prefix doesn't cost the name its room); show the full name in a `Tooltip`. Unset properties are muted "+ Add …" pills, never blanks.

**Base UI:** No Base UI part: a `span` (a `button` when interactive). A badge that opens something renders as the trigger (`Popover.Trigger`, `Menu.Trigger`) via `render`.

**Motion:** an interactive pill's hover fades in 100ms and a press scales it to 97% in 80ms (`press-scale`, 1 under reduced motion; story `ReducedMotion`). A pill that opens a popover or a menu (`aria-haspopup`) takes the pressed fill and keeps its size, as a Button does: it would shrink as what it opened grew.
