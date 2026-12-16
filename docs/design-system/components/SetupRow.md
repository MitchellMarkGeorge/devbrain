# SetupRow

A setup step in Home's "Get started" section, which fills the section in a new or partly set-up workspace. 8px in at the sides and 12px above and below, with 12px gaps and 8px corners:

- **The glyph,** 32px:
  - a `ProviderTile` (Google Calendar, Linear);
  - or, for a step inside the app, its 16px icon in a tile on the control surface (the fill, edge, shine and drop), with 8px corners, as a `ProviderTile` has (`icon={Projects}`).
- **The step and what it adds:** the step in 13px medium `foreground-strong` ("Connect Google Calendar", "Start a project"), over one line in 12px `muted-foreground` saying what it adds to Home ("Your meetings show up here, and move to the top just before they start.").
- **Its button** at the end: a default sm `Button` ("Connect", "Create"). Home's Add task is the page's primary.

A row goes once its step is done, and the section goes with its last row.

**Base UI:** none. It is plain markup around the `Button`.
