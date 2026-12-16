# ContextMenu

The right-click menu: Base UI's ContextMenu drawn with `DropdownMenu`'s surface and parts. Right-clicking (or long-pressing) inside its trigger area opens the menu at the pointer, on the overlay's glass as every menu: `overlay` with `shadow-overlay`, 12px corners, 4px padding, 224px wide, or the menu's other widths (`sm` 200px, `lg` 260px, `auto` to fit its items).

- **ContextMenuTrigger**: the area that opens the menu (a list, a board, a row). It has no look of its own: what it is draws itself, and nothing on it says it has a menu. It draws no element either: `render` is required and is the area (`render={<TaskRow … />}`, `render={<PageContent … />}`, `render={<KeyScope name="list" />}`), so that element keeps its own layout, with no wrapper. The element must take a ref and spread its props onto what it draws (as `Board`, `KeyScope` and `VirtualCardGrid` do); a nested `render` works the same way (`render={<KeyScope name="board" render={<Board />} />}`). Where no single element is the area, render the region that holds it (`render={<div className={styles.region} />}`).
- **ContextMenuContent**: the menu, aligned to the pointer by its start edge (`align`, `alignOffset`). It takes no `side` or `sideOffset`, since there is no trigger edge to sit against.
- **Items** are the dropdown menu's, under context-menu names: `ContextMenuItem` (with `icon`, `shortcut` and `variant="destructive"`), `ContextMenuCheckboxItem`, `ContextMenuRadioGroup` + `ContextMenuRadioItem`, `ContextMenuGroup` + `ContextMenuLabel`, `ContextMenuSeparator`, `ContextMenuShortcut`, and submenus (`ContextMenuSub`, `ContextMenuSubTrigger`, `ContextMenuSubContent`). They look and behave as in `DropdownMenu`; the search row is not part of it.

A note row has no "…" button; its menu is this one: Open note (↵), Favorite (F), Change link ›, Change project ›, Copy as Markdown, then Move to trash after a separator. The task row's right-click menu (`TaskContextMenu`) is a composition in `src/renderer/components/screens/Menus/menus.tsx`.

**Base UI:** `ContextMenu.Root`, `ContextMenu.Trigger`, `ContextMenu.Portal`, `ContextMenu.Positioner`, `ContextMenu.Popup`, with `Menu`'s item parts (see `DropdownMenu`). Styles key off the same attributes as the dropdown menu's.

**Motion:** as every menu (see `DropdownMenu`): from the pointer, it grows from 96% as it fades in, in `duration-normal` on `ease-out`, and leaves in `duration-fast`; under reduced motion it only appears and goes (story `ReducedMotion`).
