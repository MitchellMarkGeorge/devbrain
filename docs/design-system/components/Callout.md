# Callout

A note's callout, GitHub's alert (`> [!WARNING]` in the note's markdown): the quote's 2px bar in the kind's colour, 12px in to the text, then the kind's 16px icon in that colour and its name in 13px medium `foreground-strong`, over the body in `foreground`, 4px apart. It sits in `EditorContent` with the other blocks, 12px under the one before.

| Kind      | Icon                     | Colour          |
| --------- | ------------------------ | --------------- |
| Note      | `info`                   | `swatch-blue`   |
| Tip       | `lightbulb`              | `swatch-green`  |
| Important | `message-square-warning` | `swatch-indigo` |
| Warning   | `triangle-alert`         | `swatch-amber`  |
| Caution   | `octagon-alert`          | `swatch-red`    |

- The colour is on the bar and the icon, never the name: as text the swatches fell under 4.5:1 in light (amber 2.1:1 on white). The icon takes it through `glyphColor` (`entity-glyph-amount`), darker in light so amber and green keep 3:1, as every coloured glyph does. The chevron that opens the kind's menu is `muted-foreground`.
- In the editor the title is a button (`onKindChange`): pointing at it fills it with `item-hover` and shows a 12px chevron; it opens a menu, "Callout", of the five kinds with their icons, the current one ticked. The slash menu inserts a Note callout.
- The body holds any blocks: paragraphs, lists, code.

**Base UI:** `Menu` (`RadioGroup`, `RadioItem`) inside DevBrain's `DropdownMenuContent`, for the kind menu.
