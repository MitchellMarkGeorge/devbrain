import { Extension, InputRule, wrappingInputRule, type Editor } from '@tiptap/core';
import { Fragment, NodeRange, type Node, type ResolvedPos } from '@tiptap/pm/model';
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { isKnownLanguage } from '../code-languages';
import { setLinkEditing } from './editor-host';

/**
 * The keys and typed shortcuts that make writing flow, on top of TipTap's own (docs/editor.md,
 * "Writing keys"):
 *
 * - ⌫ at the start of a heading turns it back into a paragraph. (A list item, a to-do and a quote
 *   already unwrap there, a nested item outdenting first: TipTap's list keymap and ProseMirror's
 *   join.)
 * - Tab never leaves the text. In a code block it indents the caret's line, or every selected
 *   line, and ⇧Tab outdents; in a list and a table it is still TipTap's (sink the item, the next
 *   cell); anywhere else it does nothing. Two ways out stay for the keyboard: ⇧Tab outside a
 *   list, a table and a code block moves focus back, and Tab in an editor with nothing written
 *   moves on, as from an empty field (a dialog's description).
 * - `[ ] `, `[x] ` or `[] ` typed at the start of a bullet item turns the item into a to-do
 *   (`- [ ] ` in full: the `- ` has made the bullet by then). `1) ` starts a numbered list, as
 *   `1. ` does.
 * - A language's name typed as the only text of a code block just opened, then ↵, becomes the
 *   block's language (` ```ts ↵ `, the fence having opened on its third backtick).
 * - ↑ on the first line of a document that starts with a callout, a quote, a code block or a
 *   collapsible section makes an empty paragraph above it. → at the end of a last code block
 *   leaves it, as ↓ does. ⌘A in a code block selects its code, and the document on a second press.
 * - ⌘↵ in a to-do ticks or unticks it.
 * - ⌥↑ and ⌥↓ move the caret's block, or the selected ones, among their siblings: a list item in
 *   its list, a paragraph in its callout. One that is alone there takes its list or callout along.
 * - A `` ` ``, `*`, `_` or `[` typed over selected text wraps it rather than replacing it: code,
 *   emphasis (italic, then bold, then both, as markdown's stars count), and the link editor.
 *
 * It is registered after the "/" and "@" menus (RichTextEditor), so its keys come before
 * TipTap's; each stands aside while a menu is open.
 */

// the spaces a Tab indents code by
const CODE_INDENT = '  ';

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

// the code block just opened, while it can still be given its language by name: where it starts
const openedCodeBlockKey = new PluginKey<number | null>('openedCodeBlock');

function menuOpen(editor: Editor): boolean {
  return Boolean(editor.storage.editorHost?.menuAria);
}

function inCode($pos: ResolvedPos): boolean {
  return $pos.parent.type.name === 'codeBlock';
}

// the list item or to-do the position is in: the nearest, and how deep it is
function itemAround($pos: ResolvedPos): { node: Node; depth: number } | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    if (node.type.name === 'listItem' || node.type.name === 'taskItem') return { node, depth };
  }
  return null;
}

/** Indents (or outdents) the code lines the selection touches; a caret alone inserts the indent. */
function indentCode(state: EditorState, outdent: boolean): Transaction | null {
  const { selection } = state;
  const { $from, $to } = selection;
  if (!inCode($from) || !$from.sameParent($to)) return null;
  const tr = state.tr;
  if (selection.empty && !outdent) return tr.insertText(CODE_INDENT);

  const text = $from.parent.textContent;
  const start = $from.start();
  // where each touched line starts; a selection ending at a line's start doesn't touch that line
  const lines = [text.lastIndexOf('\n', $from.parentOffset - 1) + 1];
  for (;;) {
    const lineEnd = text.indexOf('\n', lines[lines.length - 1]);
    if (lineEnd === -1 || lineEnd + 1 >= $to.parentOffset) break;
    lines.push(lineEnd + 1);
  }
  // from the last, so the earlier lines' positions hold
  for (const line of lines.reverse()) {
    if (!outdent) {
      // an empty line among the selected ones stays empty
      if (lines.length === 1 || (text[line] !== '\n' && line < text.length)) {
        tr.insertText(CODE_INDENT, start + line);
      }
      continue;
    }
    const indent = /^(?:\t| {1,2})/.exec(text.slice(line, line + CODE_INDENT.length));
    if (indent) tr.delete(start + line, start + line + indent[0].length);
  }
  return tr;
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

/** Turns the bullet item whose text starts with the typed `[ ]` into a to-do, in a list of its own. */
function bulletToTodo(state: EditorState, from: number, to: number, checked: boolean): boolean {
  const { taskList, taskItem } = state.schema.nodes;
  const $from = state.doc.resolve(from);
  if (!taskList || !taskItem || $from.depth < 2) return false;
  const paragraph = $from.parent;
  const item = $from.node(-1);
  const list = $from.node(-2);
  if (
    paragraph.type.name !== 'paragraph' ||
    item.type.name !== 'listItem' ||
    list.type.name !== 'bulletList' ||
    $from.index(-1) !== 0
  ) {
    return false;
  }

  const index = $from.index(-2);
  const children: Node[] = [];
  list.forEach((child) => children.push(child));
  const todo = taskItem.create(
    { checked },
    item.content.replaceChild(0, paragraph.cut(to - $from.start())),
  );
  // the items before and after stay bullets, in lists of their own
  const before = index > 0 ? list.copy(Fragment.from(children.slice(0, index))) : null;
  const after =
    index < children.length - 1 ? list.copy(Fragment.from(children.slice(index + 1))) : null;
  const todos = taskList.create(null, todo);

  const tr = state.tr;
  const listPos = $from.before(-2);
  const todosPos = listPos + (before?.nodeSize ?? 0);
  tr.replaceWith(
    listPos,
    listPos + list.nodeSize,
    [before, todos, after].filter((node) => node !== null),
  );
  const replaced = tr.steps.length;
  // a to-do typed next to a to-do list joins it
  const todosEnd = todosPos + todos.nodeSize;
  if (tr.doc.resolve(todosEnd).nodeAfter?.type === taskList) tr.join(todosEnd);
  if (tr.doc.resolve(todosPos).nodeBefore?.type === taskList) tr.join(todosPos);
  // in the to-do's paragraph: past the list's, the item's and the paragraph's start
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.slice(replaced).map(todosPos + 3)));
  return true;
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

  addInputRules() {
    const rules = [
      new InputRule({
        find: /^\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const checked = match[1].toLowerCase() === 'x';
          return bulletToTodo(state, range.from, range.to, checked) ? undefined : null;
        },
      }),
    ];
    const { orderedList } = this.editor.schema.nodes;
    if (orderedList) {
      rules.push(
        // `1) `, as TipTap's own rule reads `1. `
        wrappingInputRule({
          find: /^(\d+)\)\s$/,
          type: orderedList,
          getAttributes: (match) => ({ start: Number(match[1]) }),
          joinPredicate: (match, node) => node.childCount + node.attrs.start === Number(match[1]),
        }),
      );
    }
    return rules;
  },

  addKeyboardShortcuts() {
    const editor = this.editor;
    return {
      Backspace: () => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parentOffset !== 0 || $from.parent.type.name !== 'heading') {
          return false;
        }
        // "# " just typed comes back as its text first, as ⌫ after any typed shortcut does
        if (editor.commands.undoInputRule()) return true;
        return editor.commands.setNode('paragraph');
      },

      Tab: () => {
        if (menuOpen(editor)) return false;
        const tr = indentCode(editor.state, false);
        if (tr) editor.view.dispatch(tr.scrollIntoView());
        return tr !== null;
      },
      'Shift-Tab': () => {
        if (menuOpen(editor)) return false;
        const tr = indentCode(editor.state, true);
        if (tr) editor.view.dispatch(tr.scrollIntoView());
        return tr !== null;
      },

      Enter: () => {
        if (menuOpen(editor)) return false;
        const { state } = editor;
        const opened = openedCodeBlockKey.getState(state);
        const { $from } = state.selection;
        if (opened == null || $from.parentOffset !== $from.parent.content.size) return false;
        const language = $from.parent.textContent.trim().toLowerCase();
        if (!isKnownLanguage(language)) return false;
        editor.view.dispatch(
          state.tr
            .setNodeMarkup(opened, undefined, { ...$from.parent.attrs, language })
            .delete($from.start(), $from.end()),
        );
        return true;
      },

      'Mod-Enter': () => {
        const { state } = editor;
        const { $from } = state.selection;
        // ⌘↵ in code leaves the block
        if (inCode($from)) return false;
        const item = itemAround($from);
        if (item?.node.type.name !== 'taskItem') return false;
        editor.view.dispatch(
          state.tr.setNodeMarkup($from.before(item.depth), undefined, {
            ...item.node.attrs,
            checked: !item.node.attrs.checked,
          }),
        );
        return true;
      },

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

      ArrowRight: () => {
        const { $from, empty } = editor.state.selection;
        if (!empty || !inCode($from) || $from.parentOffset !== $from.parent.content.size) {
          return false;
        }
        // with a block after it, → goes there by itself
        if (editor.state.doc.nodeAt($from.after())) return false;
        return editor.commands.exitCode();
      },

      'Mod-a': () => {
        const { $from, $to, from, to } = editor.state.selection;
        if (!inCode($from) || !$from.sameParent($to) || !$from.parent.content.size) return false;
        if (from === $from.start() && to === $from.end()) return false;
        return editor.commands.setTextSelection({ from: $from.start(), to: $from.end() });
      },

      'Alt-ArrowUp': () => !menuOpen(editor) && moveBlocks(editor, -1),
      'Alt-ArrowDown': () => !menuOpen(editor) && moveBlocks(editor, 1),
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin<number | null>({
        key: openedCodeBlockKey,
        state: {
          init: () => null,
          // The block stays "just opened" while the caret is in it and it holds one line and no
          // language: what a fence's info string could still be.
          apply(tr, opened, oldState, newState) {
            const { selection } = newState;
            const block = selection.$from.parent;
            if (
              !selection.empty ||
              block.type.name !== 'codeBlock' ||
              block.attrs.language ||
              block.textContent.includes('\n')
            ) {
              return null;
            }
            const pos = selection.$from.before();
            if (opened !== null && tr.mapping.map(opened) === pos) return pos;
            // opened by this change: empty, where the caret's block was not code before
            const wasCode = oldState.selection.$from.parent.type.name === 'codeBlock';
            return tr.docChanged && !block.content.size && !wasCode ? pos : null;
          },
        },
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
