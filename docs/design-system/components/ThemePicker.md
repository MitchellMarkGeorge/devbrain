# ThemePicker

The theme as three small windows, Dark, Light and System, in Preferences' Appearance group (a
`stacked` `SettingsRow`, "Theme").

- **A window** is 84px high, 8px corners, drawn in its theme whatever the app's: the canvas
  (`black`, `neutral-100`), a sidebar of three lines, and the panel (`neutral-950`, `white`) with
  four, the first one brighter, in that theme's greys. System is the two canvases split on the
  diagonal. Its edge is `control-edge`, stepping up to `control-edge-hover` when pointed at.
- **Its name** sits 8px under it (12px medium `muted-foreground`), `foreground-strong` when chosen
  or pointed at.
- **The current one** is ringed in `accent` outside a 2px gap of the panel, as focus is drawn;
  focus from the keyboard draws the same ring in `focus-ring`.
- Three equal columns, 12px apart, filling the row.
- Props: Base UI's `RadioGroup` props, with `value`, `defaultValue` and `onValueChange` typed as
  the setting (`'dark' | 'light' | 'system'`, `ThemeSetting` from `@common/types`). Named "Theme"
  for screen readers. `THEME_CHOICES` lists the three with their labels.

**Motion:** pointing at a window fades its edge and name (100ms `ease-out`, `duration-fast`); the
ring moves to the chosen one at once (a selection, not a movement). Under reduced motion the fade
is instant.

**Base UI:** `RadioGroup` and `Radio.Root` (each window is a radio: the arrow keys move between
them).
