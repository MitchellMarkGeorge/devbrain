# WorkspaceListItem

Figma's `WorkspaceListItem`: a recent workspace on the Welcome screen. A 52px button with 8px corners and 10px side padding, 12px gaps: the workspace's 32px tile (8px corners, a 14px letter), the name (13px `foreground-strong`) over a 12px `muted-foreground` line ("Last opened 2 days ago", or the folder path), and a 12px `muted-foreground` note at the right ("Created Mar 2026"). Hover and keyboard focus fill it with `hover` and show a 16px arrow; keyboard focus is the hover fill outlined in `focus-ring` (an inset 1px ring), as a list's rows (`TaskRow`, `ListRow`) (Figma's description says "accent fill"; its fill is the rows' `hover`, which this follows).

`WorkspaceList` holds them: a 12px medium label ("Recent workspaces"), with an optional `aside` at its end in the same grey ("Created", over the items' notes), then the items 2px apart. By default it is a card (the card recipe: `board-card`, its inset `board-card-edge` and `shadow-board-card`; 12px corners, 6px padding); `variant="plain"` drops the card, so the items sit on the panel, as Welcome and Choose a workspace draw them.

**Base UI:** No Base UI part: buttons.
