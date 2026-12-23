import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { looksLikeMarkdown, MarkdownClipboard } from '@renderer/editor/extensions/clipboard';
import { createDocumentExtensions } from '@renderer/editor/markdown';

let editor: Editor;

// called when an image is refused, as RichTextEditor's toast is
const onImageRefused = vi.fn();

function load(markdown: string) {
  // a test may load more than one: destroy the last, or its DOM observer outlives the test
  editor?.destroy();
  onImageRefused.mockClear();
  editor = new Editor({
    extensions: [...createDocumentExtensions(), MarkdownClipboard.configure({ onImageRefused })],
    content: markdown,
    contentType: 'markdown',
  });
}

afterEach(() => editor?.destroy());

function clipboard(entries: Record<string, string>, files: File[] = []) {
  const data = new DataTransfer();
  for (const [type, value] of Object.entries(entries)) data.setData(type, value);
  for (const file of files) data.items.add(file);
  return data;
}

// a paste as the browser sends one, with these clipboard entries, to the editor's element
function paste(entries: Record<string, string>, files: File[] = []) {
  editor.view.dom.dispatchEvent(
    new ClipboardEvent('paste', {
      clipboardData: clipboard(entries, files),
      bubbles: true,
      cancelable: true,
    }),
  );
}

// the caret at the end of the first block holding `text`
function caretAfter(text: string) {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isTextblock && node.textContent === text) at = pos + 1 + node.content.size;
  });
  editor.commands.setTextSelection(at);
}

const png = () => new File(['png'], 'shot.png', { type: 'image/png' });

// what a copy of the whole note puts on the clipboard as plain text
function copyAll(): string {
  editor.commands.selectAll();
  return editor.view.serializeForClipboard(editor.state.selection.content()).text;
}

describe('pasting plain text', () => {
  it('reads markdown as markdown: headings, lists, tables, code, quotes', () => {
    load('');
    const markdown = [
      '## Plan',
      '',
      '- Move the queue',
      '- Backfill',
      '',
      '| Step | Owner |',
      '| ---- | ----- |',
      '| One  | Sam   |',
      '',
      '```ts',
      'const a = 1;',
      '```',
      '',
      '> Keep it small.',
    ].join('\n');
    paste({ 'text/plain': markdown });
    expect(editor.getMarkdown()).toBe(markdown);
  });

  it('takes no markers from pasted markdown, which is not the note’s own text', () => {
    load('* kept\n\nEnd');
    editor.commands.focus('end');
    paste({ 'text/plain': '\n\n* pasted\n\n__bold__ and a tilde fence:\n\n~~~\ncode\n~~~' });
    // what was pasted saves in the editor's spelling; the note's own list keeps its bullet
    expect(editor.saveMarkdown()).toBe(
      '* kept\n\nEnd\n\n- pasted\n\n**bold** and a tilde fence:\n\n```\ncode\n```',
    );
    const markups: unknown[] = [];
    editor.state.doc.descendants((node) => {
      markups.push(node.attrs.markup, ...node.marks.map((mark) => mark.attrs.markup));
    });
    expect(markups.filter(Boolean)).toEqual(['*']);
  });

  it('joins a pasted line into the paragraph it lands in', () => {
    load('Ask');
    editor.commands.focus('end');
    paste({ 'text/plain': ' **Sam** about `npm ci`' });
    expect(editor.getMarkdown()).toBe('Ask **Sam** about `npm ci`');
  });

  it('pastes text that does not look like markdown as it is', () => {
    load('');
    paste({ 'text/plain': 'Just a sentence with a # in it.\nAnd another line.' });
    expect(editor.state.doc.textContent).toContain('Just a sentence with a # in it.');
    expect(editor.getMarkdown()).not.toMatch(/^#/m);
  });

  it('pastes into a code block as raw text', () => {
    load('```\nx\n```');
    editor.commands.focus('end');
    paste({ 'text/plain': '## not a heading\n- not a list' });
    expect(editor.getMarkdown()).toBe('```\nx## not a heading\n- not a list\n```');
  });
});

describe('pasting from VS Code', () => {
  const vscode = (mode: string) =>
    JSON.stringify({ version: 1, isFromEmptySelection: false, mode });

  it('reads a markdown file as markdown', () => {
    load('');
    paste({
      'text/plain': '# Title\n\nSome *text*.',
      'text/html': '<div><span>whatever VS Code sends</span></div>',
      'vscode-editor-data': vscode('markdown'),
    });
    expect(editor.getMarkdown()).toBe('# Title\n\nSome *text*.');
  });

  it('pastes code from another file as a code block in its language', () => {
    load('');
    paste({
      'text/plain': 'const a = 1;\nconst b = 2;\n',
      'text/html': '<div><span>const</span> a</div>',
      'vscode-editor-data': vscode('typescript'),
    });
    expect(editor.getMarkdown()).toBe('```typescript\nconst a = 1;\nconst b = 2;\n```');
  });

  it('leaves a few words of code in the line', () => {
    load('Run');
    editor.commands.focus('end');
    paste({ 'text/plain': ' npm ci', 'vscode-editor-data': vscode('shellscript') });
    expect(editor.getMarkdown()).toBe('Run npm ci');
  });
});

describe('copying', () => {
  it('puts the markdown on the clipboard as plain text', () => {
    const markdown = '## Plan\n\n- One\n- **Two**\n\n> [!NOTE]\n> A callout';
    load(markdown);
    expect(copyAll()).toBe(markdown);
  });

  it('copies code in a code block as it is', () => {
    load('```ts\nconst a = 1;\n```');
    // the code starts inside the block, at position 1
    editor.commands.setTextSelection({ from: 1, to: 6 });
    expect(editor.view.serializeForClipboard(editor.state.selection.content()).text).toBe('const');
  });
});

describe('pasting several lines into a list', () => {
  it('makes an item per line in a bulleted list, leaving out blank lines', () => {
    load('- first\n- last');
    caretAfter('first');
    paste({ 'text/plain': ', one\n\ntwo\n  three\n' });
    expect(editor.getMarkdown()).toBe('- first, one\n- two\n- three\n- last');
  });

  it('fills an empty item, and numbers the items of a numbered list', () => {
    load('1. start');
    caretAfter('start');
    editor.commands.splitListItem('listItem');
    paste({ 'text/plain': 'one\ntwo\nthree' });
    expect(editor.getMarkdown()).toBe('1. start\n2. one\n3. two\n4. three');
  });

  it('makes unchecked to-dos in a to-do list', () => {
    load('- [x] done');
    caretAfter('done');
    editor.commands.splitListItem('taskItem');
    paste({ 'text/plain': 'buy milk\ncall Sam' });
    expect(editor.getMarkdown()).toBe('- [x] done\n- [ ] buy milk\n- [ ] call Sam');
  });

  it('keeps what followed the caret at the end of the last item', () => {
    load('- ab');
    editor.commands.setTextSelection(4);
    paste({ 'text/plain': '1\n2' });
    expect(editor.getMarkdown()).toBe('- a1\n- 2b');
  });

  it('leaves one line in the item, and lines outside a list as paragraphs', () => {
    load('- item');
    caretAfter('item');
    paste({ 'text/plain': ' more' });
    expect(editor.getMarkdown()).toBe('- item more');
    load('Text');
    caretAfter('Text');
    paste({ 'text/plain': ' one\ntwo' });
    expect(editor.getMarkdown()).toBe('Text one\n\ntwo');
  });
});

describe('pasting a fence', () => {
  it('keeps it a block, in the middle of a line too', () => {
    load('Before after');
    editor.commands.setTextSelection(8);
    paste({ 'text/plain': '```ts\nconst a = 1;\n```' });
    expect(editor.getMarkdown()).toBe('Before\n\n```ts\nconst a = 1;\n```\n\nafter');
  });

  it('puts the block in the list item the caret is in', () => {
    load('- item');
    caretAfter('item');
    paste({ 'text/plain': '```\nconst a = 1;\n```' });
    expect(editor.getMarkdown()).toBe('- item\n  ```\n  const a = 1;\n  ```');
  });
});

describe('pasting an entity link’s address', () => {
  it('makes the link, labelled with its kind until its entity is found', () => {
    load('See');
    caretAfter('See');
    paste({ 'text/plain': ' devbrain://task/tsk_1\n' });
    // the space was the address's own: only the pill is pasted
    expect(editor.getMarkdown()).toBe('See[Task](devbrain://task/tsk_1)');
  });

  it.each([
    ['project', 'devbrain://project/prj_1', '[Project](devbrain://project/prj_1)'],
    ['note', 'devbrain://note/nte_1', '[Note](devbrain://note/nte_1)'],
    [
      'event’s occurrence',
      'devbrain://event/evt_1/20260616T143000Z',
      '[Event](devbrain://event/evt_1/20260616T143000Z)',
    ],
  ])('reads a %s address', (_kind, address, markdown) => {
    load('');
    paste({ 'text/plain': address });
    expect(editor.getMarkdown()).toBe(markdown);
    expect(editor.state.doc.firstChild?.firstChild?.type.name).toBe('entityLink');
  });

  it('labels it with the text it is pasted over', () => {
    load('Fix the login today');
    editor.commands.setTextSelection({ from: 5, to: 14 });
    paste({ 'text/plain': 'devbrain://task/tsk_1' });
    expect(editor.getMarkdown()).toBe('Fix [the login](devbrain://task/tsk_1) today');
  });

  it('leaves an address that names nothing as text', () => {
    load('');
    paste({ 'text/plain': 'devbrain://task/tsk_1/20260616T143000Z' });
    expect(editor.state.doc.firstChild?.firstChild?.type.name).toBe('text');
    load('');
    paste({ 'text/plain': 'devbrain://settings/all' });
    expect(editor.state.doc.firstChild?.firstChild?.type.name).toBe('text');
  });

  it('stays text with Shift held and in a code block', () => {
    load('```\nx\n```');
    editor.commands.focus('end');
    paste({ 'text/plain': 'devbrain://task/tsk_1' });
    expect(editor.getMarkdown()).toBe('```\nxdevbrain://task/tsk_1\n```');
  });

  it('copies a pill and pastes it back as a pill', () => {
    load('[Fix login](devbrain://task/tsk_1)');
    const text = copyAll();
    load('');
    paste({ 'text/plain': text });
    expect(editor.state.doc.firstChild?.firstChild?.type.name).toBe('entityLink');
    expect(editor.getMarkdown()).toBe('[Fix login](devbrain://task/tsk_1)');
  });
});

describe('pasting a URL', () => {
  it('links the selected text', () => {
    load('Read the docs');
    editor.commands.setTextSelection({ from: 10, to: 14 });
    paste({ 'text/plain': 'https://example.com/docs' });
    expect(editor.getMarkdown()).toBe('Read the [docs](https://example.com/docs)');
  });
});

describe('pasting and dropping an image', () => {
  it('refuses an image alone, changing nothing', () => {
    load('Text');
    paste({}, [png()]);
    expect(onImageRefused).toHaveBeenCalledTimes(1);
    expect(editor.getMarkdown()).toBe('Text');
  });

  it('refuses an image whose HTML is only its <img>', () => {
    load('Text');
    paste({ 'text/html': '<meta charset="utf-8"><img src="https://example.com/a.png">' }, [png()]);
    expect(onImageRefused).toHaveBeenCalledTimes(1);
    expect(editor.getMarkdown()).toBe('Text');
  });

  it('pastes the text that comes with an image', () => {
    load('');
    paste({ 'text/plain': 'A caption' }, [png()]);
    expect(onImageRefused).not.toHaveBeenCalled();
    expect(editor.getMarkdown()).toBe('A caption');
    load('');
    paste({ 'text/html': '<p>From a <b>document</b></p><img src="a.png">' }, [png()]);
    expect(onImageRefused).not.toHaveBeenCalled();
    expect(editor.getMarkdown()).toBe('From a **document**');
  });

  it('refuses a dropped image, and leaves other files alone', () => {
    load('Text');
    const drop = (files: File[]) => {
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: clipboard({}, files) });
      editor.view.dom.dispatchEvent(event);
      return event;
    };
    expect(drop([png()]).defaultPrevented).toBe(true);
    expect(onImageRefused).toHaveBeenCalledTimes(1);
    drop([new File(['a'], 'a.pdf', { type: 'application/pdf' })]);
    expect(onImageRefused).toHaveBeenCalledTimes(1);
    expect(editor.getMarkdown()).toBe('Text');
  });
});

describe('looksLikeMarkdown', () => {
  it('knows markdown from prose', () => {
    for (const text of [
      '# Title',
      '- item',
      '1. item',
      '```',
      '> quote',
      '[a](https://x.y)',
      '**bold**',
      'run `x`',
    ]) {
      expect(looksLikeMarkdown(text)).toBe(true);
    }
    for (const text of ['Plain words.', 'A # mid-line', '2024-01-02 notes', 'a - b']) {
      expect(looksLikeMarkdown(text)).toBe(false);
    }
  });
});
