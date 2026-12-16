# AccountRow

An account on an integration's page (Settings › Integrations › Linear), in its Accounts
`SettingsGroup`. Several accounts of one provider (work and personal) are rows here, not rows of
the index.

- **`AccountRow`,** 60px: the account's initial in a 32px circle on the `muted` fill (in the
  secondary grey when it's `off`), its name (13px medium `foreground-strong`) over how it signs in
  (12px `muted-foreground`: "Mitchell George · API key · 38 tasks, 4 projects", "Google sign-in"),
  then its `status` (a `Status`), an `action` when it needs you (Reconnect), and its `menu`: a
  ghost `IconButton` ("…") opening Sync now, Update key…, Turn off, Disconnect…. The hairline
  above it starts past the circle.
- **`AddAccountRow`,** the group's last row: "+ Add another account", 48px, a button the width of
  the card in the secondary grey, brighter on the `hover` fill when pointed at.

**Motion:** "Add another account" fades its fill and words on hover (100ms `ease-out`,
`duration-fast`); focus appears at once. Under reduced motion they change at once.

**Base UI:** No Base UI part: the menu is a `DropdownMenu` the page passes.
