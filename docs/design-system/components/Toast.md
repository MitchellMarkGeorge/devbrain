# Toast

Toasts: the overlay as a 40px capsule, like the selection bar: glass (`overlay`, blurred 24px) with `shadow-overlay`, fully round, 356px, 16px in on the left, 8px between the icon, what happened, the action and a ghost close (`Dismiss`). With a description it is two lines or more, so it takes the overlay's 12px corners (`radius-xl`) and 12px top and bottom instead. Bottom right, 20px from the window's edges, so they never meet the selection bar at the bottom centre. They time out (5s), swipe away right or down, close with ×, and Esc dismisses.

- Title 13px medium `foreground-strong`; description 12px `muted-foreground`, 2px below.
- Action: one small `default` button with its keys (`action.keys`: "Undo ⌘Z"): Undo for reversible actions (moved to trash), Retry for a failed sync.
- `tone`: `success` (the filled completed circle, `status-completed`), `error` (an alert circle in `danger`), `warning` (an amber icon in `warning`). Everything centres on the capsule's line.
- **Stack:** the newest toast in front; the two before it peek 10px above it, each 20px narrower; pointing at the stack spreads it into a column 8px apart.
- **Motion:** a new toast rises in from just below the window's edge as it fades in, in `duration-slow` (250ms) on `ease-surface`, while the ones behind shift back and shrink. Spreading and restacking move on the same curve. A toast that times out or is dismissed fades where it is in `duration-normal` (150ms) and the rest close up; the front one also sinks back below the edge; a swiped one carries on in the swipe's direction. Under reduced motion it only appears and goes (story `ReducedMotion`).

**Base UI:** `Toast.Provider`, `Toast.Viewport`, `Toast.Root`, `Toast.Content`, `Toast.Title`, `Toast.Description`, `Toast.Action` (Base UI's toasts replace shadcn's Sonner). Pass the tone as the toast `type`. Styles key off `data-expanded`, `data-behind`, `data-starting-style` / `data-ending-style`, `data-swipe-direction` and the `--toast-index` / `--toast-offset-y` variables.
