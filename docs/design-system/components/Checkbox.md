# Checkbox

A checkbox holds a state, so it is a box, not the control surface: 16px (`check-size`) with 4px corners (`radius-check`).

- **Subdued at rest, found when needed:** its edge rests on `check-edge` (`neutral-600` in dark, `neutral-400` in light, about 2.5:1) and comes up to `check-edge-hover` (`neutral-500`, 4.2:1 and 4.7:1, over the 3:1 a control's boundary needs) on hover and focus. In a list the checkbox only shows on a pointed-at, focused or selected row, so it is at full strength whenever it is there to be found; a settings checkbox always has its label beside it.
- **Checked or mixed takes the accent,** as a switch that's on: `accent` with a 12px check or dash in `on-accent`. The accent means chosen, and a checked box is chosen.
- **States:** focus adds `shadow-focus`; invalid turns the edge `danger`; disabled is 45%.
- With children it is a label (13px `foreground`, 8px after the box).
- In lists it selects rows for bulk actions. Completing a task is the `StatusIcon`, never this box.

**Base UI:** `Checkbox.Root` and `Checkbox.Indicator`. Styles key off `data-checked` / `data-unchecked`, `data-indeterminate`, `data-disabled`.

**Motion:** the fill and edge fade in `duration-fast` (100ms); at once under reduced motion (story `ReducedMotion`). A list's checkbox strip fades in with its row (see `ListRow`).
