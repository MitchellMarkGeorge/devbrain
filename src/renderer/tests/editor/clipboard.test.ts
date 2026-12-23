import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { looksLikeMarkdown, MarkdownClipboard } from '@renderer/editor/extensions/clipboard';
import { detectPastedCode } from '@renderer/editor/extensions/pasted-code';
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

describe('pasting code as plain text', () => {
  const TRACE = [
    "TypeError: Cannot read properties of undefined (reading 'id')",
    '    at getUser (/app/src/users.js:42:17)',
    '    at async handler (/app/src/routes.js:10:3)',
  ].join('\n');

  it('pastes a stack trace as a code block', () => {
    load('');
    paste({ 'text/plain': TRACE });
    expect(editor.getMarkdown()).toBe('```\n' + TRACE + '\n```');
  });

  it('pastes JSON as a json code block', () => {
    load('');
    const json = '{\n  "name": "devbrain",\n  "tags": ["a", "b"]\n}';
    paste({ 'text/plain': json + '\n' });
    expect(editor.getMarkdown()).toBe('```json\n' + json + '\n```');
  });

  it('pastes a shell session as a code block, its ">" lines no quote', () => {
    load('');
    const session = '$ npm test\n\n> devbrain@1.0.0 test\n> vitest run';
    paste({ 'text/plain': session });
    expect(editor.getMarkdown()).toBe('```\n' + session + '\n```');
  });

  it('puts the block in the list item the caret is in', () => {
    load('- item');
    caretAfter('item');
    paste({ 'text/plain': 'const a = 1;\nconst b = 2;' });
    expect(editor.getMarkdown()).toBe('- item\n  ```\n  const a = 1;\n  const b = 2;\n  ```');
  });

  it('keeps a pasted fence a block, in the middle of a line too', () => {
    load('Before after');
    editor.commands.setTextSelection(8);
    paste({ 'text/plain': '```ts\nconst a = 1;\n```' });
    expect(editor.getMarkdown()).toBe('Before\n\n```ts\nconst a = 1;\n```\n\nafter');
  });

  it('still reads markdown as markdown, a fence around code included', () => {
    load('');
    const markdown = '## Trace\n\n```\n' + TRACE + '\n```';
    paste({ 'text/plain': markdown });
    expect(editor.getMarkdown()).toBe(markdown);
  });

  it('keeps prose with line breaks as paragraphs', () => {
    load('');
    paste({ 'text/plain': 'Met Sam today.\nWe agreed to ship on Friday;\nmore soon.' });
    expect(editor.getMarkdown()).toBe(
      'Met Sam today.\n\nWe agreed to ship on Friday;\n\nmore soon.',
    );
  });

  it('pastes code into a code block as text', () => {
    load('```\nx\n```');
    editor.commands.focus('end');
    paste({ 'text/plain': '\n{\n  "a": 1\n}' });
    expect(editor.getMarkdown()).toBe('```\nx\n{\n  "a": 1\n}\n```');
  });
});

describe('detectPastedCode', () => {
  const code: [name: string, text: string, language?: string][] = [
    ['JSON object', '{\n  "a": 1,\n  "b": [1, 2]\n}', 'json'],
    ['JSON array', '[\n  { "id": 1 },\n  { "id": 2 }\n]', 'json'],
    [
      'JavaScript stack trace',
      'Error: boom\n    at run (/app/a.js:1:2)\n    at Object.<anonymous> (/app/b.js:3:4)',
    ],
    [
      'Java stack trace',
      'java.lang.NullPointerException\n\tat com.app.Main.run(Main.java:12)\n\tat com.app.Main.main(Main.java:5)',
    ],
    [
      'Python traceback',
      'Traceback (most recent call last):\n  File "app.py", line 3, in <module>\n    main()\n  File "app.py", line 2, in main\n    raise ValueError("no")\nValueError: no',
    ],
    ['shell session', '$ git status\nOn branch main\nnothing to commit, working tree clean'],
    [
      'log lines',
      '2026-01-02 10:00:01 INFO Starting\n2026-01-02 10:00:02 WARN Slow query\n2026-01-02 10:00:03 ERROR Failed',
    ],
    ['levelled log lines', '[INFO] Building\n[INFO] Done\n[ERROR] Tests failed'],
    ['statements', 'const a = 1;\nconst b = 2;'],
    ['a function', 'function add(a, b) {\n  return a + b;\n}'],
    ['Python', 'def add(a, b):\n    total = a + b\n    return total'],
    [
      'Python with a dunder, which markdown would embolden',
      'class A:\n    def __init__(self):\n        self.x = 1\n        self.y = 2',
    ],
    ['an object literal that is not JSON', 'const user = {\n  name: "Sam",\n  roles: ["dev"],\n};'],
    ['YAML', 'services:\n  web:\n    image: nginx\n    ports:\n      - "80:80"'],
    ['HTML', '<ul>\n  <li>One</li>\n  <li>Two</li>\n</ul>'],
    ['a script with # comments', '# build\nnpm run build;\nnpm test;\ncp -r dist out;'],
    ['a template string with backticks', 'const a = `x`;\nconst b = `y`;'],
    ['SQL', 'SELECT id, name\nFROM users\nWHERE id = 1;\nUPDATE users SET name = 1;\nCOMMIT;'],
  ];
  const prose: [name: string, text: string][] = [
    ['a sentence', 'Just a sentence.'],
    ['one line of code', 'const a = 1;'],
    ['one line of JSON', '{"a": 1}'],
    ['lines of prose', 'Met Sam today.\nWe agreed to ship on Friday.\nMore soon.'],
    ['prose with a semicolon', 'Done for today;\nmore tomorrow.'],
    ['plain list lines', 'one\ntwo\nthree'],
    ['labelled lines', 'Owner: Sam\nDue: Friday'],
    ['an indented outline', 'Shopping:\n  milk\n  eggs\n  bread'],
    ['a poem', 'Roses are red,\n  violets are blue,\nsugar is sweet'],
    ['an address', 'Sam Smith\n12 High Street\nLondon'],
    ['dated notes', '2026-01-02 met Sam\n2026-01-03 called the bank'],
    ['a question and answer', 'Why (really)?\nBecause it works (mostly).'],
    ['prose after "for example:"', 'for example:\nthe first thing\nthe second thing'],
    ['an email', 'Hi Sam,\n\nThanks for the notes.\n\nBest,\nAlex'],
  ];
  // markdown the caller also sees block signs in (looksLikeMarkdown): it stays markdown
  const markdown: [name: string, text: string][] = [
    ['a nested list', '- one\n  - two\n  - three\n- four'],
    ['a list of settings', '# Config\n\n- name: web\n- port: 80\n- debug: true'],
    ['a heading and prose', '# Plan\n\nShip it on Friday.\nThen rest.'],
    ['a numbered list', '1. Install\n2. Run `npm ci`\n3. Done'],
    ['a quote', '> One line;\n> another line.'],
    ['a table', '| Step | Owner |\n| ---- | ----- |\n| One  | Sam   |'],
  ];

  it.each(code)('reads %s as code', (_name, text, language) => {
    const blocks = /^ {0,3}(?:#{1,6}|[-*+]|>)[ \t]+\S/m.test(text);
    expect(detectPastedCode(text, { markdownBlocks: blocks })).toEqual({
      language: language ?? null,
    });
  });

  it.each(prose)('leaves %s as text', (_name, text) => {
    expect(detectPastedCode(text)).toBeNull();
  });

  it.each(markdown)('leaves %s to markdown', (_name, text) => {
    expect(detectPastedCode(text, { markdownBlocks: true })).toBeNull();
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

  it('reads a link to one in pasted HTML as its pill', () => {
    load('');
    paste({
      'text/plain': 'Fix login',
      'text/html': '<p>See <a href="devbrain://task/tsk_1">Fix <b>login</b></a> first</p>',
    });
    expect(editor.getMarkdown()).toBe('See [Fix login](devbrain://task/tsk_1) first');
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
