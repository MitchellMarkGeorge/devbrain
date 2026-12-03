# WorkspaceShell

The window inside a workspace, the frame every page in it shares: the **title bar** across the top, then the `Sidebar` at the left and the page and a docked sheet beside it, each in a **card**. A CSS grid places each part, and nothing is moved from one parent to another as the sidebar docks and hides, so the page never remounts. The page is the shell's `children`: a `Page`, which declares its own title and actions (or none) and scrolls itself (`Page.md`). The shell gives both a place in the title bar but holds nothing of the page's. It measures its own width and follows the README's window sizes. Outside a workspace (onboarding, Create workspace, the splash) the window is an `AppShell`.

- **Wide and medium (1080px and up):** the sidebar rests docked; sheets dock.
- **Compact (below 1080px):** the sidebar rests hidden. Sheets float (`Sheet variant="overlay"`); read `useWorkspaceShell().size` to choose.

```
┌─────────────────┬─────────────────────────────────────────────┐
│ ●●● D Dev ⌃⌄ ◫  │   ←  →  [ Tasks           ⌘K ]  +      ☆  ⋯ │
├─────────────────┼─────────────────────────────────────────────┤
│ sidebar         │ ╭─────────────────────────────┬───────────╮ │
│                 │ │ page (a Page)               │ sheet     │ │
│                 │ │                             │           │ │
│                 │ ╰─────────────────────────────┴───────────╯ │
└─────────────────┴─────────────────────────────────────────────┘
```

## The title bar

The title bar (`title-bar-height`, 44px: 8px around its 28px controls) runs across the whole window, whether the sidebar is docked or hidden. Nothing in it moves as the sidebar hides and docks, or from page to page. It drags the window; what's in it to press doesn't. While a menu, select, popover or dialog is open it doesn't drag at all, so a press on it closes that layer (see the README). It has three parts:

- **Its start, as wide as the sidebar** (the `WindowBar`): the title bar's start (the traffic lights on macOS, the menu button on Windows, nothing on Linux), then the **workspace** (`workspace`: a `WorkspaceButton`, the tile, the name and a chevron, opening the workspace menu), then the sidebar toggle right after it. The workspace is as wide as its name and cuts a long one short, so the start never passes the sidebar's width.
- **The middle, centred on the window:** back and forward (`HistoryControls`, on `onBack`/`onForward`), then the **search field**, then `create` (the app's New menu: "+" opening New task, note, project and event). The field (28px, up to 480px and shrinking with the window, on `background` with a `border` hairline) shows **where you are**, after a search icon: the page's `title`, which `Page` portals into it (`useWorkspaceShell().locationContainer`), or "Search or jump to…" while the page gives none (a page still loading). The title is `muted-foreground` at the regular weight, turning `foreground` on hover, so the field reads as search and not as a box holding the title to edit (the page's heading is that). ⌘K sits at its end, and pressing it calls `onSearch` (the app opens search, as ⌘K does). The group keeps the same room clear at both of the window's ends (`--title-bar-side`: the sidebar's width, or the page's actions and on Windows the caption buttons, whichever is wider), so its centre is the window's on every page, sidebar docked or hidden. It starts after the title bar's start rather than spanning it: Chromium gives a box's whole area the drag region it inherits, so a group over the start would drag the window from the switcher and the sidebar toggle and swallow their presses. Presses at its end go through to the page's actions under it. A docked sheet doesn't move it.
- **The page's actions** at the end: `Page` portals its `actions` into the bar's slot (`useWorkspaceShell().titleBarContainer`, as a docked sheet goes into `sheetContainer`). They are still the page's own JSX, so its menus use the page's state. They stay at the window's end while a sheet is docked, and on Windows stop short of the caption buttons (`--title-bar-end`).

There are no breadcrumbs: the field says which page this is, and a task or note shows its project and parent task as pills on the page itself. Only one page's title and header show at a time: a page kept mounted under the next one's loading keeps its own out of the way (each slot shows its last child).

## Docked and hidden

The sidebar is **docked or hidden**. `collapsed` is the user's choice (⌘\ or the sidebar toggle) and hides it at any size; a compact window hides it too. `useWorkspaceShell().sidebarHidden` says which.

- **Docked:** the sidebar in its `sidebar-width` (256px) column under the title bar, the card beside it.
- **Hidden:** the column is 0 wide and the card spans the window under the title bar. The sidebar opens as a drawer over the page (below).
- **Hiding and docking slide.** The column's width (`--workspace-sidebar-column`, a registered property the shell transitions) slides between the two in `duration-slow` (`ease-surface`), the sidebar sliding out (or in) with it so its right edge stays on the column's, and the card's left edge follows. Nothing moves under `prefers-reduced-motion`. While it slides shut the sidebar is `inert`; once shut it is unmounted and the drawer, which renders the sidebar again, takes over (so only during that slide are there two). Anything the sidebar keeps only in its own state (a scroll position) starts afresh; what should survive, such as folded groups, belongs in the app's state.
- **Docking from the open drawer** doesn't slide: the sidebar is already showing where it docks, so the column opens at once under it (`data-instant` on the shell for that change).

The shell binds no keys of its own. ⌘\ is the app keymap's `sidebar.toggle` command (`src/renderer/keyboard`), which the workspace layout registers to run the shell's `toggleSidebar`, the same as clicking the toggle. The layout reaches it through `controlsRef` (`WorkspaceShellControls`), as it renders the shell rather than sitting inside it; the stories register it the same way. Inside the shell, `useWorkspaceShell()` gives the same toggle.

## The drawer

While hidden, the sidebar opens as a **drawer** over the page, drawn as a sheet, as a floating `Sheet` is: `popover`, the `edge` outline and `radius-xl` corners on the page's side (flush with the window's edge), `shadow-2xl`. It runs the **window's full height**: its top is the title bar's row, where the title bar's start (the window's start, the workspace and the toggle) stays drawn on top of it, so it reads as the whole sidebar, its top row and all, and the sidebar starts under it. The `backdrop` scrim dims the page behind it, the title bar and the page's header there included, whether it peeks or is pinned; pressing the scrim closes it. The shell is its own stacking context (`isolation: isolate`), so raising the controls over the drawer never raises them over dialogs or menus. It slides in from the window's left edge in `duration-slow` (`ease-surface`) and back out as it closes. Nothing moves under `prefers-reduced-motion`.

- **Peek:** pointing at the title bar's toggle, or at an 8px strip along the window's left edge under the title bar, opens it after `PEEK_OPEN_DELAY` (200ms); leaving first cancels it. Hiding the sidebar with the toggle leaves the pointer on it; that doesn't peek until the pointer moves away and comes back. A peek is non-modal and leaves focus where it was, so typing carries on, though its scrim dims the page. It closes `PEEK_CLOSE_DELAY` (300ms) after the pointer leaves the drawer, unless the pointer comes back. Only a mouse peeks.
- **Pin:** clicking the toggle or ⌘\ pins the drawer in a compact window: modal, focus moving into it, the scrim over the whole window. Pressing inside a peeking drawer, or focusing into it, pins it too, so a menu it opens never closes it. Where the window is wide enough the toggle docks the sidebar instead. Pressing the toggle while the drawer peeks is the toggle's to handle, not a press outside the drawer that closes it. `defaultDrawerOpen` opens it pinned (stories).
- **Close:** Esc, a click on the scrim (peeking or pinned), picking a page, a swipe to the left, or a dialog opening: the app's workspace layout closes it when one does (`controlsRef`'s `closeDrawer`, on `useModalShown`), so a dialog never opens over a drawer left open. Focus goes back to where it was. Keyboard users open it with the toggle (Enter or Space) or ⌘\.
- The drawer stays mounted while closed (hidden), so a peek opens at once.

The toggle names what it does: "Hide sidebar" while docked, "Show sidebar" while hidden; while the drawer is open, "Dock sidebar" where docking is possible, and in a compact window "Keep sidebar open" while peeking and "Close sidebar" once pinned.

The drawer floats over the page, so it doesn't drag the window (`-webkit-app-region: no-drag`): a drag region also swallows the pointer, which would close a peek.

## The card

The page sits in a card on `background`, with a `border` hairline and `radius-lg` corners, inset 8px from the window's right and bottom edges (and from its left while the sidebar is hidden). A docked sheet is a second card beside it, 8px away (`Sheet` draws it the same way). The window behind, the title bar and the sidebar are on `sidebar`, so they read as one frame around the cards.

The page fills the card, its header up in the title bar; on a list or grid page the toolbar stays put too, and the page's `TaskList`, `Board` or `VirtualCardGrid` fills the height left under it (through `PageContent`) and scrolls itself, so the page never scrolls (the `ListPage` story). A Home or document page keeps its own height and scrolls whole inside its `PageContent`, never the window (`data-slot="page-scroll"`). Whichever it is, the app's router scrolls the page's scroller to the top on a new page and restores every scroller on Back and Forward (`docs/renderer/routing.md`, "Scrolling"). `onBack`/`onForward`/`canGoBack`/`canGoForward` drive the title bar's arrows; the app passes its router's history.

A page docks a sheet by portalling its `SheetContent` into `useWorkspaceShell().sheetContainer`, the column at the page's card's right. The column is `sheet-width` and the 8px gap while an open sheet is in it (`:has([data-sheet][data-open])`, which `SheetContent` marks) and 0 wide otherwise, so there is no open flag to keep in step. Its width slides with the sheet's own duration and easing: it opens as the sheet mounts and shuts as the sheet closes. To slide out, a sheet has to stay mounted while it closes: pass `open={false}` and unmount it from `onOpenChangeComplete` (the tasks page's `TaskSheet` does), rather than unmounting it at once.

The shell **fades in as it appears**, in `duration-slow` (`ease-surface`), growing from 99%: in the app that's after the splash, at startup and on a switch of workspace, since a page changing inside the shell doesn't mount it again. Nothing moves under `prefers-reduced-motion`.

## Platforms

The shell follows the window frame (`WindowFrameProvider`; README "Window frame"), and sets `data-platform`:

- **macOS:** the system's traffic lights sit at the title bar's start, which keeps their room.
- **Windows:** the menu button at the title bar's start; Windows draws its caption buttons over the title bar's right end, where the bar has nothing. In stories (`controls: 'drawn'`) the shell paints the caption buttons.
- **Linux:** the system draws its own title bar above the window, so the shell's is a row of the toggle, back and forward under it.

The grid is the same on every platform: two rows, `title-bar-height` and the rest, and two columns, the sidebar's and the card's (`bar bar` / `sidebar body`). The title bar is a grid of its own: `sidebar-width`, the middle, and the page's actions.

**Base UI:** `Drawer` for the hidden sidebar (non-modal while peeking, modal once pinned, which traps focus; Esc, an outside click and a swipe close it). Layout is a CSS grid with a container query on the shell's own width.
