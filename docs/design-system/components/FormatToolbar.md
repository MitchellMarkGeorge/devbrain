# FormatToolbar

The floating toolbar over a text selection in the note editor (shown once the selection has rested 100ms, so it doesn't chase a drag), 8px above the selected text's first line and centred on what is selected on that line (over a selected word, not the rest of its block), and kept 8px inside whatever clips it. It never covers selected text: with no room above the first line it goes 8px under the selection's last line instead, so Select all on a text at the top of its page puts it under the text (the editor positions it, in `FormatBubble`; the component draws it). An overlay, drawn as a menu is: `overlay` glass with its backdrop blur and `shadow-overlay`, no outline, 12px corners (`radius-xl`), 4px in, its 8px-cornered (`radius-lg`) buttons 2px apart:

- the block type ("Text ⌄", 13px medium) opening the `TurnIntoMenu`;
- a 16px `border-strong` rule, then Bold, Italic, Underline, Strikethrough, Code and Link: 24px buttons with 16px `muted-foreground` icons;
- another rule, then the colour button (an "A" over a 2px bar in the last colour used) opening the `ColourMenu`, and Turn into task.

An editor whose text has no colours or can't make tasks leaves those buttons out (`showColour`, `showTurnIntoTask`); with both gone, so is the rule before them.

A pressed mark has the `item-hover` fill and a `foreground` icon; so does the button whose menu is open. Tooltips name each button with its shortcut (⌘B, ⌘I, ⌘U, ⌘⇧X, ⌘E, ⌘K).

**Base UI:** `Toolbar` (`Root`, `Button`, `Separator`) with `Toggle` for the marks; `Menu` triggers for the two menus.

**Names.** The block type button is named with what it shows, then what it does ("Heading 1, turn into"), so a voice command saying the shown words reaches it.
