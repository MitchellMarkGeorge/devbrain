# WorkspaceShell

The window inside a workspace, the frame every page in it shares: the **title bar** across the top, then the `Sidebar` at the left and the page and a docked sheet beside it, each a **panel** lifted off the canvas. A CSS grid places each part, and the page is never moved from one parent to another as the sidebar docks and hides, so it never remounts. The page is the shell's `children`: a `Page`, which declares its own title and actions (or none) and scrolls itself (`Page.md`). The shell gives both a place in the title bar but holds nothing of the page's. It measures its own width and the page's panel's, and follows the README's sizes. Outside a workspace (onboarding, Create workspace, the splash) the window is an `AppShell`.

- **Wide and medium (1080px and up):** the sidebar rests docked; sheets dock.
- **Compact (below 1080px):** the sidebar rests hidden. Sheets float (`Sheet variant="overlay"`); read `useWindowSize()` (`useWorkspaceShell().size`) to choose.
- **The page's size:** the shell measures the page's panel too, which narrows as the sidebar docks and a sheet docks beside it: `narrow` below `page-wide` (940px), `wide` from there. It gives it as `usePageSize()` and as `data-page-size` on the panel, for a page's layout (`[data-page-size='narrow'] .rail` in its CSS). A page lays itself out by this, never by the window's size or its own measurement.
- **Pinned sizes:** `size` and `pageSize` pin the two instead of measuring, for a story or a test; `PinnedShellSizesContext` does the same for a shell rendered by code that passes neither (the app's layout, in the routing tests).

```
┌─────────────────┬─────────────────────────────────────────────┐
│ ●●● ◫           │   ←  →  [ Tasks           ⌘K ]  +      ☆  ⋯ │
├─────────────────┼─────────────────────────────────────────────┤
│ D Dev ⌃⌄     ✎  │
│ sidebar         │ ╭───────────────────────────╮ ╭───────────╮ │
│                 │ │ page (a Page)             │ │ sheet     │ │
│                 │ │                           │ │           │ │
│                 │ ╰───────────────────────────╯ ╰───────────╯ │
└─────────────────┴─────────────────────────────────────────────┘
```

## The title bar

The title bar (`title-bar-height`, 44px: 8px around its 28px controls, each a default muted `IconButton` with a 14px icon; the search field is 24px) runs across the whole window, whether the sidebar is docked or hidden. Nothing in it moves as the sidebar hides and docks, or from page to page. It drags the window; what's in it to press doesn't. While a menu, select, popover or dialog is open it doesn't drag at all, so a press on it closes that layer (see the README). It has three parts:

- **Its start, as wide as the sidebar** (the `WindowBar`): the title bar's start (the traffic lights on macOS, the menu button on Windows, nothing on Linux), then the sidebar toggle right after it. The workspace is not here: it is at the top of the sidebar (its `SidebarHeader`), full width.
- **The middle, centred on the window:** back and forward (`HistoryControls`, on `onBack`/`onForward`; each tooltip ends with its key when the app binds one, `keys.back` and `keys.forward`, as the sidebar toggle's does), then the **search field**, then `create` (the app's New menu: "+" opening New task, note, project and event). The field (24px, up to 480px and shrinking with the window) is pressed to open search, so it sits on the **control surface** as a button does (`control-fill`, a `control-edge` hairline drawn as an inset ring, the `control-shine` top light and `shadow-control`; `control-fill-hover` and `control-edge-hover` on hover), keeping its `radius-md` corners so it still reads as the place you type, not a pill. Its focus ring appears at once: a 2px gap in the canvas's colour, then 2px of `focus-ring`. It shows **where you are**, after a search icon: the page's `title`, which `Page` portals into it (`useWorkspaceShell().locationContainer`), or "Search or jump to…" in `placeholder-foreground` while the page gives none (a page still loading). The title is `muted-foreground` at the regular weight, turning `foreground` on hover, so the field reads as search and not as a box holding the title to edit (the page's heading is that). ⌘K sits at its end (Ctrl+K on Windows and Linux, and the field's `aria-keyshortcuts` names the same keys for the platform: `Meta+K` on macOS, `Control+K` elsewhere), and pressing it calls `onSearch` (the app opens search, as ⌘K does). It is named by what it shows, then what it does (`aria-labelledby` the title and the placeholder: "Tasks Search or jump to…", or "Search or jump to…" alone), so a voice command saying the shown title reaches it; the ⌘K is drawn only. The group has the title bar's middle column to itself. The columns either side of it are both the sidebar's width, so its centre is the window's on every page, sidebar docked or hidden. The three columns never overlap: a box laid over another's column would take its presses for a window drag (Chromium gives a box's whole area the drag region it inherits, whatever its `pointer-events`). A docked sheet doesn't move it.
- **The page's actions** at the end: `Page` portals its `actions` into the bar's slot (`useWorkspaceShell().titleBarContainer`, as a docked sheet goes into `sheetContainer`). They are still the page's own JSX, so its menus use the page's state. They stay at the window's end while a sheet is docked, and on Windows stop short of the caption buttons (`--title-bar-end`).

There are no breadcrumbs: the field says which page this is, and a task or note shows its project and parent task as pills on the page itself. Only one page's title and header show at a time: a page kept mounted under the next one's loading keeps its own out of the way (each slot shows its last child).

## Docked and hidden

The sidebar is **docked or hidden**. `collapsed` is the user's choice (⌘\ or the sidebar toggle) and hides it at any size; a compact window hides it too. `useWorkspaceShell().sidebarHidden` says which.

- **Docked:** the sidebar in its `sidebar-width` (240px) column under the title bar, the page's panel beside it.
- **Hidden:** the column is 0 wide and the panel spans the window under the title bar. The sidebar opens as a drawer over the page (below).
- **Hiding and docking slide.** The column's width (`--workspace-sidebar-column`, a registered property the shell transitions) slides between the two in `duration-slow` (`ease-surface`), the sidebar sliding out (or in) with it so its right edge stays on the column's, and the panel's left edge follows. Nothing moves under `prefers-reduced-motion`. While it slides shut the sidebar is `inert`; once shut it moves into the drawer.
- **One sidebar, never unmounted.** The shell renders the sidebar once, into an element of its own (a portal), and moves that element between the column and the drawer's popup with `Element.moveBefore`, which keeps what a moved element holds. So whatever the sidebar keeps in its own state (a group showing more) and its scroll position are the same docked, hidden and docked again, with nothing saved or restored. Two things the move relies on: the drawer is always rendered, shut while the sidebar is docked, so the sidebar is moved out of it rather than unmounted with it; and the shut drawer is `visibility: hidden`, not `display: none`, as an element that isn't displayed loses its scroll position when moved.
- **Docking from the open drawer** doesn't slide: the sidebar is already showing where it docks, so the column opens at once under it (`data-instant` on the shell for that change), and the emptied drawer and its backdrop go at once rather than sliding out.

The shell binds no keys of its own. ⌘\ is the app keymap's `sidebar.toggle` command (`src/renderer/keyboard`), which the workspace layout registers to run the shell's `toggleSidebar`, the same as clicking the toggle. The layout reaches it through `controlsRef` (`WorkspaceShellControls`), as it renders the shell rather than sitting inside it; the stories register it the same way. Inside the shell, `useWorkspaceShell()` gives the same toggle.

## The drawer

While hidden, the sidebar opens as a **drawer** over the page, drawn as a sheet: `dialog`, `radius-xl` corners on the page's side (flush with the window's edge) and `shadow-dialog` (its 1px ring and lift; no outline of its own). It runs the **window's full height**: its top is the title bar's row, where the title bar's start (the window's start and the toggle) stays drawn on top of it, so it reads as the whole sidebar, its top row and all, and the sidebar starts under it. The `backdrop` dims the page behind it, the title bar and the page's header there included, whether it peeks or is pinned; pressing the backdrop closes it. The shell is its own stacking context (`isolation: isolate`), so raising the controls over the drawer never raises them over dialogs or menus. It slides in from the window's left edge in `duration-slow` (`ease-surface`) and back out as it closes. Nothing moves under `prefers-reduced-motion`.

- **Peek:** pointing at the title bar's toggle, or at an 8px strip along the window's left edge under the title bar, opens it after `PEEK_OPEN_DELAY` (200ms); leaving first cancels it. Hiding the sidebar with the toggle leaves the pointer on it; that doesn't peek until the pointer moves away and comes back. A peek is non-modal and leaves focus where it was, so typing carries on, though its backdrop dims the page. It closes `PEEK_CLOSE_DELAY` (300ms) after the pointer leaves the drawer, unless the pointer comes back. Only a mouse peeks.
- **Pin:** clicking the toggle or ⌘\ pins the drawer in a compact window: modal, focus moving into it, the backdrop over the whole window. Pressing inside a peeking drawer, or focusing into it, pins it too, so a menu it opens never closes it. Where the window is wide enough the toggle docks the sidebar instead. Pressing the toggle while the drawer peeks is the toggle's to handle, not a press outside the drawer that closes it. `defaultDrawerOpen` opens it pinned (stories).
- **Close:** Esc, a click on the backdrop (peeking or pinned), picking a page, a swipe to the left, or a dialog opening: the app's workspace layout closes it when one does (`controlsRef`'s `closeDrawer`, on `useModalShown`), so a dialog never opens over a drawer left open. Focus goes back to where it was. Keyboard users open it with the toggle (Enter or Space) or ⌘\.
- The drawer stays mounted while closed (laid out but `visibility: hidden`), so a peek opens at once and the sidebar in it keeps its scroll position.

The toggle names what it does: "Hide sidebar" while docked, "Show sidebar" while hidden; while the drawer is open, "Dock sidebar" where docking is possible, and in a compact window "Keep sidebar open" while peeking and "Close sidebar" once pinned.

The drawer floats over the page, so it doesn't drag the window (`-webkit-app-region: no-drag`): a drag region also swallows the pointer, which would close a peek.

## The panel

The page sits in a panel on `panel`, lifted off the canvas by `shadow-panel` (a 1px edge, then a soft drop) rather than drawn with a border, with `radius-xl` (12px) corners, inset 8px from the window's right and bottom edges (and from its left while the sidebar is hidden). There is no bordered card on a ground of the same tone. A docked sheet is a second panel beside it, 8px away (`Sheet` draws it the same way). The window behind, the title bar and the sidebar are on `canvas`, so they read as one frame around the panels.

The page fills the panel, its header up in the title bar; on a list or grid page the toolbar stays put too, and the page's `TaskList`, `Board` or `VirtualCardGrid` fills the height left under it (through `PageContent`) and scrolls itself, so the page never scrolls (the `ListPage` story). A Home or document page keeps its own height and scrolls whole inside its `PageContent`, never the window (`data-slot="page-scroll"`). Whichever it is, the app's router scrolls the page's scroller to the top on a new page and restores every scroller on Back and Forward (`docs/renderer/routing.md`, "Scrolling"). `onBack`/`onForward`/`canGoBack`/`canGoForward` drive the title bar's arrows; the app passes its router's history.

A page docks a sheet by portalling its `SheetContent` into `useWorkspaceShell().sheetContainer`, the column at the page's panel's right. The column is `sheet-width` and the 8px gap while an open sheet is in it (`:has([data-sheet][data-open])`, which `SheetContent` marks) and 0 wide otherwise, so there is no open flag to keep in step. The column opening is the page narrowing, in one move: its width slides in `duration-slow` as it opens and `duration-medium` as it shuts (an exit is quicker), both `ease-surface`, so the page never jumps. It clips with `clip-path` rather than `overflow`, cutting flush only at its left edge, where the sheet slides in, so the sheet's `shadow-panel` still shows above, below and into the window's 8px right margin. The left edge clips only while the column moves: once open it lets go (a step at the end of the opening), so a popover opened in the sheet, which Base UI portals into the sheet's own, can reach over the page; a close clips again at once. To slide out, a sheet has to stay mounted while it closes: pass `open={false}` and unmount it from `onOpenChangeComplete` (the tasks page's `TaskSheet` does), rather than unmounting it at once.

The shell **fades in as it appears**, in `duration-slow` (`ease-surface`), growing from 99%: in the app that's after the splash, at startup and on a switch of workspace, since a page changing inside the shell doesn't mount it again. Nothing moves under `prefers-reduced-motion`.

## Motion

- **The sheet column:** opens in `duration-slow` and shuts in `duration-medium`, `ease-surface`; the page narrows and widens with it in the same transition.
- **The sidebar's column:** slides shut and open in `duration-slow` (`ease-surface`), the panel widening with it; the drawer slides in from the window's edge in the same time, and leaves with its backdrop in `duration-medium`.
- **The shell:** fades in from 99% in `duration-slow` as it appears.
- **The search field:** its fill and edge change in `duration-fast` on hover; its focus ring appears at once.
- **Reduced motion:** every duration is 0ms (tokens.css), so each of these reaches the same end state at once. The `DockedSheetReducedMotion` story checks it (Storybook's Motion toolbar: Reduced, `globals=motion:reduce`).

## Platforms

The shell follows the window frame (`WindowFrameProvider`; README "Window frame"), and sets `data-platform`:

- **macOS:** the system's traffic lights sit at the title bar's start, which keeps their room.
- **Windows:** the menu button at the title bar's start; Windows draws its caption buttons over the title bar's right end, where the bar has nothing. In stories (`controls: 'drawn'`) the shell paints the caption buttons.
- **Linux:** the system draws its own title bar above the window, so the shell's is a row of the toggle, back and forward under it.

The grid is the same on every platform: two rows, `title-bar-height` and the rest, and two columns, the sidebar's and the panel's (`bar bar` / `sidebar body`). The title bar is a grid of its own: `sidebar-width`, the middle, and the page's actions.

**Base UI:** `Drawer` for the hidden sidebar (non-modal while peeking, modal once pinned, which traps focus; Esc, an outside click and a swipe close it). Layout is a CSS grid with a container query on the shell's own width.
