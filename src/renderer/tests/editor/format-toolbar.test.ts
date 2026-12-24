import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { applyBlockType, currentBlockType } from '@renderer/editor/block-types';
import { EditorHostExtension, setLinkEditing } from '@renderer/editor/extensions/editor-host';
import { bubbleAnchorBox, bubbleAnchorRange } from '@renderer/editor/FormatBubble';
import { linkHref } from '@renderer/editor/extensions/safe-link';
import { caretLink, linkAt } from '@renderer/editor/LinkBubble';
import { createDocumentExtensions } from '@renderer/editor/markdown';

let editor: Editor;

function load(markdown: string) {
  // a test may load more than one: destroy the last, or its DOM observer outlives the test
  editor?.destroy();
  editor = new Editor({
    extensions: [...createDocumentExtensions(), EditorHostExtension],
    content: markdown,
    contentType: 'markdown',
  });
}

afterEach(() => editor?.destroy());

// the position just inside the first text that matches
function caretAt(text: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text?.includes(text)) {
      found = pos + node.text.indexOf(text) + 1;
    }
  });
  return found;
}

describe('the block type the caret is in', () => {
  it('names the list or quote first, then the block', () => {
    load(
      [
        '# Title',
        '',
        'Text',
        '',
        '- Bullet',
        '',
        '1. Number',
        '',
        '- [ ] Todo',
        '',
        '> Quote',
        '',
        '```',
        'code',
        '```',
      ].join('\n'),
    );
    const at = (text: string) => {
      editor.commands.setTextSelection(caretAt(text));
      return currentBlockType(editor);
    };
    expect(['Title', 'Text', 'Bullet', 'Number', 'Todo', 'Quote', 'code'].map(at)).toEqual([
      'heading-1',
      'text',
      'bulleted-list',
      'numbered-list',
      'todo-list',
      'quote',
      'code',
    ]);
  });

  it('turns a block into another, out of its list first', () => {
    load('- One\n- Two');
    editor.commands.setTextSelection(caretAt('Two'));
    applyBlockType(editor.chain(), 'heading-2');
    expect(editor.getMarkdown()).toBe('- One\n\n## Two');
    applyBlockType(editor.chain(), 'quote');
    expect(editor.getMarkdown()).toBe('- One\n\n> Two');
  });
});

describe('links from the link toolbar', () => {
  it('takes a bare address as https, and refuses what cannot be opened', () => {
    expect(linkHref('example.com/q')).toBe('https://example.com/q');
    expect(linkHref(' https://example.com ')).toBe('https://example.com/');
    expect(linkHref('javascript:alert(1)')).toBeNull();
    expect(linkHref('')).toBeNull();
  });

  it('opens on ⌘K for a selection or a link, and leaves ⌘K to the app otherwise', () => {
    load('Plain text and [a link](https://example.com).');
    // ⌘K on macOS, Ctrl+K elsewhere: whichever this platform's "Mod" is
    const press = (init: KeyboardEventInit) =>
      editor.view.someProp('handleKeyDown', (handle) =>
        handle(editor.view, new KeyboardEvent('keydown', { key: 'k', ...init })),
      );
    const pressModK = () => press({ ctrlKey: true }) || press({ metaKey: true });

    editor.commands.setTextSelection(caretAt('Plain'));
    expect(pressModK()).toBeFalsy();
    expect(editor.storage.editorHost.linkEditing).toBe(false);

    editor.commands.setTextSelection(caretAt('link'));
    expect(pressModK()).toBe(true);
    expect(editor.storage.editorHost.linkEditing).toBe(true);
  });

  it('closes on Escape in the text, and leaves Escape to the app otherwise', () => {
    load('Plain text and [a link](https://example.com).');
    const escape = () =>
      editor.view.someProp('handleKeyDown', (handle) =>
        handle(editor.view, new KeyboardEvent('keydown', { key: 'Escape' })),
      );
    expect(escape()).toBeFalsy();
    setLinkEditing(editor, true);
    expect(escape()).toBe(true);
    expect(editor.storage.editorHost.linkEditing).toBe(false);
  });
});

describe('where the format toolbar points', () => {
  const text = (range: { from: number; to: number } | null) =>
    range && editor.state.doc.textBetween(range.from, range.to);

  it("points at the first block's text for Select all, not the editor's edges", () => {
    load(['# Title', '', 'Some text'].join('\n'));
    editor.commands.selectAll();
    expect(text(bubbleAnchorRange(editor.state))).toBe('Title');
  });

  it("points at the first block's selected text when the selection spans blocks", () => {
    load(['First line', '', 'Second line'].join('\n'));
    editor.commands.setTextSelection({ from: caretAt('line') - 1, to: caretAt('Second') + 2 });
    expect(text(bubbleAnchorRange(editor.state))).toBe('line');
  });

  it('points at a selection within one block as it is', () => {
    load('Some text here');
    editor.commands.setTextSelection({ from: caretAt('text') - 1, to: caretAt('text') + 3 });
    expect(text(bubbleAnchorRange(editor.state))).toBe('text');
  });
});

// Text laid out as a browser would, for bubbleAnchorBox: every character 10px wide, 20px lines,
// `perLine` characters to a line; position 1 is the first character
describe('the box the format toolbar is placed against', () => {
  const layout = (perLine: number) => (pos: number, side: number) => {
    // the caret after a line's last character is at that line's end from the left (side -1), and
    // at the next line's start from the right
    const index = pos - 1;
    const line =
      side < 0 && index > 0 && index % perLine === 0
        ? index / perLine - 1
        : Math.floor(index / perLine);
    const left = (index - line * perLine) * 10;
    return { left, right: left, top: line * 20, bottom: line * 20 + 20 };
  };

  it('is the selected word, so the toolbar is centred over it and not the rest of its block', () => {
    // characters 5 to 9 of a block of 30 on one line
    expect(bubbleAnchorBox({ from: 5, to: 9, end: 9 }, layout(100))).toEqual({
      left: 40,
      right: 80,
      top: 0,
      bottom: 20,
    });
  });

  it('is as wide as the first line of a selection that wraps, and as tall as all of it', () => {
    // from the 6th character of a 20-character line, through three lines
    expect(bubbleAnchorBox({ from: 6, to: 55, end: 55 }, layout(20))).toEqual({
      left: 50,
      right: 200,
      top: 0,
      bottom: 60,
    });
  });

  it("reaches down to the selection's end in a later block, for Select all", () => {
    // the first block's text is one line; the selection ends eight lines further down
    const first = layout(100);
    const coords = (pos: number, side: number) =>
      pos === 500 ? { left: 30, right: 30, top: 160, bottom: 180 } : first(pos, side);
    expect(bubbleAnchorBox({ from: 1, to: 17, end: 500 }, coords)).toEqual({
      left: 0,
      right: 160,
      top: 0,
      bottom: 180,
    });
  });
});

describe('the link a card is shown for', () => {
  it('is the whole link around a position, with its address', () => {
    load('Read [the RFC](https://example.com/rfc) first.');
    const at = caretAt('RFC');
    const link = linkAt(editor.state, at)!;
    expect(editor.state.doc.textBetween(link.from, link.to)).toBe('the RFC');
    expect(link.href).toBe('https://example.com/rfc');
    expect(linkAt(editor.state, caretAt('first'))).toBeNull();
  });

  it('is the one the caret is in, and none for a selection or a caret in plain text', () => {
    load('Read [the RFC](https://example.com/rfc) first.');
    editor.commands.setTextSelection(caretAt('RFC'));
    expect(caretLink(editor.state)?.href).toBe('https://example.com/rfc');
    editor.commands.setTextSelection({ from: caretAt('RFC'), to: caretAt('RFC') + 2 });
    expect(caretLink(editor.state)).toBeNull();
    editor.commands.setTextSelection(caretAt('first'));
    expect(caretLink(editor.state)).toBeNull();
  });
});

describe('a markdown link typed in the text', () => {
  // typed a character at a time, as the keyboard does: an input rule sees each before it lands
  function type(text: string) {
    for (const char of text) {
      const { from, to } = editor.state.selection;
      const handled = editor.view.someProp('handleTextInput', (handle) =>
        handle(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to)),
      );
      if (!handled) editor.view.dispatch(editor.state.tr.insertText(char, from, to));
    }
  }

  it('becomes a link when its ")" is typed, and the text after it is not part of it', () => {
    load('');
    type('See [www.google.com](https://www.google.com) now');
    expect(editor.getMarkdown()).toBe('See [www.google.com](https://www.google.com/) now');
    expect(linkAt(editor.state, 6)?.href).toBe('https://www.google.com/');
  });

  it('takes a bare address as https and keeps the marks in its text', () => {
    load('');
    type('[the **docs**](example.com/docs)');
    expect(editor.getMarkdown()).toBe('[the **docs**](https://example.com/docs)');
  });

  it('stays as typed with an address that cannot be opened, or as an image', () => {
    load('');
    type('[x](javascript:alert) ![alt](https://example.com/a.png)');
    expect(editor.state.doc.textContent).toBe(
      '[x](javascript:alert) ![alt](https://example.com/a.png)',
    );
    let links = 0;
    editor.state.doc.descendants((node) => {
      if (node.marks.some((mark) => mark.type.name === 'link')) links += 1;
    });
    expect(links).toBe(0);
  });
});
