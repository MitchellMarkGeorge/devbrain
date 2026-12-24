import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Editor } from '@tiptap/core';
import { TaskStatus } from '@common/types';
import {
  RichTextEditor,
  type RichTextEditorHandle,
  type RichTextEditorProps,
} from '@renderer/editor/RichTextEditor';
import { setLinkEditing } from '@renderer/editor/extensions/editor-host';
import { MarkdownParser } from '@renderer/editor/markdown/parser';
import { MarkdownSerializer } from '@renderer/editor/markdown/serializer';
import { EditorEntityPill } from '@renderer/editor/EntityPillView';
import { EditorHostProvider } from '@renderer/editor/EditorHostProvider';
import type { EditorHost, EditorHostOptions } from '@renderer/editor/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// written the way the user wrote it, not the editor's spelling (`*` bullets, `__bold__`)
const STORED = '* one\n* two\n\n__bold__ & <b>raw</b>';

let container: HTMLDivElement;
let root: Root;
let editor: Editor;
// the editor's handle, as a page holds it
const handle = createRef<RichTextEditorHandle>();

// the editor's props, and its host's, which a fake EditorHostProvider around it gives it
type RenderProps = Partial<RichTextEditorProps> &
  EditorHost & {
    // left out of a provider: the bare host an editor has outside one
    bare?: boolean;
  };

function render({
  searchEntities,
  onOpenEntity,
  onOpenUrl,
  createTask,
  openNewTask,
  bare,
  ...props
}: RenderProps) {
  const host: EditorHost = { searchEntities, onOpenEntity, onOpenUrl, createTask, openNewTask };
  const element = createElement(RichTextEditor, {
    initialValue: STORED,
    label: 'Note',
    ref: handle,
    onReady: (instance: Editor) => (editor = instance),
    ...props,
  });
  act(() => {
    root.render(bare ? element : createElement(EditorHostProvider, { host }, element));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('RichTextEditor', () => {
  it('does not report a change when a note is only opened', () => {
    const onChange = vi.fn();
    render({ onChange });
    expect(onChange).not.toHaveBeenCalled();
    expect(container.querySelector('[role="textbox"]')?.getAttribute('aria-label')).toBe('Note');
  });

  it('reports the markdown after an edit, and the stored text again once undone', () => {
    const onChange = vi.fn();
    render({ onChange });

    act(() => {
      editor.chain().focus('end').insertContent('!').run();
    });
    // only the paragraph that changed is written anew, with the `__` it was read with; the
    // list keeps its `*` bullets
    expect(onChange).toHaveBeenLastCalledWith('* one\n* two\n\n__bold__ & <b>raw</b>!');
    // the editor's own spelling of the whole document is still there to ask for
    expect(editor.getMarkdown()).toBe('- one\n- two\n\n**bold** & <b>raw</b>!');

    act(() => {
      editor.commands.undo();
    });
    expect(onChange).toHaveBeenLastCalledWith(STORED);
  });

  it('rewrites only the blocks an edit changed, through new blocks, removals and line ends', () => {
    const stored = '# Title\r\n* one\r\n* two\r\n\r\n\r\n__bold__\r\n\r\nLast\r\n';
    const onChange = vi.fn();
    render({ onChange, initialValue: stored });
    expect(handle.current!.markdown()).toBe(stored);

    // a new paragraph at the end, still empty, then typed in
    act(() => {
      editor.chain().focus('end').splitBlock().run();
    });
    expect(onChange).toHaveBeenLastCalledWith(stored + '\r\n');
    act(() => {
      editor.commands.insertContent('More ');
    });
    expect(onChange).toHaveBeenLastCalledWith(stored + '\r\nMore\r\n');

    // the heading, changed where it stands straight above the list
    act(() => {
      editor.chain().setTextSelection(6).insertContent('!').run();
    });
    expect(onChange).toHaveBeenLastCalledWith(
      (stored + '\r\nMore\r\n').replace('# Title', '# Title!'),
    );

    // undone step by step, back to the stored text
    act(() => {
      while (editor.can().undo()) editor.commands.undo();
    });
    expect(onChange).toHaveBeenLastCalledWith(stored);
  });

  it("writes an item added to a list with the list's own bullet, and new blocks with the editor's", () => {
    const onChange = vi.fn();
    render({ onChange });
    // Enter at the end of "two", then type
    act(() => {
      editor.chain().setTextSelection(13).splitListItem('listItem').insertContent('three').run();
    });
    expect(onChange).toHaveBeenLastCalledWith('* one\n* two\n* three\n\n__bold__ & <b>raw</b>');

    // a list made in the editor has no marker of its own
    act(() => {
      editor
        .chain()
        .focus('end')
        .insertContent([{ type: 'paragraph', content: [{ type: 'text', text: 'new' }] }])
        .toggleBulletList()
        .run();
    });
    expect(onChange).toHaveBeenLastCalledWith(
      '* one\n* two\n* three\n\n__bold__ & <b>raw</b>\n\n- new',
    );
    // and the whole document is still there in the editor's spelling
    expect(editor.getMarkdown()).toBe('- one\n- two\n- three\n\n**bold** & <b>raw</b>\n\n- new');
  });

  it('keeps the text of a note loaded through the handle, an image alone on its line too', () => {
    const onChange = vi.fn();
    render({ onChange, initialValue: '' });
    const text = '![diagram](diagram.png)\n\n* a\n* b\n\nEnd';
    act(() => handle.current!.load(text));
    expect(handle.current!.markdown()).toBe(text);
    act(() => {
      editor.chain().focus('end').insertContent('!').run();
    });
    expect(onChange).toHaveBeenLastCalledWith(text + '!');
  });

  it('writes the whole document, as the editor spells it, once a text with no map is edited', () => {
    // line ends of both kinds can't be lined up with the blocks
    const mixed = '* one\r\n* two\n\n__bold__\n';
    const onChange = vi.fn();
    render({ onChange, initialValue: mixed });
    expect(handle.current!.markdown()).toBe(mixed);
    act(() => {
      editor.chain().focus('end').insertContent('!').run();
    });
    expect(onChange).toHaveBeenLastCalledWith('- one\n- two\n\n**bold!**');
    act(() => {
      editor.commands.undo();
    });
    expect(onChange).toHaveBeenLastCalledWith(mixed);
  });

  it('takes its first text only: the text it holds is its own from then on', () => {
    render({});
    act(() => {
      editor.chain().focus('end').insertContent('!').run();
    });
    const selection = editor.state.selection.from;
    render({ initialValue: '# Something else' });
    expect(editor.getMarkdown()).toBe('- one\n- two\n\n**bold** & <b>raw</b>!');
    expect(editor.state.selection.from).toBe(selection);
  });

  it('loads a text from outside through its handle, without reporting it as an edit, and undoes back to it exactly', () => {
    const onChange = vi.fn();
    render({ onChange, initialValue: 'From Linear' });
    act(() => {
      editor.chain().focus('end').insertContent(' edited').run();
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    // a reattach restores the provider's text: the very text the editor opened with
    act(() => handle.current!.load(STORED));
    expect(editor.getMarkdown()).toBe('- one\n- two\n\n**bold** & <b>raw</b>');
    expect(onChange).toHaveBeenCalledTimes(1);
    // it stands for the text as given, not the editor's spelling of it
    expect(handle.current!.markdown()).toBe(STORED);

    act(() => {
      editor.chain().focus('end').insertContent('!').run();
    });
    act(() => {
      editor.commands.undo();
    });
    expect(onChange).toHaveBeenLastCalledWith(STORED);
  });

  it('shows a text that reads as no blocks, opened or loaded, and leaves it as stored', () => {
    const definitions = '[docs]: <https://example.com/docs>\n[api]: https://example.com/api\n';
    const onChange = vi.fn();
    render({ initialValue: definitions, onChange });
    const shown = '[docs]: <https://example.com/docs>\n[api]: https://example.com/api';
    expect(editor.getText()).toBe(shown);
    expect(handle.current!.markdown()).toBe(definitions);
    act(() => handle.current!.load('[later]: https://example.com'));
    expect(editor.getText()).toBe('[later]: https://example.com');
    expect(handle.current!.markdown()).toBe('[later]: https://example.com');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows an entity link with its current title, and opens it on click', async () => {
    const onOpenEntity = vi.fn();
    render({
      initialValue: 'See [Old title](devbrain://task/tsk_1)',
      entityPill: (props) =>
        createElement(EditorEntityPill, {
          ...props,
          entity: { ...props, title: 'Current title', status: TaskStatus.COMPLETED },
        }),
      onOpenEntity,
    });
    // React node views mount after the editor
    await act(async () => {});
    const pill = container.querySelector<HTMLElement>('[data-entity-type="task"]')!;
    expect(pill.textContent).toBe('Current title');
    // the design system's EntityPill is the button inside the node view
    act(() => pill.querySelector('button')!.click());
    expect(onOpenEntity).toHaveBeenCalledWith(
      'task',
      'tsk_1',
      expect.objectContaining({ title: 'Current title' }),
      // no occurrence: not an event link with a start
      null,
    );
    // the stored label is untouched
    expect(editor.getMarkdown()).toBe('See [Old title](devbrain://task/tsk_1)');
  });

  // a real click on the element, as the browser sends it: the browser follows a link on `click`,
  // so the editor must cancel that event itself
  function clickLink(init: MouseEventInit = {}) {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
    act(() => {
      container.querySelector('a')!.dispatchEvent(click);
    });
    return click;
  }

  it('never lets a link navigate, and opens it through onOpenUrl on a click when read-only', () => {
    const onOpenUrl = vi.fn();
    render({ initialValue: '[docs](https://example.com/docs)', editable: false, onOpenUrl });
    expect(clickLink().defaultPrevented).toBe(true);
    expect(onOpenUrl).toHaveBeenCalledWith('https://example.com/docs');
    expect(container.querySelector('a')!.getAttribute('target')).toBeNull();
  });

  it('opens the link an image is in, not the image', () => {
    const onOpenUrl = vi.fn();
    const badge = '[![build](https://example.com/b.svg)](https://example.com/ci)';
    render({ initialValue: badge, editable: false, onOpenUrl });
    // the image's chip is drawn inside the link
    const chip = container.querySelector('a .node-imageLink')!;
    act(() => {
      chip.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(onOpenUrl).toHaveBeenCalledWith('https://example.com/ci');
  });

  it('opens a link on ⌘/Ctrl-click while editing; a plain click only places the caret', () => {
    const onOpenUrl = vi.fn();
    render({ initialValue: '[docs](https://example.com/docs)', onOpenUrl });
    expect(clickLink().defaultPrevented).toBe(true);
    expect(onOpenUrl).not.toHaveBeenCalled();
    expect(clickLink({ ctrlKey: true }).defaultPrevented).toBe(true);
    expect(onOpenUrl).toHaveBeenCalledWith('https://example.com/docs');
  });

  it('selects no node on a click on a pill or a ⌘/Ctrl-click, so nothing is left outlined', () => {
    render({
      initialValue: 'See [Fix login](devbrain://task/tsk_1) and [docs](https://example.com/docs)',
    });
    const view = editor.view;
    // ProseMirror asks these before it selects what was clicked as a node (the pill; the
    // paragraph on ⌘/Ctrl-click), and a handler that answers true stops it
    let pill = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'entityLink') pill = pos;
    });
    const click = (init: MouseEventInit, target: Element) => {
      const event = new MouseEvent('mouseup', init);
      Object.defineProperty(event, 'target', { value: target });
      return event;
    };
    const link = container.querySelector('a[href]')!;
    const onPill = view.someProp('handleClickOn', (handle) =>
      handle(view, pill, editor.state.doc.nodeAt(pill)!, pill, click({}, link), true),
    );
    expect(onPill).toBe(true);
    const handleClick = (init: MouseEventInit, target: Element) =>
      view.someProp('handleClick', (handle) => handle(view, 1, click(init, target))) ?? false;
    expect(handleClick({ metaKey: true }, link)).toBe(true);
    expect(handleClick({ ctrlKey: true }, link)).toBe(true);
    // ⌘/Ctrl-click on any other text doesn't select its paragraph either
    expect(handleClick({ metaKey: true }, container.querySelector('p')!)).toBe(true);
    // a plain click is ProseMirror's own: it places the caret
    expect(handleClick({}, link)).toBe(false);
  });

  it('opens the design system\'s slash menu on "/", without Task, and runs the picked command', async () => {
    render({ initialValue: '' });
    await act(async () => {
      editor.chain().focus().insertContent('/coll').run();
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    const menu = document.querySelector('[aria-label="Insert block"]')!;
    expect([...menu.querySelectorAll('[role="option"]')].map((item) => item.textContent)).toEqual([
      'Collapsible section',
    ]);
    await act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(editor.getMarkdown()).toBe('<details open>\n<summary></summary>\n\n</details>');

    await act(async () => {
      editor.commands.setContent('', { emitUpdate: false });
      editor.chain().focus().insertContent('/').run();
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    // a listbox of groups of options: its groups are named, and the lines between them are
    // drawn only, never a separator in the listbox
    const list = document.querySelector('[aria-label="Insert block"]')!;
    expect(list.getAttribute('role')).toBe('listbox');
    expect(list.querySelector('[role="separator"]')).toBeNull();
    const groups = [...list.querySelectorAll('[role="group"]')];
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.every((group) => group.getAttribute('aria-label'))).toBe(true);
    const labels = [
      ...document.querySelectorAll('[aria-label="Insert block"] [role="option"]'),
    ].map((item) => item.textContent);
    expect(labels).toContain('Link to note');
    expect(labels).not.toContain('Task');
  });

  it('offers Task in the slash menu where the host opens New task, with the line as its title', async () => {
    const options = () =>
      [...document.querySelectorAll('[aria-label="Insert block"] [role="option"]')].map(
        (item) => item.textContent,
      );
    const openNewTask = vi.fn();
    render({ initialValue: '', openNewTask });
    await act(async () => {
      editor.commands.setContent('- [ ] Call Ana about the launch', {
        contentType: 'markdown',
        emitUpdate: false,
      });
      editor.chain().focus('end').insertContent(' /task').run();
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(options()).toEqual(['Task', 'Link to task']);
    await act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(openNewTask).toHaveBeenCalledWith('Call Ana about the launch');
    // nothing is linked in the text: only the "/task" goes
    expect(editor.getMarkdown()).toBe('- [ ] Call Ana about the launch');
  });

  it('searches tasks, notes and events on "@" and inserts the pick as an entity link', async () => {
    const searchEntities = vi.fn(async () => [
      { type: 'task' as const, id: 'tsk_1', title: 'Fix login', status: TaskStatus.IN_PROGRESS },
      { type: 'note' as const, id: 'nte_1', title: 'Login notes' },
    ]);
    render({ initialValue: '', searchEntities });
    await act(async () => {
      editor.chain().focus().insertContent('@login').run();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(searchEntities).toHaveBeenLastCalledWith('login', ['task', 'note', 'event']);
    const menu = document.querySelector('[aria-label="Mention"]')!;
    expect(
      [...menu.querySelectorAll('[role="group"]')].map((g) => g.getAttribute('aria-label')),
    ).toEqual(['Tasks', 'Notes']);
    await act(async () => {
      editor.view.dom.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );
    });
    await act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    // a space after the pill, to keep typing (not written: a paragraph's last spaces read as
    // nothing)
    expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, '', '¤')).toBe('¤ ');
    expect(editor.getMarkdown()).toBe('[Login notes](devbrain://note/nte_1)');
  });

  it('offers a repeating event as its meetings on "@", and inserts a link to the one picked', async () => {
    const meeting = { type: 'event' as const, id: 'evt_1on1', title: 'Mitchell / Jesse 1:1' };
    const searchEntities = vi.fn(async () => [
      { ...meeting, originalStart: new Date('2026-06-23T14:30:00Z'), meta: 'Tue, Jun 23' },
      { ...meeting, originalStart: new Date('2026-06-16T14:30:00Z'), meta: 'Tue, Jun 16' },
    ]);
    render({ initialValue: '', searchEntities });
    await act(async () => {
      editor.chain().focus().insertContent('@1:1').run();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    const menu = document.querySelector('[aria-label="Mention"]')!;
    expect([...menu.querySelectorAll('[role="option"]')].map((row) => row.textContent)).toEqual([
      'Mitchell / Jesse 1:1Tue, Jun 23',
      'Mitchell / Jesse 1:1Tue, Jun 16',
    ]);
    // the second row: Jun 16
    await act(async () => {
      editor.view.dom.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );
    });
    await act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(editor.getMarkdown()).toBe(
      '[Mitchell / Jesse 1:1](devbrain://event/evt_1on1/20260616T143000Z)',
    );
  });

  it('keeps the last results in the "@" menu while the next search runs', async () => {
    const found = [{ type: 'task' as const, id: 'tsk_1', title: 'Fix login' }];
    let release: (initialValue: typeof found) => void = () => {};
    const searchEntities = vi
      .fn()
      .mockResolvedValueOnce(found)
      .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    render({ initialValue: '', searchEntities });
    const menuText = () => document.querySelector('[aria-label="Mention"]')?.textContent ?? '';
    await act(async () => {
      editor.chain().focus().insertContent('@log').run();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(menuText()).toContain('Fix login');

    // the next search waits: the menu keeps what it showed, rather than "No results"
    await act(async () => {
      editor.commands.insertContent('in');
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(searchEntities).toHaveBeenLastCalledWith('login', ['task', 'note', 'event']);
    expect(menuText()).toContain('Fix login');
    expect(menuText()).not.toContain('No results');

    await act(async () => {
      release([]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(menuText()).toContain('No results');
    // with nothing found there is no listbox (it would hold no options): the text is a status
    const empty = document.querySelector('[aria-label="Mention"]')!;
    expect(empty.getAttribute('role')).toBe('status');
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it("inserts a Note callout from the slash menu, drawn by the design system's Callout", async () => {
    render({ initialValue: '' });
    await act(async () => {
      editor.chain().focus().insertContent('/callout').run();
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    await act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await act(async () => {
      editor.commands.insertContent('Run it off-hours.');
    });
    expect(editor.getMarkdown()).toBe('> [!NOTE]\n> Run it off-hours.');

    await act(async () => {
      editor.commands.setCalloutKind('warning');
    });
    expect(editor.getMarkdown()).toBe('> [!WARNING]\n> Run it off-hours.');
    const callout = container.querySelector('[data-callout="warning"]')!;
    expect(callout.textContent).toContain('Warning');
    expect(callout.textContent).toContain('Run it off-hours.');
  });

  it('names the open menu and its highlighted item on the editor, for a screen reader', async () => {
    render({ initialValue: '' });
    const dom = editor.view.dom;
    await act(async () => {
      editor.chain().focus().insertContent('/head').run();
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    const list = document.querySelector('[aria-label="Insert block"]')!;
    const highlighted = () => list.querySelector('[data-highlighted]')!;
    expect(dom.getAttribute('aria-controls')).toBe(list.id);
    expect(dom.getAttribute('aria-autocomplete')).toBe('list');
    expect(dom.getAttribute('aria-activedescendant')).toBe(highlighted().id);
    expect(highlighted().textContent).toContain('Heading 1');

    await act(async () => {
      dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(highlighted().textContent).toContain('Heading 2');
    expect(dom.getAttribute('aria-activedescendant')).toBe(highlighted().id);

    await act(async () => {
      dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(dom.hasAttribute('aria-controls')).toBe(false);
    expect(dom.hasAttribute('aria-activedescendant')).toBe(false);
    // the editor's own attributes stay
    expect(dom.getAttribute('aria-label')).toBe('Note');
  });

  it('closes the open menu alone on Escape, leaving the dialog or sheet around the editor open', async () => {
    render({ initialValue: '' });
    const heard = vi.fn();
    container.addEventListener('keydown', heard);
    await act(async () => {
      editor.chain().focus().insertContent('/head').run();
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(document.querySelector('[aria-label="Insert block"]')).not.toBeNull();
    await act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.querySelector('[aria-label="Insert block"]')).toBeNull();
    expect(heard).not.toHaveBeenCalled();
    // with no menu open, Escape is the app's
    await act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('closes the link editor when focus goes back to the text, so the format toolbar returns', async () => {
    render({ initialValue: 'Some text to link' });
    await act(async () => {
      editor.chain().focus().setTextSelection({ from: 6, to: 10 }).run();
      // TipTap focuses on the next animation frame: wait for it, or that focus arriving after the
      // link editor opens is taken for a click back in the text, and closes it
      await vi.waitFor(() => expect(editor.isFocused).toBe(true));
      // ⌘K, or the toolbar's Link, with the text focused
      setLinkEditing(editor, true);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const field = document.querySelector<HTMLInputElement>('[aria-label="Link address"]')!;
    expect(field).not.toBeNull();
    await act(async () => {
      field.focus();
      // a click back in the text
      editor.view.dom.focus();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(editor.storage.editorHost.linkEditing).toBe(false);
    expect(document.querySelector('[aria-label="Link address"]')).toBeNull();
  });
});

// The markdown layer must never lose a note (docs/editor.md, "When reading or writing fails").
describe('RichTextEditor when the markdown layer fails', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a text it cannot read as plain text, read-only, and leaves it as stored', () => {
    const reading = vi.spyOn(MarkdownParser.prototype, 'read').mockImplementation(() => {
      throw new Error('unreadable');
    });
    const onChange = vi.fn();
    render({ onChange });
    expect(editor.getText()).toBe('* one\n* two\n__bold__ & <b>raw</b>');
    expect(editor.isEditable).toBe(false);
    expect(editor.storage.documentMarkdown.problem).toBe('unreadable');
    expect(handle.current!.markdown()).toBe(STORED);
    expect(onChange).not.toHaveBeenCalled();
    // said above the text for as long as it is shown, not in a toast
    const notice = () => container.querySelector('[data-testid="editor-unreadable"]');
    expect(notice()?.textContent).toContain('can’t be shown as rich text');

    // a text it can read, loaded over it, is editable again, and the notice goes
    reading.mockRestore();
    act(() => handle.current!.load('Readable'));
    expect(editor.storage.documentMarkdown.problem).toBeNull();
    expect(notice()).toBeNull();
    expect(editor.isEditable).toBe(true);
    // and one it can't, loaded through the handle, is read-only too
    vi.spyOn(MarkdownParser.prototype, 'read').mockImplementation(() => {
      throw new Error('unreadable');
    });
    act(() => handle.current!.load('# Broken'));
    expect(editor.isEditable).toBe(false);
    expect(handle.current!.markdown()).toBe('# Broken');
  });

  it('writes the whole document when keeping fails, and counts it by its reason', () => {
    const onChange = vi.fn();
    render({ onChange });
    // reading the save back fails
    vi.spyOn(MarkdownParser.prototype, 'read').mockImplementation(() => {
      throw new Error('unreadable');
    });
    act(() => {
      editor.chain().focus('end').insertContent('!').run();
    });
    expect(onChange).toHaveBeenLastCalledWith('- one\n- two\n\n**bold** & <b>raw</b>!');
    expect(editor.storage.documentMarkdown.wholeWrites).toEqual({ error: 1 });
    expect(editor.storage.documentMarkdown.problem).toBeNull();
  });

  it('keeps the last saved text when the document cannot be written at all', () => {
    const onChange = vi.fn();
    render({ onChange });
    act(() => {
      editor.chain().focus('end').insertContent('!').run();
    });
    const saved = '* one\n* two\n\n__bold__ & <b>raw</b>!';
    expect(onChange).toHaveBeenLastCalledWith(saved);

    const writing = vi.spyOn(MarkdownSerializer.prototype, 'serialize').mockImplementation(() => {
      throw new Error('unwritable');
    });
    act(() => {
      editor.commands.insertContent('?');
    });
    // nothing new is sent: what was saved last stays stored
    expect(onChange).toHaveBeenLastCalledWith(saved);
    expect(handle.current!.markdown()).toBe(saved);
    expect(editor.storage.documentMarkdown.problem).toBe('unsaveable');

    // the next save that works clears it
    writing.mockRestore();
    act(() => {
      editor.commands.insertContent('.');
    });
    expect(onChange).toHaveBeenLastCalledWith(saved + '?.');
    expect(editor.storage.documentMarkdown.problem).toBeNull();
  });

  it('counts a save of a text with no map by why it has none', () => {
    const onChange = vi.fn();
    render({ onChange, initialValue: '* one\r\n* two\n\n__bold__\n' });
    act(() => {
      editor.chain().focus('end').insertContent('!').run();
    });
    act(() => {
      editor.commands.insertContent('!');
    });
    expect(editor.storage.documentMarkdown.wholeWrites).toEqual({
      'no-source:mixed-line-ends': 2,
    });
  });
});

describe('RichTextEditor to-dos', () => {
  const TODOS = '- [ ] Write tests\n- [x] Ship it';
  const boxes = () => [...container.querySelectorAll<HTMLElement>('[role="checkbox"]')];

  it('draws each with the Checkbox, as the list item itself', async () => {
    render({ initialValue: TODOS });
    await act(async () => {});
    expect(boxes().map((box) => box.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(boxes()[0].getAttribute('aria-label')).toBe('To-do: Write tests');
    // the node view's li is the list's own, carrying what EditorContent styles it by
    const done = container.querySelector('ul[data-type="taskList"] > li[data-checked="true"]');
    expect(done?.getAttribute('data-type')).toBe('taskItem');
    expect(done?.textContent).toContain('Ship it');
  });

  it('ticks and unticks a to-do into the markdown', async () => {
    const onChange = vi.fn();
    render({ initialValue: TODOS, onChange });
    await act(async () => {});
    act(() => boxes()[0].click());
    expect(onChange).toHaveBeenLastCalledWith('- [x] Write tests\n- [x] Ship it');
    expect(container.querySelector('li[data-checked="true"]')?.textContent).toContain('Write');
    act(() => boxes()[1].click());
    expect(onChange).toHaveBeenLastCalledWith('- [x] Write tests\n- [ ] Ship it');
  });

  it('ticks the to-do the caret is in on ⌘/Ctrl+Enter (the writing keys, writing-keys.test.ts)', async () => {
    const onChange = vi.fn();
    render({ initialValue: TODOS, onChange });
    await act(async () => {});
    act(() => {
      editor.commands.setTextSelection(4);
      for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
        const event = new KeyboardEvent('keydown', { key: 'Enter', ...mod });
        if (editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))) break;
      }
    });
    expect(onChange).toHaveBeenLastCalledWith('- [x] Write tests\n- [x] Ship it');
    await act(async () => {});
    expect(boxes()[0].getAttribute('aria-checked')).toBe('true');
  });

  it("leaves a read-only note's to-dos as they are", async () => {
    const onChange = vi.fn();
    render({ initialValue: TODOS, onChange, editable: false });
    await act(async () => {});
    act(() => boxes()[0].click());
    expect(onChange).not.toHaveBeenCalled();
    expect(boxes()[0].getAttribute('aria-checked')).toBe('false');
  });
});

describe('RichTextEditor’s host', () => {
  it('outside a provider shows a pill’s stored label, and a click on it does nothing', async () => {
    render({ bare: true, initialValue: 'See [Old title](devbrain://task/tsk_1)' });
    await act(async () => {});
    const pill = container.querySelector<HTMLElement>('[data-entity-type="task"]')!;
    expect(pill.textContent).toBe('Old title');
    expect(() => act(() => pill.querySelector('button')!.click())).not.toThrow();
  });

  it('makes each editor’s host from its options, again only when they change', () => {
    const made: EditorHostOptions[] = [];
    const openNewTaskDialog = vi.fn();
    const host = (options: EditorHostOptions): EditorHost => {
      made.push(options);
      return {};
    };
    const draw = (projectId: string) =>
      act(() => {
        root.render(
          createElement(
            EditorHostProvider,
            { host },
            createElement(RichTextEditor, {
              initialValue: '',
              label: 'Note',
              ownerId: 'tsk_1' as never,
              newTaskOptions: { projectId: projectId as never },
              openNewTaskDialog,
            }),
          ),
        );
      });
    draw('prj_1');
    // a new options object with the same values
    draw('prj_1');
    expect(made).toEqual([
      { ownerId: 'tsk_1', newTaskOptions: { projectId: 'prj_1' }, openNewTaskDialog },
    ]);
    draw('prj_2');
    expect(made).toHaveLength(2);
    expect(made[1].newTaskOptions?.projectId).toBe('prj_2');
  });
});
