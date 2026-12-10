# Switch

A 28 × 16 capsule (`control-md` by `check-size`) with a 12px thumb, 2px in. A switch changes a setting at once.

- **Off:** the track in `switch-off` (white at 14% in dark, black at 14% in light), the thumb in `switch-thumb` (`neutral-200` in dark, white in light) with `shadow-control`.
- **On:** the track turns the accent and the thumb white (3.1:1, over the 3:1 a control needs), slid 12px to the end.
- **States:** focus is `shadow-focus`; disabled is 45%.
- A label beside it (children: "Create more") is 12px `muted-foreground`. In a setting's row the switch sits at the row's end, after its label (body colour) and hint (secondary grey).

**Base UI:** `Switch.Root` and `Switch.Thumb`. Styles key off `data-checked` / `data-unchecked` on both parts.

**Motion:** the thumb slides and the track's colour fades in `duration-normal` (150ms) on `ease-out`. Under reduced motion it changes at once (story `ReducedMotion`).
