import { posToDOMRect, type Editor } from '@tiptap/core';
import { NodeSelection, Selection, type EditorState } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { useEffect, useRef, useState } from 'react';
import { safeExternalUrl } from '@common/safe-url';
import { BLOCK_TYPES, TurnIntoMenu } from '@renderer/components/editor/TurnIntoMenu';
import { FormatToolbar, type FormatMark } from '@renderer/components/editor/FormatToolbar';
import { LinkToolbar } from '@renderer/components/editor/LinkToolbar';
import { applyBlockType, currentBlockType } from './block-types';
import {
  FORMAT_TOOLBAR_KEY,
  repositionFormatToolbar,
  setLinkEditing,
} from './extensions/editor-host';
import { selectionTaskTitle, turnSelectionIntoTask } from './turn-into-task';

/**
 * The design system's FormatToolbar over a text selection, 8px above the selected text's first
 * line and centred on it, or under its last line when there is no room above, so never over the
 * selected text (`bubbleAnchorRange`, `bubbleAnchorBox`): the block type (opening
 * the TurnIntoMenu), then Bold, Italic, Underline, Strikethrough, Code and Link, then Turn into
 * task. Link, or ⌘K, swaps it for the LinkToolbar, 4px under the selection. The colour button is
 * left out: notes have no text colours (they are not in the note format, docs/editor.md).
 *
 * Turn into task shows when the host can make tasks (`canCreateTask`) and the selection is within
 * one block: it makes a task titled with the text and puts a link to it in the text's place
 * (turn-into-task.ts).
 *
 * It shows only while the editor (or the toolbar) has focus, for a text selection outside code
 * (selected table cells have the table's own bar);
 * a read-only editor has none. The link editor closes on Enter, on Escape (in it or in the text)
 * and when the text takes focus back.
 */

// the toolbar's marks, by their names in the editor
// how long the selection rests before the toolbar shows or follows it
const FORMAT_TOOLBAR_DELAY_MS = 100;

const MARK_NAMES: Record<FormatMark, string> = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  strikethrough: 'strike',
  code: 'code',
};

const MARKS = Object.keys(MARK_NAMES) as FormatMark[];

// a link as typed: a bare address ("example.com") is taken as https; null when it can't be opened
export function linkHref(typed: string): string | null {
  const value = typed.trim();
  if (!value) return null;
  return safeExternalUrl(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
}

/**
 * The text the bubble points at: the selected text in the selection's first block, from its first
 * selected character to the block's last (`from`, `to`), and where the selected text ends (`end`,
 * in a later block when the selection spans several). TipTap's own anchor measures the selection's
 * two ends, and Select all's are outside every block (the document's start and end): it would
 * point at the whole editor's box, its top edge, centred on its width. Null (TipTap's anchor) for a
 * selection with no text in it, or for selected cells or a node.
 */
export function bubbleAnchorRange(
  state: EditorState,
): { from: number; to: number; end: number } | null {
  const { selection, doc } = state;
  if (selection instanceof NodeSelection || selection instanceof CellSelection) return null;
  const first = Selection.findFrom(doc.resolve(selection.from), 1, true);
  const last = Selection.findFrom(doc.resolve(selection.to), -1, true);
  if (!first || !last || first.from > last.to) return null;
  return { from: first.from, to: Math.min(last.to, first.$from.end()), end: last.to };
}

// a caret's box, as ProseMirror's coordsAtPos gives it
interface Coords {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * The box the format toolbar is placed against: as wide as the selected text on its first line,
 * and as tall as the whole selection. So the toolbar is centred over what is selected on that
 * line (a word, not the rest of its block), and when there is no room above, it goes under the
 * selection's last line: either way clear of the selected text, never over its second line.
 *
 * `coordsAt` is the view's `coordsAtPos`. The first line ends at the last position of the range
 * whose caret is still beside the first one's, found by halving the range.
 */
export function bubbleAnchorBox(
  range: { from: number; to: number; end: number },
  coordsAt: (pos: number, side: number) => Coords,
): Coords {
  const start = coordsAt(range.from, 1);
  const onFirstLine = (pos: number) => {
    const at = coordsAt(pos, -1);
    return at.top < start.bottom && at.bottom > start.top;
  };
  let lineEnd = range.to;
  if (!onFirstLine(lineEnd)) {
    let low = range.from;
    let high = range.to;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (onFirstLine(middle)) low = middle;
      else high = middle;
    }
    lineEnd = low;
  }
  const right = lineEnd > range.from ? coordsAt(lineEnd, -1).right : start.right;
  return {
    left: Math.min(start.left, right),
    right: Math.max(start.right, right),
    top: start.top,
    bottom: Math.max(start.bottom, coordsAt(range.end, -1).bottom),
  };
}

export function FormatBubble({
  editor,
  onOpenUrl,
  canCreateTask = false,
}: {
  editor: Editor;
  onOpenUrl?: (url: string) => void;
  canCreateTask?: boolean;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      marks: Object.fromEntries(MARKS.map((mark) => [mark, editor.isActive(MARK_NAMES[mark])])),
      blockType: currentBlockType(editor),
      href: (editor.getAttributes('link').href as string | undefined) ?? '',
      linkEditing: editor.storage.editorHost.linkEditing,
      taskable: selectionTaskTitle(editor) !== null,
    }),
  });
  // a task being made from the selection: a second click doesn't make another
  const creatingTask = useRef(false);
  // the address being typed; set from the link each time the link editor opens
  const [draft, setDraft] = useState<string | null>(null);
  const linkValue = draft ?? state.href;

  // the link toolbar is wider than the format toolbar and sits under the selection
  useEffect(() => {
    repositionFormatToolbar(editor);
  }, [editor, state.linkEditing]);

  // The text taking focus back (a click in it) closes a link editor left open: else it stays over
  // the caret, and the format toolbar never comes back. Switching windows and back returns focus
  // to the link field, not the text, so a link copied elsewhere can still be pasted.
  useEffect(() => {
    const onFocus = () => {
      if (!editor.storage.editorHost.linkEditing) return;
      setDraft(null);
      setLinkEditing(editor, false);
    };
    editor.on('focus', onFocus);
    return () => {
      editor.off('focus', onFocus);
    };
  }, [editor]);

  const closeLink = () => {
    setDraft(null);
    setLinkEditing(editor, false);
    editor.commands.focus();
  };

  const applyLink = (typed: string) => {
    if (!typed.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      closeLink();
      return;
    }
    const href = linkHref(typed);
    // an address that can't be opened stays in the field to be fixed
    if (!href) return;
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    closeLink();
  };

  return (
    <BubbleMenu
      editor={editor}
      pluginKey={FORMAT_TOOLBAR_KEY}
      // long enough not to chase a selection being dragged; TipTap's own 250ms reads as a lag
      updateDelay={FORMAT_TOOLBAR_DELAY_MS}
      getReferencedVirtualElement={() => {
        const range = bubbleAnchorRange(editor.state);
        if (!range) return null;
        // the link editor sits under the start of the selection's first block, as it did
        if (editor.storage.editorHost.linkEditing) {
          const rect = posToDOMRect(editor.view, range.from, range.to);
          return { getBoundingClientRect: () => rect, getClientRects: () => [rect] };
        }
        const box = bubbleAnchorBox(range, (pos, side) => editor.view.coordsAtPos(pos, side));
        const rect = new DOMRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
        return { getBoundingClientRect: () => rect, getClientRects: () => [rect] };
      }}
      // shift keeps it inside what clips it (a dialog's body, the page): centred on a short word
      // at the start of a line, it would stick out past the text's left edge. With no room above
      // the first line it flips under the selection's last (bubbleAnchorBox): the padding is the
      // offset, which TipTap applies after it has checked the room
      options={
        state.linkEditing
          ? { placement: 'bottom-start', offset: 4, flip: true, shift: { padding: 8 } }
          : { placement: 'top', offset: 8, flip: { padding: 8 }, shift: { padding: 8 } }
      }
      shouldShow={({ editor, view, state: editorState, element, from, to }) => {
        if (!editor.isEditable) return false;
        // the editor's own root, not the global document: the menu checks on a timer, which can
        // fire after the page (or a test's DOM) is gone, and inside a shadow root it is the one
        // that knows what has focus
        const focused = view.hasFocus() || element.contains(view.root.activeElement);
        if (!focused) return false;
        if (editor.storage.editorHost.linkEditing) return true;
        const { selection, doc } = editorState;
        if (selection.empty || selection instanceof NodeSelection) return false;
        // selected table cells have the table's own bar (TableControls.tsx)
        if (selection instanceof CellSelection) return false;
        if (selection.$from.parent.type.spec.code) return false;
        return doc.textBetween(from, to).trim().length > 0;
      }}
    >
      {state.linkEditing ? (
        <LinkToolbar
          value={linkValue}
          autoFocus
          onValueChange={setDraft}
          onSubmit={applyLink}
          onOpenLink={() => {
            const href = linkHref(linkValue);
            if (href) onOpenUrl?.(href);
          }}
          onRemove={() => applyLink('')}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              closeLink();
            }
          }}
        />
      ) : (
        <FormatToolbar
          blockType={BLOCK_TYPES.find((type) => type.value === state.blockType)?.label}
          turnIntoMenu={
            <TurnIntoMenu
              value={state.blockType}
              onValueChange={(type) => applyBlockType(editor.chain().focus(), type)}
            />
          }
          marks={state.marks}
          onMarkChange={(mark) => editor.chain().focus().toggleMark(MARK_NAMES[mark]).run()}
          linked={state.href !== ''}
          onLink={() => {
            setDraft(null);
            setLinkEditing(editor, true);
          }}
          showColour={false}
          showTurnIntoTask={canCreateTask && state.taskable}
          onTurnIntoTask={() => {
            if (creatingTask.current) return;
            creatingTask.current = true;
            turnSelectionIntoTask(editor).finally(() => {
              creatingTask.current = false;
            });
          }}
        />
      )}
    </BubbleMenu>
  );
}
