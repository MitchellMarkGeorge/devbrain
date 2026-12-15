# Command

The command palette: a search row over grouped results, group labels 12px medium `muted-foreground`, items like menu items. As a picker it sits on the menu's glass.

- The search row is a picker's: a 32px field with no box, 12px in, a `border` hairline under it.
- **⌘K search** (`CommandDialog`): a dialog's surface (opaque `dialog`, 16px corners, `shadow-dialog`), 600px wide (`command-width`), hanging 120px from the window's top over the backdrop, centred on the window. The search first: a 52px field with no box, 16px in, 15px text (`text-md`) in `foreground-strong`, the search icon and `<Kbd>Esc</Kbd>` at its end (`trailing`). Then the scopes (All / Tasks / Notes / Projects / Events) as `ToggleGroup`'s `views` (plain words, the current one on the control surface) with each type's icon and result count (`CommandToolbar`, 12px in), a hairline under them. Results 8px in from the sides.
- Results are grouped by kind under 12px medium `muted-foreground` labels (8px × 8px above, 4px below), each followed by its count in regular weight; link groups such as "Go to" have no count.
- Results (`CommandItem variant="result"`): 36px (`row-height`), 8px padding, 10px gap, the menu item's 8px corners; the icon (status icon, file, coloured folder, event's colour bar), the title (a synced task's `SourcePill` after it, `trailing`), the meta on the right in 12px `muted-foreground` (`meta`: the project, "2h ago", "Due Jul 1"), and a ↵ `Kbd` on the highlighted one, centred on the row (also in a two-line row, where the icon, title and meta keep to the top line). Notes, projects and events add a two-line 12px `muted-foreground` snippet (`description`). `CommandMatch` sets the searched words in semibold `foreground-strong`.
- The foot (`CommandFooter`): 36px under a `border` hairline, 16px in, no band, hints 16px apart (`CommandHint`: a `Kbd` and 12px `muted-foreground` text): ↑↓ Navigate, ↵ Open, Tab Change filter.
- Use for "Link to…" and ⌘K search. Value pickers inside menus (projects) use `ProjectPicker` instead. The editor's "/" and "@" menus are not a Command: the caret stays in the note while they are open, so they are the `SlashMenu` and `MentionMenu`, which the editor drives.

**Base UI:** `Autocomplete` in a `Dialog`, following Base UI's command-palette pattern (it replaces shadcn's cmdk). Styles key off `data-highlighted` on items.

**Motion:** the ⌘K dialog moves as `Dialog` does: the backdrop fades as it rises 8px from 97%, in 200ms on `ease-surface`, and it leaves in 150ms; under reduced motion it only appears and goes (story `ReducedMotion`). As a picker it opens as a menu does.

**Shortcuts and screen readers.** A `CommandItem`'s `shortcut` is drawn for the eye only and given as its `aria-keyshortcuts`, as a menu item's; the ↵ `Kbd` on the highlighted result is a hint, hidden from screen readers, so a result is named by its title. Name the list (`CommandList aria-label="Results"` in ⌘K search).
