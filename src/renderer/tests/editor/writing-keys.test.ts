import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { EditorHostExtension } from '@renderer/editor/extensions/editor-host';
import { TableControlsExtension } from '@renderer/editor/extensions/table-controls';
import { WritingKeys } from '@renderer/editor/extensions/writing-keys';
import { createDocumentExtensions } from '@renderer/editor/markdown';

let editor: Editor;

/**
 * An editor on `markdown` with the keys RichTextEditor gives it, in its order, and the caret
 * before the first `at` in its text (`offset` characters in), or at the end.
 */
function load(markdown: string, at?: string, offset = 0) {
  editor?.destroy();
  editor = new Editor({
    extensions: [
      ...createDocumentExtensions(),
      EditorHostExtension,
      WritingKeys,
      TableControlsExtension,
    ],
    content: markdown,
    contentType: 'markdown',
  });
  editor.commands.focus('end');
  if (at !== undefined) editor.commands.setTextSelection(posOf(at) + offset);
}

function posOf(text: string): number {
  let found: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (found === null && node.isText && node.text?.includes(text)) {
      found = pos + node.text.indexOf(text);
    }
  });
  if (found === null) throw new Error(`"${text}" is not in the document`);
  return found;
}

// selects from the start of `from` to the end of `to`
function select(from: string, to = from) {
  editor.commands.setTextSelection({ from: posOf(from), to: posOf(to) + to.length });
}

// a key as the editor's keymaps see it; "Mod" is Ctrl here. true when a keymap used the key.
function press(key: string, modifiers: Partial<KeyboardEventInit> = {}): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
  return editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event)) ?? false;
}
const MOD = { ctrlKey: true };
const SHIFT = { shiftKey: true };
const ALT = { altKey: true };

// text typed at the selection, a character at a time, as the input rules see it
function type(text: string) {
  for (const character of text) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    const handled = view.someProp('handleTextInput', (handle) =>
      handle(view, from, to, character, insert),
    );
    if (!handled) view.dispatch(insert());
  }
}

const markdown = () => editor.getMarkdown();
// the selected text, or with a caret the text around it with "|" where the caret is
function caret(): string {
  const { $from, empty, from, to } = editor.state.selection;
  if (!empty) return editor.state.doc.textBetween(from, to, '\n');
  const text = $from.parent.textContent;
  return `${text.slice(0, $from.parentOffset)}|${text.slice($from.parentOffset)}`;
}

afterEach(() => editor?.destroy());

describe('Backspace at the start of a block', () => {
  it('turns a heading back into a paragraph, first in the document or not', () => {
    load('# Head', 'Head');
    expect(press('Backspace')).toBe(true);
    expect(markdown()).toBe('Head');

    load('para\n\n## Head', 'Head');
    press('Backspace');
    expect(markdown()).toBe('para\n\nHead');
    expect(caret()).toBe('|Head');
    // then it is a paragraph's: it joins the one before
    press('Backspace');
    expect(markdown()).toBe('paraHead');
  });

  it('leaves a heading alone anywhere else in it, and with a selection', () => {
    load('# Head', 'Head', 2);
    press('Backspace');
    expect(editor.getJSON().content?.[0].type).toBe('heading');
  });

  it('gives back the "# " just typed before anything else', () => {
    load('');
    type('# ');
    expect(editor.getJSON().content?.[0].type).toBe('heading');
    press('Backspace');
    expect(editor.getJSON().content?.[0]).toMatchObject({ type: 'paragraph' });
    expect(editor.getText()).toBe('# ');
  });

  it.each([
    ['a bullet', '- one\n- two', 'two', '- one\n\ntwo'],
    ['a first bullet', 'text\n\n- one\n- two', 'one', 'text\n\none\n\n- two'],
    ['a numbered item', '1. one', 'one', 'one'],
    ['a to-do', '- [ ] a\n- [x] b', 'b', '- [ ] a\n\nb'],
    ['a quote', 'para\n\n> quote', 'quote', 'para\n\nquote'],
    ['a callout', '> [!NOTE]\n> body', 'body', 'body'],
  ])('turns %s into plain text', (_name, text, at, result) => {
    load(text, at);
    press('Backspace');
    expect(markdown()).toBe(result);
  });

  it('outdents a nested item first, then unwraps it', () => {
    load('- a\n  - b', 'b');
    press('Backspace');
    expect(markdown()).toBe('- a\n- b');
    press('Backspace');
    expect(markdown()).toBe('- a\n\nb');

    load('- [ ] a\n  - [ ] b', 'b');
    press('Backspace');
    expect(markdown()).toBe('- [ ] a\n- [ ] b');
  });
});

describe('Tab', () => {
  it('indents code at the caret, and outdents the line', () => {
    load('```\ncode\n```', 'code');
    expect(press('Tab')).toBe(true);
    expect(markdown()).toBe('```\n  code\n```');
    expect(caret()).toBe('  |code');
    expect(press('Tab', SHIFT)).toBe(true);
    expect(markdown()).toBe('```\ncode\n```');
    // nothing left to take: still the editor's key
    expect(press('Tab', SHIFT)).toBe(true);
    expect(markdown()).toBe('```\ncode\n```');
  });

  it('indents and outdents every selected line, leaving a line the selection only ends before', () => {
    load('```\na\n\nb\nc\n```');
    // from inside "a" to the start of "c"
    editor.commands.setTextSelection({ from: posOf('a') + 1, to: posOf('a') + 5 });
    press('Tab');
    expect(markdown()).toBe('```\n  a\n\n  b\nc\n```');
    press('Tab', SHIFT);
    expect(markdown()).toBe('```\na\n\nb\nc\n```');
  });

  it('outdents a tab or a single space too', () => {
    load('```\n\tone\n two\n```');
    editor.commands.selectAll();
    editor.commands.setTextSelection({ from: posOf('one') - 1, to: posOf('two') + 3 });
    press('Tab', SHIFT);
    expect(markdown()).toBe('```\none\ntwo\n```');
  });

  it('stays in the text of a paragraph, changing nothing', () => {
    load('para', 'para', 2);
    expect(press('Tab')).toBe(true);
    expect(markdown()).toBe('para');
    expect(caret()).toBe('pa|ra');
  });

  it('moves on from an editor with nothing written, and ⇧Tab moves back from a paragraph', () => {
    load('');
    expect(press('Tab')).toBe(false);
    load('para', 'para');
    expect(press('Tab', SHIFT)).toBe(false);
  });

  it('still sinks a list item, and stays put on one that cannot sink', () => {
    load('- a\n- b', 'b');
    expect(press('Tab')).toBe(true);
    expect(markdown()).toBe('- a\n  - b');
    expect(press('Tab', SHIFT)).toBe(true);
    expect(markdown()).toBe('- a\n- b');

    editor.commands.setTextSelection(posOf('a'));
    expect(press('Tab')).toBe(true);
    expect(markdown()).toBe('- a\n- b');
  });

  it('indents code in a to-do, rather than sinking the to-do', () => {
    load('- [ ] a\n- [ ] b\n\n  ```\n  code\n  ```', 'code');
    expect(press('Tab')).toBe(true);
    expect(markdown()).toBe('- [ ] a\n- [ ] b\n  ```\n    code\n  ```');
  });

  it('still goes to the next cell in a table', () => {
    load('| a | b |\n| - | - |\n| c | d |', 'a');
    expect(press('Tab')).toBe(true);
    expect(caret()).toBe('b');
  });
});

describe('typing a to-do in a bullet', () => {
  it.each([
    ['- [ ] x', '- [ ] x'],
    ['- [x] x', '- [x] x'],
    ['- [X] x', '- [x] x'],
    ['- [] x', '- [ ] x'],
    ['* [ ] x', '- [ ] x'],
  ])('reads "%s" as a to-do', (typed, result) => {
    load('');
    type(typed);
    expect(markdown()).toBe(result);
    expect(caret()).toBe('x|');
  });

  it('turns only the item typed in, keeping its text and what is nested in it', () => {
    load('- one\n- two\n  - nested\n- three', 'two');
    type('[x] ');
    expect(markdown()).toBe('- one\n\n- [x] two\n  - nested\n\n- three');
    expect(caret()).toBe('|two');
  });

  it('joins the to-do list beside it', () => {
    load('- [ ] a\n\n- b\n\n- [ ] c', 'b');
    type('[ ] ');
    expect(markdown()).toBe('- [ ] a\n- [ ] b\n- [ ] c');
    expect(caret()).toBe('|b');
  });

  it('goes on as to-dos with Enter, and comes back as typed with Backspace', () => {
    load('');
    type('- [ ] x');
    press('Enter');
    type('y');
    expect(markdown()).toBe('- [ ] x\n- [ ] y');

    load('');
    type('- [ ] ');
    press('Backspace');
    expect(editor.getJSON().content?.[0].type).toBe('bulletList');
    expect(editor.state.doc.textContent).toBe('[ ] ');
  });

  it('leaves the brackets as text in a numbered item, and past the start of a bullet', () => {
    load('1. one', 'one');
    type('[ ] ');
    expect(editor.getJSON().content?.[0].type).toBe('orderedList');

    load('- one', 'one', 3);
    type('[ ] ');
    expect(editor.getJSON().content?.[0].type).toBe('bulletList');
    expect(editor.state.doc.textContent).toBe('one[ ] ');
  });
});

describe("naming a new code block's language", () => {
  it('takes a language typed first in a block just opened, on Enter', () => {
    load('');
    type('```ts');
    expect(press('Enter')).toBe(true);
    type('const a = 1;');
    expect(markdown()).toBe('```ts\nconst a = 1;\n```');
  });

  it('knows a language by any of its names, in any case, and ignores spaces after it', () => {
    load('');
    type('~~~Python ');
    press('Enter');
    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: 'codeBlock',
      attrs: { language: 'python' },
    });
    expect(editor.getText()).toBe('');
  });

  it('keeps as code a word that is no language, more than a word, and "text"', () => {
    for (const first of ['nope', 'go run', 'text']) {
      load('');
      type('```' + first);
      press('Enter');
      expect(markdown()).toBe('```\n' + first + '\n\n```');
    }
  });

  it('only reads the first line of a block just opened, with the caret after it', () => {
    // a block that was there
    load('```\nsql\n```', 'sql', 3);
    press('Enter');
    expect(markdown()).toBe('```\nsql\n\n```');

    // left and come back to
    load('para', 'para');
    type('```sql');
    editor.commands.setTextSelection(1);
    editor.commands.setTextSelection(posOf('sql') + 3);
    press('Enter');
    expect(editor.getJSON().content?.[0].attrs?.language).toBeNull();

    // the caret inside the word
    load('');
    type('```sql');
    editor.commands.setTextSelection(posOf('sql') + 1);
    editor.commands.setTextSelection(posOf('sql') + 3);
    expect(press('Enter')).toBe(true);
    load('');
    type('```sql');
    editor.commands.setTextSelection(posOf('sql') + 1);
    press('Enter');
    expect(editor.getJSON().content?.[0].attrs?.language).toBeNull();

    // a block that already has a language
    load('```ts\n```');
    editor.commands.setTextSelection(1);
    type('sql');
    press('Enter');
    expect(markdown()).toBe('```ts\nsql\n\n```');
  });

  it('undoes back to the word', () => {
    load('');
    type('```ts');
    // as a pause in typing does
    editor.view.dispatch(closeHistory(editor.state.tr));
    press('Enter');
    editor.commands.undo();
    expect(markdown()).toBe('```\nts\n```');
  });
});

describe('⌘⇧K', () => {
  it('makes a key, also where the platform reports the letter in lower case, and never opens the link editor', () => {
    for (const key of ['K', 'k']) {
      load('Press enter here');
      select('enter');
      expect(press(key, { ...MOD, ...SHIFT, keyCode: 75 })).toBe(true);
      expect(markdown()).toBe('Press <kbd>enter</kbd> here');
      expect(editor.storage.editorHost.linkEditing).toBe(false);
    }
  });

  it('leaves ⌘K the link editor', () => {
    load('Press enter here');
    select('enter');
    expect(press('k', MOD)).toBe(true);
    expect(editor.storage.editorHost.linkEditing).toBe(true);
    expect(markdown()).toBe('Press enter here');
  });
});

describe('ArrowUp at the top of the document', () => {
  it.each([
    ['a callout', '> [!NOTE]\n> body'],
    ['a quote', '> body'],
    ['a code block', '```\nbody\n```'],
    ['a collapsible section', '<details>\n<summary>body</summary>\n\ninside\n\n</details>'],
  ])('makes a paragraph above %s and puts the caret in it', (_name, text) => {
    load(text, 'body', 2);
    expect(press('ArrowUp')).toBe(true);
    type('Above');
    expect(markdown()).toBe(`Above\n\n${text}`);
  });

  it("is the caret's own below the first line, in a later block, and over a paragraph or a list", () => {
    load('```\nfirst\nsecond\n```', 'second');
    expect(press('ArrowUp')).toBe(false);
    load('> [!NOTE]\n> first\n>\n> second', 'second');
    expect(press('ArrowUp')).toBe(false);
    load('para\n\n> [!NOTE]\n> body', 'body');
    expect(press('ArrowUp')).toBe(false);
    load('para', 'para');
    expect(press('ArrowUp')).toBe(false);
    load('- item', 'item');
    expect(press('ArrowUp')).toBe(false);
  });
});

describe('⌘Enter in a to-do', () => {
  it('ticks and unticks it, wherever the caret is in it', () => {
    load('- [ ] one\n- [ ] two', 'two', 2);
    expect(press('Enter', MOD)).toBe(true);
    expect(markdown()).toBe('- [ ] one\n- [x] two');
    expect(caret()).toBe('tw|o');
    press('Enter', MOD);
    expect(markdown()).toBe('- [ ] one\n- [ ] two');
  });

  it('ticks nothing from a bullet under a to-do: the key is the line break it was', () => {
    load('- [ ] todo\n  - bullet', 'bullet');
    press('Enter', MOD);
    expect(markdown()).toContain('- [ ] todo');
  });

  it('still inserts a row in a table and leaves a code block', () => {
    load('| a | b |\n| - | - |\n| c | d |', 'a');
    press('Enter', MOD);
    expect(editor.state.doc.firstChild?.childCount).toBe(3);

    load('- [ ] todo\n\n  ```\n  code\n  ```', 'code');
    expect(press('Enter', MOD)).toBe(true);
    expect(markdown()).toContain('- [ ] todo');
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
  });
});

describe('moving blocks with ⌥↑ and ⌥↓', () => {
  it("moves the caret's block among the document's, the caret with it", () => {
    load('one\n\n## two\n\nthree', 'two', 1);
    expect(press('ArrowUp', ALT)).toBe(true);
    expect(markdown()).toBe('## two\n\none\n\nthree');
    expect(caret()).toBe('t|wo');
    press('ArrowDown', ALT);
    press('ArrowDown', ALT);
    expect(markdown()).toBe('one\n\nthree\n\n## two');
    expect(caret()).toBe('t|wo');
  });

  it('uses the key at either end, moving nothing', () => {
    load('one\n\ntwo', 'one');
    expect(press('ArrowUp', ALT)).toBe(true);
    editor.commands.setTextSelection(posOf('two'));
    expect(press('ArrowDown', ALT)).toBe(true);
    expect(markdown()).toBe('one\n\ntwo');
  });

  it('moves a list item in its list, with what is nested in it', () => {
    load('- a\n- b\n  - nested\n- c', 'b');
    press('ArrowUp', ALT);
    expect(markdown()).toBe('- b\n  - nested\n- a\n- c');
    // at the top of its list it stays
    press('ArrowUp', ALT);
    expect(markdown()).toBe('- b\n  - nested\n- a\n- c');

    load('- [ ] a\n- [x] b', 'a');
    press('ArrowDown', ALT);
    expect(markdown()).toBe('- [x] b\n- [ ] a');
  });

  it('moves a nested item among its own siblings only', () => {
    load('- a\n  - x\n  - y\n- b', 'y');
    press('ArrowUp', ALT);
    expect(markdown()).toBe('- a\n  - y\n  - x\n- b');
    press('ArrowUp', ALT);
    expect(markdown()).toBe('- a\n  - y\n  - x\n- b');
  });

  it('moves every block the selection touches', () => {
    load('one\n\ntwo\n\nthree\n\nfour');
    select('two', 'three');
    press('ArrowDown', ALT);
    expect(markdown()).toBe('one\n\nfour\n\ntwo\n\nthree');
    expect(caret()).toBe('two\nthree');
  });

  it('moves a block inside its callout or quote', () => {
    load('top\n\n> [!NOTE]\n> first\n>\n> second', 'second');
    press('ArrowUp', ALT);
    expect(markdown()).toBe('top\n\n> [!NOTE]\n> second\n>\n> first');
    press('ArrowUp', ALT);
    expect(markdown()).toBe('top\n\n> [!NOTE]\n> second\n>\n> first');
  });

  it('moves the list or callout whose only block the caret is in', () => {
    load('top\n\n- only', 'only');
    press('ArrowUp', ALT);
    expect(markdown()).toBe('- only\n\ntop');

    load('> [!TIP]\n> only\n\nbottom', 'only');
    press('ArrowDown', ALT);
    expect(markdown()).toBe('bottom\n\n> [!TIP]\n> only');

    // not the item around a nested list's only item: its own text would come along
    load('top\n\n- a\n  - only', 'only');
    press('ArrowUp', ALT);
    expect(markdown()).toBe('top\n\n- a\n  - only');
  });

  it("leaves a table's ⌥⇧ arrows to the table, and moves nothing from a cell", () => {
    const table = '| a   | b   |\n| --- | --- |\n| c   | d   |\n| e   | f   |';
    load(`top\n\n${table}`, 'c');
    press('ArrowUp', ALT);
    expect(markdown()).toBe(`top\n\n${table}`);
    press('ArrowDown', { ...ALT, ...SHIFT });
    expect(markdown()).toBe(
      `top\n\n${table.replace('| c   | d   |\n| e   | f   |', '| e   | f   |\n| c   | d   |')}`,
    );
  });

  it('undoes in one step', () => {
    load('one\n\ntwo', 'two');
    press('ArrowUp', ALT);
    editor.commands.undo();
    expect(markdown()).toBe('one\n\ntwo');
  });
});

describe('typing a wrapping character over a selection', () => {
  it('makes it code with a backtick, and plain again with another', () => {
    load('some words here');
    select('words');
    type('`');
    expect(markdown()).toBe('some `words` here');
    expect(caret()).toBe('words');
    type('`');
    expect(markdown()).toBe('some words here');
  });

  it('counts stars and underscores as markdown does: italic, bold, both, none', () => {
    load('some words here');
    select('words');
    type('*');
    expect(markdown()).toBe('some *words* here');
    type('*');
    expect(markdown()).toBe('some **words** here');
    type('_');
    expect(markdown()).toBe('some ***words*** here');
    type('_');
    expect(markdown()).toBe('some words here');
  });

  it('opens the link editor with "[", keeping the text', () => {
    load('some words here');
    select('words');
    type('[');
    expect(editor.storage.editorHost.linkEditing).toBe(true);
    expect(markdown()).toBe('some words here');
  });

  it('replaces the selection with any other character, and with these in code', () => {
    load('some words here');
    select('words');
    type('(');
    expect(markdown()).toBe('some ( here');

    load('```\nsome words\n```');
    select('words');
    type('*');
    expect(markdown()).toBe('```\nsome *\n```');

    load('some `words` here');
    select('words');
    type('_');
    expect(markdown()).toBe('some `_` here');
  });

  it('types the character as ever with no selection', () => {
    load('some', 'some', 4);
    type(' * and [ and _');
    expect(editor.getText()).toBe('some * and [ and _');
  });
});

describe('smaller keys', () => {
  it('starts a numbered list with "1) ", at the number typed', () => {
    load('');
    type('1) one');
    expect(markdown()).toBe('1. one');
    load('');
    type('3) three');
    expect(markdown()).toBe('3. three');
  });

  it('leaves a last code block with ArrowRight at its end, as ArrowDown does', () => {
    load('```\ncode\n```', 'code', 4);
    expect(press('ArrowRight')).toBe(true);
    type('after');
    expect(markdown()).toBe('```\ncode\n```\n\nafter');

    // with a block after it, or text still to the right, the key is the caret's
    load('```\ncode\n```\n\nafter', 'code', 4);
    expect(press('ArrowRight')).toBe(false);
    load('```\ncode\n```', 'code', 2);
    expect(press('ArrowRight')).toBe(false);
  });

  it('selects the code with ⌘A in a code block, and the document with a second', () => {
    load('para\n\n```\nsome\ncode\n```', 'code', 2);
    expect(press('a', MOD)).toBe(true);
    expect(caret()).toBe('some\ncode');
    press('a', MOD);
    expect(editor.state.selection.from).toBe(0);
    expect(editor.state.selection.to).toBe(editor.state.doc.content.size);

    // an empty block has no code to select first
    load('para\n\n```\n```');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    press('a', MOD);
    expect(editor.state.selection.from).toBe(0);
  });
});
