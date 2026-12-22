# Tooltip

The overlay at its smallest: one 26px line on the overlay's glass (`overlay`, `shadow-overlay`), 8px corners, 4px × 8px padding, 12px regular `foreground-strong` text, and an optional `shortcut` 8px after it in the secondary grey ("New task C", "Hide sidebar ⌘\\"), written as on macOS. Tooltips follow the theme, light in light, as the other overlays do.

- Names icon-only buttons and shows truncated names in full; never the only place for an action.
- `TooltipProvider` waits 400ms before the first one shows; between neighbours they then show at once. The app mounts one at its root (`RootLayout`), so dialogs and the pages outside a workspace have it too; `WorkspaceShell` has its own for where it is drawn alone (Storybook).
- On a menu's trigger (a task row's status glyph), build it from its parts so one button opens both: `TooltipRoot` around the menu, `<TooltipTrigger render={button} />` as the menu's trigger, and `<TooltipContent><TooltipLabel content="Status" shortcut="S" /></TooltipContent>`. `TooltipLabel` draws the text and keys as `Tooltip` does.

**Base UI:** `Tooltip.Provider`, `Tooltip.Root`, `Tooltip.Trigger`, `Tooltip.Positioner`, `Tooltip.Popup` (optional `Tooltip.Arrow`). Styles key off `data-open`, `data-side`, `data-instant`, `data-starting-style` / `data-ending-style`.

**Motion:** as every overlay: it grows from its trigger, from 96% and 4px toward it, as it fades in (`duration-normal`, `ease-out`), and leaves in `duration-fast`; one shown at once after a neighbour (`data-instant`) doesn't animate. Under reduced motion it only appears and goes (story `ReducedMotion`).
