import { mergeAttributes, textblockTypeInputRule, type Editor } from '@tiptap/core';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { highlighter, isKnownLanguage } from '../code-languages';

/**
 * A code block, highlighted in its language (code-languages.ts); its `pre` carries the language,
 * which EditorContent shows as a label where the CodeBlock component doesn't draw it.
 *
 * Its keys, beside TipTap's (docs/editor.md, "Writing keys"):
 *
 * - Three backticks or tildes at the start of a line open a block at once. A language's name
 *   typed as the only text of a block just opened, then ↵, becomes its language (` ```ts ↵ `).
 * - Tab indents the caret's line, or every selected line, and ⇧Tab outdents: Tab never leaves
 *   the code.
 * - → at the end of a last code block leaves it, as ↓ does. ⌘A selects the code, and the
 *   document on a second press.
 */

// the spaces a Tab indents code by
const CODE_INDENT = '  ';

// the code block just opened, while it can still be given its language by name: where it starts
const openedCodeBlockKey = new PluginKey<number | null>('openedCodeBlock');

/** Indents (or outdents) the code lines the selection touches; a caret alone inserts the indent. */
function indentCode(state: EditorState, outdent: boolean): Transaction | null {
  const { selection } = state;
  const { $from, $to } = selection;
  if ($from.parent.type.name !== 'codeBlock' || !$from.sameParent($to)) return null;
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

// Tab or ⇧Tab in a code block; false outside one
function indent(editor: Editor, outdent: boolean): boolean {
  const tr = indentCode(editor.state, outdent);
  if (tr) editor.view.dispatch(tr.scrollIntoView());
  return tr !== null;
}

// ↵ after a language's name alone in a block just opened: the name becomes the block's language
function nameLanguage(editor: Editor): boolean {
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
}

export const DocumentCodeBlock = CodeBlockLowlight.extend({
  // Three backticks or tildes at the start of a line open a code block at once. (TipTap's rule
  // waits for a language and a space or Enter, so the fence sat there as text; the language is
  // picked from the block's label, or typed first in the new block.)
  addInputRules() {
    return [/^```$/, /^~~~$/].map((find) => textblockTypeInputRule({ find, type: this.type }));
  },

  addKeyboardShortcuts() {
    const editor = this.editor;
    const name = this.name;
    const parent = this.parent?.() ?? {};
    return {
      ...parent,
      Tab: () => indent(editor, false),
      'Shift-Tab': () => indent(editor, true),
      // else TipTap's: a third ↵ at the end leaves the block
      Enter: (props) => nameLanguage(editor) || (parent.Enter?.(props) ?? false),
      ArrowRight: () => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.type.name !== name) return false;
        if ($from.parentOffset !== $from.parent.content.size) return false;
        // with a block after it, → goes there by itself
        if (editor.state.doc.nodeAt($from.after())) return false;
        return editor.commands.exitCode();
      },
      'Mod-a': () => {
        const { $from, $to, from, to } = editor.state.selection;
        if ($from.parent.type.name !== name || !$from.sameParent($to)) return false;
        if (!$from.parent.content.size) return false;
        if (from === $from.start() && to === $from.end()) return false;
        return editor.commands.setTextSelection({ from: $from.start(), to: $from.end() });
      },
    };
  },

  addProseMirrorPlugins() {
    const plugins = this.parent?.() ?? [];
    // an extension of this one (CodeBlockView) asks each level for its plugins, this one twice:
    // the keyed plugin is added once
    if (plugins.some((plugin) => plugin.spec.key === openedCodeBlockKey)) return plugins;
    return [
      ...plugins,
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
      }),
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const language: string | null = node.attrs.language || null;
    return [
      'pre',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { 'data-language': language }),
      ['code', { class: language ? this.options.languageClassPrefix + language : null }, 0],
    ];
  },
}).configure({ lowlight: highlighter });
