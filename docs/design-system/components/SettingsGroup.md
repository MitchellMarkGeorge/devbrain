# SettingsGroup

A settings group, as on every section's page in Settings: the group's name, then a card of rows.

- **`SettingsSection`:** the group's name (12px medium `muted-foreground`, 4px in from the card's
  edge), an optional line under it, then its card 8px below. Leave `title` out for a page of one
  group (Calendar). Its name is an `h2`, under the page's `h1`.
- **`SettingsGroup`:** the card. A rectangle that holds its rows, as Quiet's cards do: `field-fill`
  with the control's edge (`control-edge` as an inset ring) and `shadow-control`, 12px corners
  (`radius-xl`). Its rows are parted by a `border` hairline inset 16px from both sides; a row moves
  the line's start with `--settings-divider-start` (`IntegrationRow` and `AccountRow` start it past
  their tile). The first and last rows take the card's corners, so a row's hover fill stays inside
  them. It holds `SettingsRow`s, or the integrations' rows.
- **`SettingsRow`:** 56px at least, 8px × 16px padding: its label (13px `foreground-strong`) over
  what it does (12px `muted-foreground`), then the current value and the control at its end, 16px
  apart. The value (12px `muted-foreground`, tabular) takes at most half the row and ends in "…"
  past that, the whole value as its tooltip, so a long one never squeezes the label.
  - The control: a `Switch` for on and off; a `ToggleGroup` (28px, its default size) for two or
    three short choices; a `Select` (28px too) for more, opening a menu with the current one
    checked; an `Input` for text; a `SwatchPicker` for a colour; a default `Button` for an action
    ("Show in Finder"); the `destructive` button for one that can't be undone, with `danger` on
    the row so its label is red too.
  - `stacked`: the control under the text, full width (the theme's three windows).
  - `compact`: 44px, for a list of like things with a label alone (Google Calendar's calendars).
  - `leading`: something before the label (a calendar's `ColourBar`, 18px).
  - `rows`: the rows as data (`{ label, description?, value?, control?, … }`), or pass children.

**Motion:** none of its own: the card and rows don't move; their controls move as theirs do.

**Base UI:** No Base UI part: the controls in its rows are.
