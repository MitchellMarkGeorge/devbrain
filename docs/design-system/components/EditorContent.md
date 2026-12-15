# EditorContent

The note editor's block styles, for whichever editor library DevBrain adopts: wrap the editor's content element in `EditorContent` (or give it `editorContentClassName`). It styles the HTML editors emit, so the library needs no styling of its own. `EditorTitle` is the note's title above it.

- **Title**: 24px semibold `foreground-strong`; "Untitled" in `placeholder-foreground` while empty. `size="lg"` makes it 30px (`text-3xl`, -0.01em tracking): a project's name over its overview, the page above its work. `size="page"` makes it 28px (`text-title-page`, -0.01em tracking): a task's page, so its title stands clear of the pills under it. Notes keep 24px. Editable, it is `contentEditable="plaintext-only"`: pasting or dropping rich text, such as a heading copied from the body, keeps the words and drops the markup. It stays one line: a line break left by a paste or a drop becomes a space, and a cleared title is left empty, so the placeholder shows again.
- **Text**: 14px / 20px `foreground`, blocks 12px apart. Headings in semibold `foreground-strong`: H1 24px, H2 20px, H3 16px, H4–H6 14px, 24px above them.
- **Lists**: 20px indent, items 6px apart, markers in `muted-foreground`.
- **To-dos** (Tiptap's task list markup): the design system's `Checkbox` (the editor draws it in a React node view, `src/renderer/editor/TaskItemView.tsx`) then the text, 8px apart, 28px rows; done ones struck through in `muted-foreground`. The node view's wrapper between the item and its parts is `display: contents`, so plain markup and the editor's lay out alike.
- **Code blocks** (`pre[data-language]`): a `card` panel with 8px corners, 12px × 16px padding, the language as a 12px `muted-foreground` label, the code in 13px mono. The editor draws its code blocks with `CodeBlock`, which adds the language menu and the syntax colours.
- **Quotes**: a 2px `border-strong` bar, the text 12px in from it in `muted-foreground`.
- **Inline**: links underlined in `muted-foreground`, inline code on `item-hover` in 13px mono (`font-mono`), highlights on `item-hover` (or the ColourMenu's colours), the selection the accent at 35% (blue for selection, as everywhere: never a user's swatch).
- **Tables**: full width, fixed columns, inside a 1px `edge` outline with 6px corners; 6px × 8px cells with `border` lines between every row and column. The header row sits on a `muted` fill, its text in medium `foreground`. Cells a drag selects take `accent-tint`, as a selected row does; cells a delete would remove, while it is pointed at (`.tableCellDanger`), a 12% `danger` tint. The controls around an editable table are the `TableHandle`, `TableMenu` and `TableToolbar`.
- **Collapsible sections** (Tiptap's details markup, `<details>` in the note): a 20px chevron button in `muted-foreground` (`item-hover` on hover) that turns down when open, then the summary in medium `foreground-strong` with the body 4px under it, hidden while closed.
- **Sub- and superscript** at 0.75em; keys (`<kbd>`) are the `Kbd` component.
- **Unsupported HTML**, shown as its source text, in mono `muted-foreground`.
- **Selection**: a selected block (a divider, a section) has a 2px `focus-ring` outline, the selection's accent.
- **Placeholders**: an empty block with `data-placeholder` shows it in `placeholder-foreground`, a step quieter than secondary text ("Start writing, or press / for commands…", "Press / for commands…", "Heading 2").

The rich-text editor itself is not part of the design system yet; the floating chrome around it is (`FormatToolbar`, `LinkToolbar`, `TurnIntoMenu`, `ColourMenu`, `SlashMenu`, `MentionMenu`).

**`EditorTitle` and screen readers.** It is the page's `h1`. Editable (`contentEditable`), the text inside it is the field: a `span` with `role="textbox"`, named by the `aria-label` you pass ("Title", "Name"), which takes the ref, the handlers and the other props. So the heading is named by the title itself (heading navigation lists "Implement OAuth2 PKCE flow", not "Title"), and a screen reader hears the field can be edited, as a sheet's title (an `h2` holding its input) does. Shown only, it is the heading alone, read as its text, and the `aria-label` is dropped.
