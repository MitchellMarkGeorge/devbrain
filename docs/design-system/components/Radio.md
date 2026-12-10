# Radio

`RadioGroup` and `Radio`: one choice from a few, seen at once. A radio is the checkbox's round twin: 16px (`check-size`), its edge resting on `check-edge` and coming up to `check-edge-hover` on hover and focus; chosen, it fills with the accent and a 6px dot in `on-accent`, as a checked checkbox. Focus adds `shadow-focus`; disabled is 45%.

- With children a radio is a label (13px `foreground`, 8px after it); without, give it an `aria-label`. Name the group with `aria-label`.
- The group stacks its radios 8px apart. `ConfirmDialog`'s choices put each radio in a card of its own.
- For a quick choice drawn as one control (List / Board, 12 / 24 hour), use `ToggleGroup`; for a long list, `Select`.

**Base UI:** `RadioGroup` (`@base-ui/react/radio-group`) with `Radio.Root` and `Radio.Indicator` (`@base-ui/react/radio`). Styles key off `data-checked` / `data-unchecked` and `data-disabled`.

**Motion:** the fill and edge fade in `duration-fast` (100ms); at once under reduced motion (story `ReducedMotion`).
