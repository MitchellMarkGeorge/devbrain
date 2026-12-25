import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Editor } from '@tiptap/core';
import { TooltipProvider } from '@renderer/components/ui/Tooltip';
import { EditorHostProvider } from '@renderer/editor/EditorHostProvider';
import { LINK_CARD_CLOSE_DELAY_MS, LINK_CARD_DELAY_MS } from '@renderer/editor/LinkBubble';
import { RichTextEditor, type RichTextEditorProps } from '@renderer/editor/RichTextEditor';
import type { EditorHost } from '@renderer/editor/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The card under a link in the text (LinkBubble.tsx): when it shows, what it does, and that it
// keeps out of the way of writing.

const NOTE =
  'Read [the RFC](https://example.com/rfc) first.\n\nThen [the docs](https://example.com/docs).';

let container: HTMLDivElement;
let root: Root;
let editor: Editor;

function render(props: Partial<RichTextEditorProps> = {}, host: EditorHost = {}) {
  const element = createElement(RichTextEditor, {
    initialValue: NOTE,
    label: 'Note',
    onReady: (instance: Editor) => (editor = instance),
    ...props,
  });
  act(() => {
    root.render(
      createElement(TooltipProvider, null, createElement(EditorHostProvider, { host }, element)),
    );
  });
}

const card = () =>
  document.querySelector<HTMLElement>('[role="toolbar"][aria-label="Link options"]');
const button = (label: string) =>
  card()?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? null;
const links = () => [...container.querySelectorAll<HTMLAnchorElement>('a[href]')];

function mouse(target: Element, type: string, init: MouseEventInit = {}) {
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
  });
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

// the pointer coming to rest on a link
function point(link: Element) {
  mouse(link, 'mouseover');
  wait(LINK_CARD_DELAY_MS);
}

// the caret put inside the text that matches, with the editor focused
function caretIn(text: string) {
  let pos = -1;
  editor.state.doc.descendants((node, at) => {
    if (pos < 0 && node.isText && node.text?.includes(text)) pos = at + node.text.indexOf(text) + 1;
  });
  act(() => {
    editor.view.dom.focus();
    editor.commands.setTextSelection(pos);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('the card under a link', () => {
  it('shows the address once the pointer has rested on the link, in the body', () => {
    render();
    mouse(links()[0], 'mouseover');
    wait(LINK_CARD_DELAY_MS - 50);
    expect(card()).toBeNull();
    wait(50);
    expect(card()?.textContent).toContain('https://example.com/rfc');
    // on the page, not in the editor: above a dialog or sheet around it
    expect(container.contains(card())).toBe(false);
  });

  it('stays while the pointer is on the link or the card, and closes once it has left both', () => {
    render();
    point(links()[0]);
    // across the gap to the card
    mouse(links()[0], 'mouseout');
    mouse(card()!, 'mouseover');
    wait(LINK_CARD_CLOSE_DELAY_MS * 2);
    expect(card()).not.toBeNull();
    mouse(card()!, 'mouseout');
    wait(LINK_CARD_CLOSE_DELAY_MS);
    expect(card()).toBeNull();
  });

  it('moves to another link the pointer rests on', () => {
    render();
    point(links()[0]);
    mouse(links()[0], 'mouseout');
    point(links()[1]);
    expect(card()?.textContent).toContain('https://example.com/docs');
  });

  it('does not show for a pointer passing over, a press, or a selection being dragged', () => {
    render();
    // passing over
    mouse(links()[0], 'mouseover');
    wait(100);
    mouse(links()[0], 'mouseout');
    wait(LINK_CARD_DELAY_MS);
    expect(card()).toBeNull();
    // a press on it: a click or the start of a drag
    mouse(links()[0], 'mouseover');
    mouse(links()[0], 'mousedown');
    wait(LINK_CARD_DELAY_MS);
    expect(card()).toBeNull();
    // dragged through with the button down
    mouse(links()[0], 'mouseover', { buttons: 1 });
    wait(LINK_CARD_DELAY_MS);
    expect(card()).toBeNull();
  });

  it('gives way to a selection, which has the format toolbar', () => {
    render();
    point(links()[0]);
    expect(card()).not.toBeNull();
    act(() => {
      editor.commands.setTextSelection({ from: 2, to: 5 });
    });
    expect(card()).toBeNull();
  });

  it('shows for the caret resting in a link, and closes when it leaves', () => {
    render();
    caretIn('RFC');
    expect(card()).toBeNull();
    wait(LINK_CARD_DELAY_MS);
    expect(card()?.textContent).toContain('https://example.com/rfc');
    caretIn('first');
    expect(card()).toBeNull();
  });

  it('closes on typing, and stays closed until the caret moves', () => {
    render();
    caretIn('RFC');
    wait(LINK_CARD_DELAY_MS);
    expect(card()).not.toBeNull();
    act(() => {
      editor.commands.insertContent('x');
    });
    expect(card()).toBeNull();
    wait(LINK_CARD_DELAY_MS * 2);
    expect(card()).toBeNull();
    // an arrow key: the caret moves, still in the link
    act(() => {
      editor.commands.setTextSelection(editor.state.selection.from - 1);
    });
    wait(LINK_CARD_DELAY_MS);
    expect(card()).not.toBeNull();
  });

  it('closes alone on Escape, leaving the dialog or sheet around the editor open', () => {
    render();
    const heard = vi.fn();
    container.addEventListener('keydown', heard);
    const escape = () =>
      act(() => {
        editor.view.dom.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
      });
    caretIn('RFC');
    wait(LINK_CARD_DELAY_MS);
    escape();
    expect(card()).toBeNull();
    expect(heard).not.toHaveBeenCalled();
    // with no card, Escape is the app's
    escape();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('opens the link through the host, and only an address that is safe to open', () => {
    const onOpenUrl = vi.fn();
    render({}, { onOpenUrl });
    point(links()[0]);
    act(() => button('Open link')!.click());
    expect(onOpenUrl).toHaveBeenCalledWith('https://example.com/rfc');
    expect(card()).toBeNull();
  });

  it('has no Open where nothing can open a link', () => {
    render();
    point(links()[0]);
    expect(button('Open link')).toBeNull();
    expect(button('Copy link')).not.toBeNull();
  });

  it('copies the address', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render();
    point(links()[1]);
    await act(async () => button('Copy link')!.click());
    expect(writeText).toHaveBeenCalledWith('https://example.com/docs');
    expect(card()).toBeNull();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('removes the link and keeps its text', () => {
    const onChange = vi.fn();
    render({ onChange });
    point(links()[0]);
    act(() => button('Remove link')!.click());
    expect(onChange).toHaveBeenLastCalledWith(
      'Read the RFC first.\n\nThen [the docs](https://example.com/docs).',
    );
    // no selection is left for the format toolbar
    expect(editor.state.selection.empty).toBe(true);
    expect(card()).toBeNull();
  });

  it('opens the link editor on the link, with its address', () => {
    render();
    caretIn('docs');
    wait(LINK_CARD_DELAY_MS);
    act(() => button('Edit link')!.click());
    expect(editor.storage.editorHost.linkEditing).toBe(true);
    expect(card()).toBeNull();
    wait(200);
    const field = document.querySelector<HTMLInputElement>('[aria-label="Link address"]');
    expect(field?.value).toBe('https://example.com/docs');
  });

  it("shows a read-only text's links with Open and Copy only", () => {
    const onOpenUrl = vi.fn();
    render({ editable: false }, { onOpenUrl });
    point(links()[0]);
    expect(card()?.textContent).toContain('https://example.com/rfc');
    expect(button('Open link')).not.toBeNull();
    expect(button('Copy link')).not.toBeNull();
    expect(button('Edit link')).toBeNull();
    expect(button('Remove link')).toBeNull();
  });

  it("leaves an entity link's pill to its own card", () => {
    render({ initialValue: 'See [Fix login](devbrain://task/tsk_1).' });
    const pill = container.querySelector('[data-type], .node-entityLink, [data-node-view-wrapper]');
    expect(pill).not.toBeNull();
    point(pill!);
    expect(card()).toBeNull();
  });
});
