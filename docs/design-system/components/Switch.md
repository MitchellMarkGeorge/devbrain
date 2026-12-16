# Switch

A 28 × 16 capsule (`control-md` by `check-size`) with a 12px thumb, 2px in. A switch changes a setting at once.

- **Off:** the track in `switch-off` (white at 14% in dark, black at 14% in light) inside a 1px inset edge in `check-edge-hover` (`neutral-500`: 4.2:1 on the dark panel, 4.7:1 on white), the thumb in `switch-thumb` (`neutral-200` in dark, `neutral-500` in light) with `shadow-control`. The track alone is about 1.4:1, too faint to show a switch is there, so the edge is its boundary at rest, not only on hover. Light's thumb is grey, as a white one on the pale track was 1.4:1; it holds 3.4:1.
- **On:** the track turns the accent and the thumb white (3.1:1, over the 3:1 a control needs), slid 12px to the end.
- **States:** hover while off steps the edge up to `muted-foreground`, as a checkbox's edge comes up on hover; focus is `shadow-focus`; disabled is 45%. On, the edge goes and the accent is the boundary.
- A label beside it (children: "Create more") is 12px `muted-foreground`. In a setting's row the switch sits at the row's end, after its label (body colour) and hint (secondary grey).

**Base UI:** `Switch.Root` and `Switch.Thumb`. Styles key off `data-checked` / `data-unchecked` on both parts.

**Motion:** the thumb slides and the track's colour fades in `duration-normal` (150ms) on `ease-out`. Under reduced motion it changes at once (story `ReducedMotion`).
