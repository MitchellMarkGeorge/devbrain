import { Extension, type Editor } from '@tiptap/core';
import { Fragment, NodeRange, type ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { setLinkEditing } from './editor-host';

/**
 * The writing keys that belong to no one node (docs/editor.md, "Writing keys"); a node's own are
 * on its extension (heading.ts, lists.ts, code-block.ts):
 *
 * - Tab that nothing else used (a list item sinking, a table's next cell, code indenting) does
 *   nothing, so it never leaves the text. Two ways out stay for the keyboard: ⇧Tab outside a
 *   list, a table and a code block moves focus back, and Tab in an editor with nothing written
 *   moves on, as from an empty field (a dialog's description).
 * - ↑ on the first line of a document that starts with a callout, a quote, a code block or a
 *   collapsible section makes an empty paragraph above it.
 * - ⌥↑ and ⌥↓ move the caret's block, or the selected ones, among their siblings: a list item in
 *   its list, a paragraph in its callout. One that is alone there takes its list or callout along.
 * - A `` ` ``, `*`, `_` or `[` typed over selected text wraps it rather than replacing it: code,
 *   emphasis (italic, then bold, then both, as markdown's stars count), and the link editor.
 *
 * It is registered after the "/" and "@" menus (RichTextEditor), so its keys come before
 * TipTap's; each stands aside while a menu is open.
 */

// nodes whose children are moved among each other by ⌥↑ and ⌥↓
const CONTAINERS = new Set([
  'doc',
  'blockquote',
  'callout',
  'detailsContent',
  'bulletList',
  'orderedList',
  'taskList',
  'tableCell',
  'tableHeader',
]);

// first blocks with no line to write on above them: ↑ at their top makes one. (A table has the
// gap cursor; a list's first item is pushed down by ↵ at its start.)
const NO_WAY_ABOVE = new Set(['callout', 'blockquote', 'codeBlock', 'details']);

function menuOpen(editor: Editor): boolean {
  return Boolean(editor.storage.editorHost?.menuAria);
}

/**
 * The sibling blocks ⌥↑ and ⌥↓ move for a selection: the caret's block in its container (a list
 * item in its list), or every one a selection touches. Blocks that are all their container holds
 * move the container instead (a list's only item moves the list), as long as nothing else would
 * come along with it.
 */
function movableRange($from: ResolvedPos, $to: ResolvedPos): NodeRange | null {
  let range = $from.blockRange($to, (node) => CONTAINERS.has(node.type.name));
  while (range && range.depth > 0) {
    if (range.startIndex > 0 || range.endIndex < range.parent.childCount) break;
    let depth = range.depth - 1;
    while (depth > 0 && !CONTAINERS.has($from.node(depth).type.name)) {
      if ($from.node(depth).childCount !== 1) return range;
      depth -= 1;
    }
    range = new NodeRange($from, $to, depth);
  }
  return range ?? null;
}

/**
 * Moves the selection's blocks one sibling up (-1) or down (1). true when the key was the
 * editor's, also where there is nowhere to move: the caret never jumps instead.
 */
function moveBlocks(editor: Editor, direction: -1 | 1): boolean {
  const { state } = editor;
  const { selection } = state;
  const isNode = selection instanceof NodeSelection;
  if (!(selection instanceof TextSelection) && !isNode) return false;
  const range = movableRange(selection.$from, selection.$to);
  if (!range) return false;

  const { parent } = range;
  const moved = state.doc.slice(range.start, range.end).content;
  const tr = state.tr;
  let offset: number;
  if (direction < 0) {
    if (range.startIndex === 0) return true;
    const previous = parent.child(range.startIndex - 1);
    offset = -previous.nodeSize;
    tr.replaceWith(range.start + offset, range.end, moved.append(Fragment.from(previous)));
  } else {
    if (range.endIndex === parent.childCount) return true;
    const next = parent.child(range.endIndex);
    offset = next.nodeSize;
    tr.replaceWith(range.start, range.end + offset, Fragment.from(next).append(moved));
  }
  tr.setSelection(
    isNode
      ? NodeSelection.create(tr.doc, selection.from + offset)
      : TextSelection.create(tr.doc, selection.anchor + offset, selection.head + offset),
  );
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

// whether the caret is on its textblock's first line: no line break before it (code, a ⇧↵), and
// none the view measures from wrapping. Where nothing can be measured the text counts as one line.
function onFirstLine(view: EditorView): boolean {
  const { $from } = view.state.selection;
  if ($from.parent.textBetween(0, $from.parentOffset, undefined, '\n').includes('\n')) return false;
  try {
    return view.endOfTextblock('up');
  } catch {
    return true;
  }
}

// what a wrapping character does to the selected text; false leaves the character to be typed
function wrapSelection(editor: Editor, character: string): boolean {
  switch (character) {
    case '`':
      return editor.commands.toggleCode();
    case '*':
    case '_': {
      // as the stars of markdown count: italic, bold, both, then none
      const italic = editor.isActive('italic');
      const bold = editor.isActive('bold');
      const chain = editor.chain();
      if (!italic && !bold) chain.setItalic();
      else if (italic && !bold) chain.unsetItalic().setBold();
      else if (!italic) chain.setItalic();
      else chain.unsetItalic().unsetBold();
      return chain.run();
    }
    case '[':
      // the link editor is the format toolbar's, which only an editor with a host draws
      if (!editor.storage.editorHost) return false;
      setLinkEditing(editor, true);
      return true;
    default:
      return false;
  }
}

// Tab that nothing else used (a list item sinking, a table's next cell) stays in the text: last
// of every extension's keys. An editor with nothing written lets it through, so Tab still walks
// past an empty description to a dialog's next field.
const KeepTab = Extension.create({
  name: 'keepTab',
  priority: 1,

  addKeyboardShortcuts() {
    return { Tab: ({ editor }) => !editor.isEmpty };
  },
});

export const WritingKeys = Extension.create({
  name: 'writingKeys',

  addExtensions() {
    return [KeepTab];
  },

  addKeyboardShortcuts() {
    const editor = this.editor;
    return {
      ArrowUp: () => {
        if (menuOpen(editor)) return false;
        const { state, view } = editor;
        const { selection, doc } = state;
        const { $from } = selection;
        if (!selection.empty || !(selection instanceof TextSelection)) return false;
        if (!doc.firstChild || !NO_WAY_ABOVE.has(doc.firstChild.type.name)) return false;
        // in the document's first textblock: first in each block around it
        for (let depth = 0; depth < $from.depth; depth += 1) {
          if ($from.index(depth) !== 0) return false;
        }
        if (!onFirstLine(view)) return false;
        const tr = state.tr.insert(0, state.schema.nodes.paragraph.create());
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)).scrollIntoView());
        return true;
      },

      'Alt-ArrowUp': () => !menuOpen(editor) && moveBlocks(editor, -1),
      'Alt-ArrowDown': () => !menuOpen(editor) && moveBlocks(editor, 1),
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        props: {
          handleTextInput(view, from, to, text) {
            const { selection } = view.state;
            if (
              view.composing ||
              !(selection instanceof TextSelection) ||
              selection.empty ||
              selection.from !== from ||
              selection.to !== to
            ) {
              return false;
            }
            const { $from, $to } = selection;
            // in code the character is itself; so is every one but ` over inline code
            if ($from.parent.type.spec.code || $to.parent.type.spec.code) return false;
            const { code } = view.state.schema.marks;
            if (text !== '`' && code && view.state.doc.rangeHasMark(from, to, code)) return false;
            return wrapSelection(editor, text);
          },
        },
      }),
    ];
  },
});
