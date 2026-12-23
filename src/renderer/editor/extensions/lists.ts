import { InputRule, wrappingInputRule } from '@tiptap/core';
import { OrderedList, TaskItem } from '@tiptap/extension-list';
import { Fragment, type Node } from '@tiptap/pm/model';
import { TextSelection, type EditorState } from '@tiptap/pm/state';

/**
 * TipTap's lists, with what typing markdown expects of them (docs/editor.md, "Writing keys"):
 *
 * - `1) ` starts a numbered list, as `1. ` does.
 * - `[ ] `, `[x] ` or `[] ` typed at the start of a bullet item turns the item into a to-do, so
 *   `- [ ] ` typed in full works: the `- ` has made a bullet by then, where TipTap's own rule,
 *   which wraps a paragraph, has nothing to wrap.
 * - ⌘↵ in a to-do ticks or unticks it.
 *
 * The rest is TipTap's: ↵ for the next item, Tab and ⇧Tab to sink and lift, ⌫ at an item's start
 * to outdent and then unwrap it.
 */

export const DocumentOrderedList = OrderedList.extend({
  addInputRules() {
    return [
      ...(this.parent?.() ?? []),
      wrappingInputRule({
        find: /^(\d+)\)\s$/,
        type: this.type,
        getAttributes: (match) => ({ start: Number(match[1]) }),
        joinPredicate: (match, node) => node.childCount + node.attrs.start === Number(match[1]),
      }),
    ];
  },
});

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

export const DocumentTaskItem = TaskItem.extend({
  addInputRules() {
    return [
      ...(this.parent?.() ?? []),
      new InputRule({
        find: /^\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const checked = match[1].toLowerCase() === 'x';
          return bulletToTodo(state, range.from, range.to, checked) ? undefined : null;
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    const editor = this.editor;
    return {
      ...this.parent?.(),
      'Mod-Enter': () => {
        const { state } = editor;
        const { $from } = state.selection;
        // ⌘↵ in code leaves the block
        if ($from.parent.type.spec.code) return false;
        // the nearest item around the caret: a bullet under a to-do is not the to-do
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          const node = $from.node(depth);
          if (node.type.name === 'listItem') return false;
          if (node.type !== this.type) continue;
          editor.view.dispatch(
            state.tr.setNodeMarkup($from.before(depth), undefined, {
              ...node.attrs,
              checked: !node.attrs.checked,
            }),
          );
          return true;
        }
        return false;
      },
    };
  },
}).configure({ nested: true });
