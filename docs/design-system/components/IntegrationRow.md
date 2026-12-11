# IntegrationRow

An integration on Settings › Integrations, the index that lists each one once, connected or not,
in `SettingsGroup`s by what it brings in (Calendars, Issues & tasks, Code, Messages).

- **60px:** the provider's 32px `ProviderTile` (or, for one without a tile, its initial on the
  control surface), the name (13px medium `foreground-strong`) over one line (12px
  `muted-foreground`), then the end: how it's doing, its fix, a chevron. 12px apart, 16px in at
  the start and 12px at the end. The hairline above it starts past the tile.
- **`state`:**
  - `connected`: the line says whose it is ("mitchell@surveymonkey.com", "2 accounts · Acme,
    Personal"); `status` (a `Status`) says how it's doing.
  - `available`: not connected; the line says what it brings, and its `action` is Connect, a
    default `Button` (`size="sm"`) that starts connecting it; the rest of the row opens its page.
  - `later`: not built yet: "Coming later" in the secondary grey, no chevron, and the row opens
    nothing.
- **`action`:** the one button a row carries: Connect before it's connected, or, when it needs
  you, Reconnect, the page's primary (or "Update key…").
- **It opens the integration's page.** The name is the link, stretched over the row, so the whole
  row is one target and the `action` above it keeps its own clicks. Pass a router link with
  `render`; without one it's a `<button>` calling `onOpen`. Pointed at, the row takes `hover`;
  focused from the keyboard, it's ringed inside in `focus-ring`.
- `appearance` (`hover`, `focus`) draws a state for static pictures.

**Motion:** the hover fill fades in and out (100ms `ease-out`, `duration-fast`); focus appears at
once. Under reduced motion the fill changes at once.

**Base UI:** `useRender` for the link, so a router `Link` can be it.
