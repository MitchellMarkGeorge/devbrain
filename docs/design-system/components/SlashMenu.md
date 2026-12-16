# SlashMenu

The note editor's "/" menu, 260px wide under the caret, drawn as a menu: groups under labels with separators between them, 24px items with a 16px icon, the label and the Markdown shortcut on the right.

- **Basic blocks**: Text, Heading 1 (#), Heading 2 (##), Heading 3 (###), Code (```), Quote (>), Callout (a Note `Callout`, its kind changed from its title).
- **Lists**: Bulleted list (-), Numbered list (1.), To-do list ([ ]).
- **DevBrain**: Task, Link to note, Link to task, Mention event.
- **Others**: Divider (---), Table, Collapsible section (a `<details>` section in the note). While Table is highlighted, the `TableSizePicker` opens beside the list to pick its size (→ moves the keys into it). Table is left out in a table's cell, as a Markdown table can't hold one.

**Placement.** Below the caret, or above it when there's more room there, kept 8px inside the window. It is `fixed`, so it never makes the page or window taller, and no taller than 560px, 70% of the window or the room it has beside the caret (`--suggestion-max-height`, which the editor sets as it places it). Past that its items scroll in a `ScrollArea` inside the menu's surface, the thin scrollbar drawn over its edge; the list itself is the area's viewport (`role="listbox"`, never focused, as the caret stays in the editor), and ↑/↓ keep the highlighted item in view.

Typing after the "/" narrows the list to the items whose name (or a keyword such as "h1") matches; empty groups drop out, and nothing matching shows "No results". The first match is highlighted.

The caret stays in the editor while the menu is open: the editor passes ↑, ↓, Enter and Tab on through `handleRef` (`onKeyDown` returns true when the menu used the key, as editor libraries' suggestion plugins expect). Pointing at an item highlights it; clicking picks it. `SuggestionPopup` holds the menu on the page while it is open: a Base UI popover against the typed "/" (a virtual anchor), 4px under it and kept 8px inside the window, at `--z-overlay`, no taller than the room it has (its `--available-height`, which the menu's height reads). It never takes focus and its open state is the editor's; it reports a press outside it (`onOutsidePress`). `SuggestionMenu` is the list underneath, shared with the `MentionMenu`; it keeps its own highlight, or takes it from an owner (`highlighted`, `onHighlightedChange`), as the slash menu does to show the size picker in the same render as Table's highlight. Since focus stays in the editor, the editor's element names the list (`aria-controls`, the list's `id`) and the highlighted item (`aria-activedescendant`, from `onActiveDescendantChange`) while the menu is open, so a screen reader announces each item as ↑ and ↓ move.

**Base UI:** No Base UI part (the editor keeps focus): a `listbox` with `option`s and `aria-activedescendant`, styled with the menu's classes. Its options are in `group`s named by their labels, and the line between two groups is drawn only (`aria-hidden`): a listbox holds options and groups alone. With nothing to show there is no listbox (it would hold no options): the empty text ("No results") is a `status`, named as the list was.
