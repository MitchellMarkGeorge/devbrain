import { getMarkRange, posToDOMRect, type Editor } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { useEditorState } from '@tiptap/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { safeExternalUrl } from '@common/safe-url';
import { LinkCard, LinkCardPopup } from '@renderer/components/editor/LinkCard';
import { toast } from '@renderer/components/ui/Toast';
import { setLinkEditing } from './extensions/editor-host';

/**
 * The design system's LinkCard under a link in the text: its address, with Open link, Copy link,
 * Edit link (the LinkToolbar, as ⌘K) and Remove link. It shows once the pointer has rested on a
 * link, or the caret in one, for LINK_CARD_DELAY_MS, and stays while the pointer is on the link
 * or the card.
 *
 * It keeps out of the way of writing: never while text is selected (the format toolbar's place),
 * a mouse button is down or the link editor is open, and any change to the text closes it until
 * the pointer next reaches a link or the caret next moves. Escape closes it and nothing else. It
 * never takes focus, and is drawn in the body, above a dialog or sheet the editor is in
 * (LinkCardPopup).
 *
 * Open goes through the host's `onOpenUrl`, and only with an address `safeExternalUrl` accepts
 * (docs/security/untrusted-content.md). A read-only editor shows the card too, on pointing,
 * without Edit and Remove: the address is there to be read before a click opens it.
 */

// how long the pointer or the caret rests on a link before its card shows: the pills' delay, so
// moving across a line of text doesn't flash cards
export const LINK_CARD_DELAY_MS = 400;
// how long it stays once the pointer has left the link and the card: time to cross the gap
export const LINK_CARD_CLOSE_DELAY_MS = 200;

export interface LinkTarget {
  from: number;
  to: number;
  href: string;
}

/** The link at `pos`, as its whole range and address; null when the text there is no link. */
export function linkAt(state: EditorState, pos: number): LinkTarget | null {
  const type = state.schema.marks.link;
  if (!type || pos < 0 || pos > state.doc.content.size) return null;
  const range = getMarkRange(state.doc.resolve(pos), type);
  if (!range) return null;
  const mark = state.doc.nodeAt(range.from)?.marks.find((mark) => mark.type === type);
  const href = mark?.attrs.href as string | undefined;
  return href ? { from: range.from, to: range.to, href } : null;
}

/** The link the caret is in; null for a selection, or a caret outside a link or at its edge. */
export function caretLink(state: EditorState): LinkTarget | null {
  const { selection, schema } = state;
  if (!selection.empty || !schema.marks.link?.isInSet(selection.$from.marks())) return null;
  return linkAt(state, selection.from);
}

// the link's element in the editor, for a position inside it
function linkElement(view: EditorView, from: number, to: number): Element | null {
  const { node } = view.domAtPos(Math.min(from + 1, to));
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest('a[href]') ?? null;
}

/**
 * Which link the card shows for, if any: the one the pointer has rested on, else the one the
 * caret has rested in, and none while the card is kept out of the way (the rules above).
 * `close` closes it until the pointer or the caret next moves; `hold` and `release` are for the
 * card itself, which stays open while the pointer is on it.
 */
function useLinkCardTarget(editor: Editor) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      // the caret's link counts only while the text has focus and can be edited
      caret: editor.isEditable && editor.isFocused ? (caretLink(editor.state)?.from ?? null) : null,
      // the format toolbar's place, or the link editor's
      blocked: !editor.state.selection.empty || editor.storage.editorHost.linkEditing,
      editable: editor.isEditable,
    }),
  });
  // the start of the link the pointer has rested on, and of the one the caret has rested in
  const [pointed, setPointed] = useState<number | null>(null);
  const [rested, setRested] = useState<number | null>(null);
  // the text changed, or the card was closed: the caret's card waits for the caret to move
  const [dismissed, setDismissed] = useState(false);
  const openTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const close = useCallback(() => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
    setPointed(null);
    setRested(null);
    setDismissed(true);
  }, []);

  // the pointer on the link or the card holds it open; off both, it closes after a moment
  const hold = useCallback(() => clearTimeout(closeTimer.current), []);
  const release = useCallback(() => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setPointed(null), LINK_CARD_CLOSE_DELAY_MS);
  }, []);

  // typing closes it; the caret moving on its own lets the caret's card show again
  useEffect(() => {
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged) close();
      else if (transaction.selectionSet) setDismissed(false);
    };
    editor.on('transaction', onTransaction);
    return () => {
      editor.off('transaction', onTransaction);
    };
  }, [editor, close]);

  // the caret resting in a link
  const { caret } = state;
  useEffect(() => {
    if (caret === null || dismissed) return;
    const timer = setTimeout(() => setRested(caret), LINK_CARD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [caret, dismissed]);

  // the pointer resting on a link: on the text's own element, so links in it alone count
  useEffect(() => {
    const dom = editor.view.dom;
    const linkUnder = (target: EventTarget | null) =>
      target instanceof Element && dom.contains(target) ? target.closest('a[href]') : null;
    const onOver = (event: MouseEvent) => {
      const element = linkUnder(event.target);
      // not while a selection is being dragged through it
      if (!element || event.buttons !== 0) return;
      const link = linkAt(editor.state, editor.view.posAtDOM(element, 0));
      if (!link) return;
      clearTimeout(closeTimer.current);
      clearTimeout(openTimer.current);
      openTimer.current = setTimeout(() => setPointed(link.from), LINK_CARD_DELAY_MS);
    };
    const onOut = (event: MouseEvent) => {
      const element = linkUnder(event.target);
      if (!element || element === linkUnder(event.relatedTarget)) return;
      clearTimeout(openTimer.current);
      release();
    };
    // a press starts a click or a drag: no card arrives under it
    const onDown = () => clearTimeout(openTimer.current);
    dom.addEventListener('mouseover', onOver);
    dom.addEventListener('mouseout', onOut);
    dom.addEventListener('mousedown', onDown);
    return () => {
      dom.removeEventListener('mouseover', onOver);
      dom.removeEventListener('mouseout', onOut);
      dom.removeEventListener('mousedown', onDown);
      clearTimeout(openTimer.current);
      clearTimeout(closeTimer.current);
    };
  }, [editor, release]);

  // the caret's card is for the link the caret rested in, while it is still in it
  const shown = state.blocked ? null : (pointed ?? (rested === state.caret ? rested : null));
  const link = shown === null ? null : linkAt(editor.state, shown);
  // Escape in the text closes the card and goes no further: a dialog or sheet around the editor
  // hears the key on its own popup, before Base UI could tell it the card was the innermost
  const showing = useRef(false);
  useEffect(() => {
    showing.current = link !== null;
  });
  useEffect(() => {
    const dom = editor.view.dom;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !showing.current) return;
      event.stopPropagation();
      event.preventDefault();
      close();
    };
    dom.addEventListener('keydown', onKeyDown, true);
    return () => dom.removeEventListener('keydown', onKeyDown, true);
  }, [editor, close]);

  return { link, caret: state.caret, editable: state.editable, close, hold, release };
}

export function LinkBubble({
  editor,
  onOpenUrl,
}: {
  editor: Editor;
  onOpenUrl?: (url: string) => void;
}) {
  const { link, caret, editable, close, hold, release } = useLinkCardTarget(editor);
  if (!link) return null;

  const { from, to } = link;
  // where the link is now, read each time the card is placed
  const anchor = {
    getBoundingClientRect: () =>
      linkElement(editor.view, from, to)?.getBoundingClientRect() ??
      posToDOMRect(editor.view, from, to),
    contextElement: editor.view.dom,
  };

  const url = safeExternalUrl(link.href);
  return (
    <LinkCardPopup
      anchor={anchor}
      onDismiss={(reason, event) => {
        // a press in the text goes on to place the caret, which decides what shows
        if (reason === 'outside-press' && event.target instanceof Node) {
          if (editor.view.dom.contains(event.target)) return;
        }
        close();
      }}
      // mouse events, as the text's own are: a pointer event here would come before the text's
      // mouseout, which would then close the card under the pointer
      onMouseEnter={hold}
      onMouseLeave={release}
    >
      <LinkCard
        href={link.href}
        onOpen={
          url && onOpenUrl
            ? () => {
                onOpenUrl(url);
                close();
              }
            : undefined
        }
        onCopy={() => {
          navigator.clipboard.writeText(link.href).then(
            () => toast({ tone: 'success', title: 'Link copied' }),
            () => toast({ tone: 'error', title: "Couldn't copy the link" }),
          );
          close();
        }}
        onEdit={
          editable
            ? () => {
                // the link editor reads the link under the caret: the caret goes into this one,
                // unless it is there already (a link of one character is selected instead)
                // The text takes focus first: TipTap gives it on the next frame, and focus
                // arriving once the link editor is open would close it (FormatBubble).
                const edit = () => setLinkEditing(editor, true);
                if (editor.isFocused) edit();
                else editor.once('focus', () => setTimeout(edit));
                if (caret === link.from) return;
                const inside = link.to - link.from > 1 ? link.from + 1 : link;
                editor.chain().focus().setTextSelection(inside).run();
              }
            : undefined
        }
        onRemove={
          editable
            ? () => {
                // the caret stays where it was in the link, or goes to its end
                const { selection } = editor.state;
                const caret =
                  selection.empty && selection.from >= link.from && selection.from <= link.to
                    ? selection.from
                    : link.to;
                editor
                  .chain()
                  .focus()
                  .setTextSelection({ from: link.from, to: link.to })
                  .unsetLink()
                  .setTextSelection(caret)
                  .run();
              }
            : undefined
        }
      />
    </LinkCardPopup>
  );
}
