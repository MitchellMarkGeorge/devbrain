# ProjectTile

A project's identity tile: its folder (`Projects`, 20px) in the project's colour on a 14% tint of it, 40px with 8px corners (`radius-lg`). It heads the project's page and the New project dialog, where it is the colour picker's trigger.

- `color`: a swatch name or the project's stored `#rrggbb`; blue when unset. The folder takes the colour as every entity glyph does (`entity-glyph-amount`: darker in light, so green and amber keep 3:1 on white).
- A `span` by default: a synced project's tile, whose colour is its provider's. Given a `<button>` as `render` (a `DropdownMenuTrigger`'s, as the page does), it is a control: pointed at, or with its menu open, the tint deepens to 22%; keyboard focus is `shadow-focus`, the accent ring.
- Stories: `Default`, `Colors`, `Button`, `Focus`.

**Base UI:** `useRender`, so a trigger can render it as its button.
