# IntegrationNotice

What needs you on an integration's page, above its accounts: Google signed DevBrain out, Linear
turned down a key.

- `warning` at 9% under it and at 22% as its edge (an inset ring), 12px corners, the warning glyph
  (16px, `warning`), then the words (13px `foreground`): a `<b>` headline in `foreground-strong`
  saying what happened, then what stops and what stays ("Nothing is syncing until you sign in
  again; events already here stay."). Its `action` at the end: the fix, Reconnect as the page's
  primary, or "Update key…".
- **`tone="info"`:** an offer that can wait, not a failure: the tasks a disconnect kept, to
  reattach or keep local; a key account that could sign in instead. Neutral, not blue (blue means
  selection, focus and on; amber, what needs you): a card's surface (`field-fill`, the
  `control-edge` ring and `shadow-control`), the info glyph in `muted-foreground`, and default and
  ghost buttons (the page's primary stays with what needs you).
- Announced politely (`role="status"`): the page shows it when it opens, and nothing is lost.

**Motion:** none.

**Base UI:** No Base UI part.
