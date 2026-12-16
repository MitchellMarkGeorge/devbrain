# WorkspaceSwitcher

The open workspace and its menu, at the top of the sidebar (in its `SidebarHeader`, before New).

- **`WorkspaceButton`:** a 20px `WorkspaceTile`, the workspace name (13px medium `foreground`, cut short with "…" when there's no room) and a 12px up-down chevron, on a 28px capsule, like every control in the sidebar. It fills with `sidebar-accent` while pointed at and while its menu is open; its focus ring is a 2px gap in the canvas's colour, then `focus-ring`. At the top of the sidebar it is as wide as its name, its fill the same pointed at and open, and only a name longer than the room before New is cut short, never beside the window's controls. Its children are the menu.

**Motion:** its fill changes in `duration-fast` on hover; its menu opens as every menu does (`DropdownMenu`). Nothing moves under reduced motion.

- **`WorkspaceSwitcher`:** Figma's `WorkspaceSwitcherMenu`, the menu the button opens. A 240px `DropdownMenu`: the "Workspaces" label, each workspace with its 16px tile (the open one ticked; picking another opens it), a separator, "New workspace…" and "Open folder…", a separator, then "Show in Finder" for the open workspace (the file manager is named for the platform, `usePlatformWords`: "Show in Explorer" on Windows, "Show in File Manager" on Linux). Pass it as `WorkspaceButton`'s children. The workspaces come a page at a time: while there are more (`hasMore`), an inset "Show more…" follows them, loading the next page (`onShowMore`) with the menu left open, and disabled while it loads (`loadingMore`).

**Base UI:** `Menu` (`RadioGroup` for the workspaces).
