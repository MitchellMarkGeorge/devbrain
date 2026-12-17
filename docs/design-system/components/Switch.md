# Switch

A 28 × 16 capsule (`control-md` by `check-size`) with a 12px thumb, 2px in. A switch changes a setting at once.

- **Off:** the track in `switch-off` (white at 14% in dark, black at 14% in light) with no edge, the thumb in `switch-thumb` (`neutral-200` in dark, white in light) with `shadow-control`.
- **On:** the track turns the accent and the thumb white (3.1:1, over the 3:1 a control needs), slid 12px to the end.
- **States:** focus is `shadow-focus`; disabled is 45%. Hover changes nothing but the pointer.
- A label beside it (children: "Create more") is 12px `muted-foreground`. In a setting's row the switch sits at the row's end, after its label (body colour) and hint (secondary grey).

**Contrast: a deliberate exception.** WCAG 1.4.11 asks 3:1 of a control's boundary and state. An off switch is under it: its track is about 1.4:1 on its surface, and in light the white thumb is about 1.4:1 on the track. Phase 4's review (C1) gave it a `neutral-500` edge and a grey thumb to pass; that was taken back (Dec 2026) for the Quiet proposal's look, as the outlined switch drew more attention off than on. It covers the off switch only. A switch is always beside its label, which says it is there, and on it holds 3:1 (the accent on its surface, the white thumb on the accent). `npm run contrast` does not measure the off switch.

**Base UI:** `Switch.Root` and `Switch.Thumb`. Styles key off `data-checked` / `data-unchecked` on both parts.

**Motion:** the thumb slides and the track's colour fades in `duration-normal` (150ms) on `ease-out`. Under reduced motion it changes at once (story `ReducedMotion`).
