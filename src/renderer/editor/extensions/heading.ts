import { Heading } from '@tiptap/extension-heading';

/**
 * TipTap's heading, with one key of its own: ⌫ at its start turns it back into a paragraph, as a
 * list item, a to-do, a quote and a callout already unwrap there. (TipTap's does nothing at the
 * top of the document, and elsewhere joins the heading's text onto the block before.)
 */
export const DocumentHeading = Heading.extend({
  addKeyboardShortcuts() {
    const editor = this.editor;
    return {
      ...this.parent?.(),
      Backspace: () => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parentOffset !== 0 || $from.parent.type !== this.type) return false;
        // "# " just typed comes back as its text first, as ⌫ after any typed shortcut does
        if (editor.commands.undoInputRule()) return true;
        return editor.commands.setNode('paragraph');
      },
    };
  },
});
