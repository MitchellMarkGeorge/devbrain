import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Editor } from '@tiptap/core';
import { RichTextEditor, type RichTextEditorProps } from '@renderer/editor/RichTextEditor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let editor: Editor;

function render(props: Partial<RichTextEditorProps>) {
  act(() => {
    root.render(
      createElement(RichTextEditor, {
        initialValue: '',
        label: 'Note',
        onReady: (instance: Editor) => (editor = instance),
        ...props,
      }),
    );
  });
}

// jsdom has no clipboard: the one the editor writes to
function useClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

// each empty block's hint, as the editor marks it: "H2:Heading 2"
const hints = () =>
  [...container.querySelectorAll('.ProseMirror [data-placeholder]')].map(
    (block) => `${block.tagName}:${block.getAttribute('data-placeholder') ?? ''}`,
  );

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe("RichTextEditor's placeholders", () => {
  it("shows the editor's hint in an empty paragraph", () => {
    render({ placeholder: 'Add a description…' });
    expect(hints()).toEqual(['P:Add a description…']);
  });

  it('says which heading an empty heading is, not the paragraph’s hint', () => {
    render({});
    for (const level of [1, 2, 3] as const) {
      act(() => void editor.commands.setHeading({ level }));
      expect(hints()).toEqual([`H${level}:Heading ${level}`]);
    }
    act(() => void editor.commands.setParagraph());
    expect(hints()).toEqual(['P:Start writing, or press / for commands…']);
  });

  it('shows one in the caret’s block only, and none in a list item', () => {
    render({ initialValue: '## \n\ntext' });
    act(() => void editor.commands.focus('end'));
    expect(hints()).toEqual([]);
    act(() => void editor.commands.focus('start'));
    expect(hints()).toEqual(['H2:Heading 2']);
    act(() => void editor.commands.setContent('- one\n- ', { contentType: 'markdown' }));
    act(() => void editor.commands.focus('end'));
    expect(hints()).toEqual([]);
  });
});

describe("RichTextEditor's text size", () => {
  it('is the default unless the page asks for the reading size', () => {
    render({});
    const box = () => container.querySelector('[class*="content"]')!;
    expect(box().className).not.toContain('reading');
    render({ size: 'reading' });
    expect(box().className).toContain('reading');
  });
});

describe("RichTextEditor's code blocks", () => {
  const CODE = '```ts\nconst a = 1;\nconst b = 2;\n```';
  const copyButton = () =>
    [...container.querySelectorAll('button')].find((button) =>
      /^Cop(y|ied)$/.test(button.textContent ?? ''),
    )!;

  it('copies the code as it is, says so for a moment, in a read-only text too', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    useClipboard(writeText);
    render({ initialValue: CODE, editable: false });
    await act(async () => {});
    expect(copyButton().textContent).toBe('Copy');
    vi.useFakeTimers();
    try {
      await act(async () => {
        copyButton().click();
        await Promise.resolve();
      });
      expect(writeText).toHaveBeenCalledWith('const a = 1;\nconst b = 2;');
      expect(copyButton().textContent).toBe('Copied');
      act(() => void vi.advanceTimersByTime(1500));
      expect(copyButton().textContent).toBe('Copy');
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays "Copy" when the clipboard refuses', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() =>
      Promise.reject(new Error('denied')),
    );
    useClipboard(writeText);
    render({ initialValue: CODE });
    await act(async () => {});
    await act(async () => {
      copyButton().click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalled();
    expect(copyButton().textContent).toBe('Copy');
  });
});
