import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { EditorHostExtension } from '@renderer/editor/extensions/editor-host';
import { createDocumentExtensions } from '@renderer/editor/markdown';
import { SlashMenu, runSlashCommand } from '@renderer/editor/suggestion/slash-menu';

let editor: Editor;

function load(markdown: string, editable = true) {
  editor?.destroy();
  editor = new Editor({
    element: document.createElement('div'),
    extensions: [...createDocumentExtensions(), EditorHostExtension, SlashMenu],
    content: markdown,
    contentType: 'markdown',
    editable,
  });
}

afterEach(() => editor?.destroy());

const section = (open: boolean, summary: string, ...body: string[]) =>
  [
    open ? '<details open>' : '<details>',
    `<summary>${summary}</summary>`,
    '',
    ...body.flatMap((block) => [block, '']),
    '</details>',
  ].join('\n');

// where the nth node of a type starts, and the node
function find(type: string, nth = 0) {
  const found: { pos: number; size: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === type) found.push({ pos, size: node.nodeSize });
  });
  return found[nth];
}

const summaryStart = (nth = 0) => find('detailsSummary', nth).pos + 1;
const summaryEnd = (nth = 0) => summaryStart(nth) + find('detailsSummary', nth).size - 2;
// inside the body's first block
const bodyStart = (nth = 0) => find('detailsContent', nth).pos + 2;

const caretAt = (pos: number) => editor.commands.setTextSelection(pos);
const press = (key: string) =>
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const type = (text: string) => editor.commands.insertContent(text);
// the block the caret is in, and how far into it
const caret = () => {
  const { $from } = editor.state.selection;
  return `${$from.parent.type.name}:${$from.parentOffset}`;
};

describe('a collapsible section', () => {
  it('starts open from the slash menu, with the caret in its summary', () => {
    load('');
    type('/collapsible');
    runSlashCommand(editor, { from: 1, to: 13 }, 'collapsible');
    expect(editor.getMarkdown()).toBe(section(true, ''));
    expect(caret()).toBe('detailsSummary:0');
  });

  it('is written from the slash menu: summary, ↵, body, ↵ twice, then the line under it', () => {
    load('');
    runSlashCommand(editor, { from: 1, to: 1 }, 'collapsible');
    type('Setup steps');
    press('Enter');
    type('Run npm ci');
    press('Enter');
    press('Enter');
    type('After');
    expect(editor.getMarkdown()).toBe(`${section(true, 'Setup steps', 'Run npm ci')}\n\nAfter`);
  });

  it('wraps the line the menu was opened on as its body', () => {
    load('Existing');
    runSlashCommand(editor, { from: 9, to: 9 }, 'collapsible');
    expect(editor.getMarkdown()).toBe(section(true, '', 'Existing'));
    expect(caret()).toBe('detailsSummary:0');
  });

  describe('↵ in the summary', () => {
    it('opens a closed section and puts the caret on a new first line of its body', () => {
      load(`${section(false, 'Closed', 'Body')}\n\nAfter`);
      caretAt(summaryEnd());
      press('Enter');
      expect(caret()).toBe('paragraph:0');
      type('X');
      expect(editor.getMarkdown()).toBe(`${section(true, 'Closed', 'X', 'Body')}\n\nAfter`);
    });

    it('uses the empty line a body starts with, and never splits the summary', () => {
      load(section(true, 'Summary'));
      caretAt(summaryStart() + 3);
      press('Enter');
      type('X');
      expect(editor.getMarkdown()).toBe(section(true, 'Summary', 'X'));
    });

    it('is undone in one step, closing the section again', () => {
      load(section(false, 'Closed', 'Body'));
      caretAt(summaryEnd());
      press('Enter');
      editor.commands.undo();
      expect(editor.getMarkdown()).toBe(section(false, 'Closed', 'Body'));
      expect(caret()).toBe('detailsSummary:6');
    });

    it('goes into the inner of two nested sections', () => {
      load(section(true, 'Outer', section(false, 'Inner', 'in')));
      caretAt(summaryEnd(1));
      press('Enter');
      type('X');
      expect(editor.getMarkdown()).toBe(section(true, 'Outer', section(true, 'Inner', 'X', 'in')));
    });
  });

  describe('↵ on the empty last line of the body', () => {
    it('leaves the section for a new line under it, taking the empty line out', () => {
      load(`${section(true, 'S', 'Body')}\n\nAfter`);
      caretAt(bodyStart() + 4);
      press('Enter');
      press('Enter');
      type('X');
      expect(editor.getMarkdown()).toBe(`${section(true, 'S', 'Body')}\n\nX\n\nAfter`);
    });

    it('leaves a section whose body is only that line, which stays', () => {
      load(section(true, 'S'));
      caretAt(bodyStart());
      press('Enter');
      type('X');
      expect(editor.getMarkdown()).toBe(`${section(true, 'S')}\n\nX`);
    });

    it('leaves only the inner of two nested sections', () => {
      load(section(true, 'Outer', section(true, 'Inner', 'in')));
      caretAt(bodyStart(1) + 2);
      press('Enter');
      press('Enter');
      type('X');
      expect(editor.getMarkdown()).toBe(section(true, 'Outer', section(true, 'Inner', 'in'), 'X'));
    });

    it('splits a line that is not the last as anywhere else', () => {
      load(section(true, 'S', 'One', 'Two'));
      caretAt(bodyStart() + 3);
      press('Enter');
      press('Enter');
      type('X');
      expect(editor.getMarkdown()).toBe(section(true, 'S', 'One', '', 'X', 'Two'));
    });
  });

  describe('⌫ at the start of the body', () => {
    it('goes back to the end of the summary and keeps the section', () => {
      load(section(true, 'Open', 'Body', 'Second'));
      caretAt(bodyStart());
      press('Backspace');
      expect(caret()).toBe('detailsSummary:4');
      expect(editor.getMarkdown()).toBe(section(true, 'Open', 'Body', 'Second'));
    });

    it('takes an empty first line with it, unless it is the only one', () => {
      load(section(false, 'Open', 'Body'));
      caretAt(summaryEnd());
      press('Enter');
      press('Backspace');
      expect(caret()).toBe('detailsSummary:4');
      expect(editor.getMarkdown()).toBe(section(true, 'Open', 'Body'));

      load(section(true, 'Open'));
      caretAt(bodyStart());
      press('Backspace');
      expect(caret()).toBe('detailsSummary:4');
      expect(editor.getMarkdown()).toBe(section(true, 'Open'));
    });

    it('goes back from a heading too, and leaves a list item to the list', () => {
      load(section(true, 'Open', '## Head'));
      caretAt(bodyStart());
      press('Backspace');
      expect(caret()).toBe('detailsSummary:4');

      load(section(true, 'Open', '- item'));
      caretAt(bodyStart() + 2);
      press('Backspace');
      expect(editor.getMarkdown()).toBe(section(true, 'Open', 'item'));
    });

    it('turns the section back into lines only at the start of the summary', () => {
      load(section(true, 'Open', 'Body'));
      caretAt(summaryStart());
      press('Backspace');
      expect(editor.getMarkdown()).toBe('Open\n\nBody');
    });
  });

  describe('the caret and a closed body', () => {
    it('stays out of a closed section, at the summary end it came from', () => {
      load(`Before\n\n${section(false, 'Closed', 'Body')}\n\nAfter`);
      caretAt(1);
      caretAt(bodyStart() + 1);
      expect(caret()).toBe('detailsSummary:0');
      caretAt(editor.state.doc.content.size - 1);
      caretAt(bodyStart() + 1);
      expect(caret()).toBe('detailsSummary:6');
    });

    it('stays out of an open section inside a closed one', () => {
      load(section(false, 'Outer', section(true, 'Inner', 'in')));
      caretAt(summaryStart());
      caretAt(bodyStart(1));
      expect(caret()).toBe('detailsSummary:0');
      expect(editor.state.selection.from).toBe(summaryStart());
    });

    it('goes into an open section as soon as the note is loaded', () => {
      load(section(true, 'Open', 'Body'));
      caretAt(bodyStart() + 2);
      expect(caret()).toBe('paragraph:2');
    });
  });

  describe('an empty summary', () => {
    const placeholders = () =>
      [...editor.view.dom.querySelectorAll('summary')].map((summary) =>
        summary.classList.contains('is-empty') ? summary.getAttribute('data-placeholder') : null,
      );

    it('shows "Summary" until it has text', () => {
      load(`${section(true, '')}\n\n${section(false, 'Named')}`);
      expect(placeholders()).toEqual(['Summary', null]);
      caretAt(summaryStart());
      type('x');
      expect(placeholders()).toEqual([null, null]);
    });

    it('shows nothing in a note that is only read', () => {
      load(section(true, ''), false);
      expect(placeholders()).toEqual([null]);
    });
  });
});
