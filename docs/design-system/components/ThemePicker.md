# ThemePicker

The theme as three small windows, Dark, Light and System, in the Appearance group of every workspace's General settings (a
`stacked` `SettingsRow`, "Theme").

- **A window** is an inline SVG, 84px high and as wide as its column, 8px corners, in its theme
  whatever the app's: the canvas (`black`, `neutral-100`), a sidebar of three lines, and the panel
  (`neutral-950`, `white`, 6px corners) with four. The lines are faint, 3px high at 16% of that
  theme's grey (`neutral-300`, `neutral-700`), the panel's first one 32%; they suggest text without
  competing with the names. **System** is the Light window's left half beside the Dark window's
  right half, each clipped to its half. Its padding (6px), lines and gaps keep their size whatever
  the width; the sidebar (26% of the width inside the padding) and the panel take their share of it,
  so a wider column draws longer lines, not bigger ones. Its edge is a 1px `control-edge` stroke
  drawn over the window, stepping up to `control-edge-hover` when pointed at. Colours come from the
  theme variables, so a token change reaches it.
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
