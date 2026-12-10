# AppShell

The window outside a workspace (Figma "Splash", "Welcome", "Create workspace" and the Welcome error states; also the window's error pages): no sidebar, the title bar's start in a `title-bar-height` (44px) draggable strip (the traffic lights on macOS; the menu button on Windows, whose caption buttons sit at the strip's right; no strip on Linux, under the system's title bar), and one centred column at most 480px wide: the mark (`Logomark`, 40px; 60px on the splash), the title (30px semibold `foreground-strong`, 38px under the mark) and a 13px `muted-foreground` line, then the content 32px below (a `WorkspaceList`, the Create / Open buttons, the Create workspace form). An optional footer link sits at the window's foot ("What's a workspace?"), and an optional way back (`back`: a ghost "Back" with Esc) in the panel's top left corner, 12px in, as Linear's and Typeform's onboarding place it, rather than beside the page's primary.

**The panel:** as inside a workspace (`WorkspaceShell`), the window is the `canvas`, and the column and the footer sit on a panel lifted off it: `panel`, `shadow-panel` (a 1px edge, then a soft drop), `radius-xl` corners and no border, inset 8px from the window's sides and foot under the strip (and from its top on Linux, which has no strip). The panel scrolls inside itself, so the strip stays put.

**Motion:** none of its own; under reduced motion nothing changes.

Inside a workspace the window is a `WorkspaceShell` instead (the sidebar, the page's header, sheets).

**Base UI:** No Base UI part: plain markup.
