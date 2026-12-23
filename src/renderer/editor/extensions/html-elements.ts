import { Mark, markInputRule, type Editor, type JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Details, DetailsSummary } from '@tiptap/extension-details';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Underline from '@tiptap/extension-underline';
import { kbdVariants } from '@renderer/components/ui/Kbd';
import type { MarkdownRule, MarkdownToken, MarkdownTokenizer } from '../markdown/types';

/**
 * The HTML tags DevBrain notes support, for what GitHub-flavoured markdown has no syntax for. Each
 * is written exactly as GitHub reads it, so a note renders the same on GitHub, and each is a real
 * element in the editor with no attributes taken from the text. Every other tag stays text (see
 * raw-html.ts).
 *
 * | Tag                                  | Element                         |
 * | ------------------------------------ | ------------------------------- |
 * | `<u>`                                | underline (⌘U)                  |
 * | `<kbd>`                              | a key (⌘⇧K)                     |
 * | `<sub>`, `<sup>`                     | subscript (⌘,), superscript (⌘.) |
 * | `<br>`                               | a line break (in table cells)   |
 * | `<details>` with `<summary>`         | a collapsible section; the summary is plain text |
 *
 * Typing a tag pair, such as `<kbd>K</kbd>`, applies the formatting too.
 */

export const INLINE_TAGS = ['u', 'kbd', 'sub', 'sup'] as const;
type InlineTag = (typeof INLINE_TAGS)[number];

/**
 * A tokenizer for `<tag>…</tag>` on one line, the content parsed as markdown. A closing tag inside
 * a code span does not count, and an unclosed tag is left to raw-html.ts.
 */
function inlineTagTokenizer(name: string, tag: InlineTag): MarkdownTokenizer {
  const open = `<${tag}>`;
  return {
    name,
    level: 'inline',
    start: (src) => src.toLowerCase().indexOf(open),
    tokenize(src, _tokens, lexer) {
      if (!src.toLowerCase().startsWith(open)) return undefined;
      const end = findClosingTag(src, tag, open.length);
      if (end === null) return undefined;
      const text = src.slice(open.length, end.index);
      if (!text) return undefined;
      return {
        type: name,
        raw: src.slice(0, end.index + end.length),
        text,
        tokens: lexer.inlineTokens(text),
      };
    },
  };
}

// where `</tag>` closes the tag opened before `from`: outside code spans, on the same line
export function findClosingTag(
  src: string,
  tag: string,
  from: number,
): { index: number; length: number } | null {
  const delimiters = new RegExp(`\\\\[\\s\\S]|\`+|\\n|</${tag}\\s*>`, 'gi');
  delimiters.lastIndex = from;
  let match = delimiters.exec(src);
  while (match) {
    if (match[0] === '\n') return null;
    if (match[0].startsWith('`')) {
      const span = new RegExp(`^${match[0]}[^\`][\\s\\S]*?[^\`]?${match[0]}(?!\`)`).exec(
        src.slice(match.index),
      );
      if (span) delimiters.lastIndex = match.index + span[0].length;
    } else if (match[0].startsWith('</')) {
      return { index: match.index, length: match[0].length };
    }
    match = delimiters.exec(src);
  }
  return null;
}

// `<tag>…</tag>` as a mark; the tokenizer is the one given, or inlineTagTokenizer's
function tagMarkdown(name: string, tag: InlineTag, tokenizer?: MarkdownTokenizer): MarkdownRule {
  return {
    name,
    tokenizer: tokenizer ?? inlineTagTokenizer(name, tag),
    parse: (token: MarkdownToken, helpers) =>
      helpers.applyMark(name, helpers.parseInline(token.tokens ?? [])),
    render: (node: JSONContent, helpers) => `<${tag}>${helpers.renderChildren(node)}</${tag}>`,
    // when marks overlap, the serializer reopens this one with its tag
    htmlReopen: { open: `<${tag}>`, close: `</${tag}>` },
  };
}

/**
 * `<u>`'s tokenizer, the one TipTap's Underline has, kept so notes read as they did: it would read
 * a `</u>` on a later line, unlike the other tags', but raw-html.ts takes a `<u>` that isn't closed
 * on its own line first, so in practice it reads the same lines.
 */
const underlineTokenizer: MarkdownTokenizer = {
  name: 'underline',
  level: 'inline',
  start: (src) => src.toLowerCase().indexOf('<u>'),
  tokenize(src, _tokens, lexer) {
    if (!/^<u>/i.test(src)) return undefined;
    const delimiters = /\\[\s\S]|`+|<\/u>/gi;
    delimiters.lastIndex = 3;
    let match = delimiters.exec(src);
    while (match) {
      if (match[0].startsWith('`')) {
        const codeSpan = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/.exec(src.slice(match.index));
        if (codeSpan) delimiters.lastIndex = match.index + codeSpan[0].length;
      } else if (!match[0].startsWith('\\')) {
        const text = src.slice(3, match.index);
        if (!text) return undefined;
        return {
          type: 'underline',
          raw: src.slice(0, delimiters.lastIndex),
          text,
          tokens: lexer.inlineTokens(text),
        };
      }
      match = delimiters.exec(src);
    }
    return undefined;
  },
};

export const underlineMarkdown = tagMarkdown('underline', 'u', underlineTokenizer);
export const kbdMarkdown = tagMarkdown('kbd', 'kbd');
export const subscriptMarkdown = tagMarkdown('subscript', 'sub');
export const superscriptMarkdown = tagMarkdown('superscript', 'sup');

// typing `<tag>text</tag>` after a space or at the start of a line applies the mark
function tagInputRule(tag: InlineTag) {
  return new RegExp(`(?:^|\\s)(<${tag}>([^<]+)</${tag}>)$`, 'i');
}

export const DocumentUnderline = Underline.extend({
  addInputRules() {
    return [markInputRule({ find: tagInputRule('u'), type: this.type })];
  },
});

export const Kbd = Mark.create({
  name: 'kbd',
  // a key holds only its own text
  excludes: '_',
  code: true,

  parseHTML() {
    return [{ tag: 'kbd' }];
  },

  // drawn as the design system's Kbd
  renderHTML() {
    return ['kbd', { class: kbdVariants() }, 0];
  },

  addInputRules() {
    return [markInputRule({ find: tagInputRule('kbd'), type: this.type })];
  },

  addKeyboardShortcuts() {
    return { 'Mod-Shift-k': () => this.editor.commands.toggleMark(this.name) };
  },
});

export const DocumentSubscript = Subscript.extend({
  addInputRules() {
    return [markInputRule({ find: tagInputRule('sub'), type: this.type })];
  },
});

export const DocumentSuperscript = Superscript.extend({
  addInputRules() {
    return [markInputRule({ find: tagInputRule('sup'), type: this.type })];
  },
});

// `<br>` and `<br/>` read as a hard break; a hard break is written `<br>` only in a table cell,
// where a cell must stay on one line, and as GFM's two trailing spaces elsewhere
export const htmlBreakMarkdown: MarkdownRule = {
  name: 'htmlBreak',
  tokenizer: {
    name: 'htmlBreak',
    level: 'inline',
    start: (src) => src.search(/<br\s*\/?>/i),
    tokenize(src) {
      const match = /^<br\s*\/?>/i.exec(src);
      return match ? { type: 'br', raw: match[0] } : undefined;
    },
  },
};

/**
 * A collapsible section, written as GitHub reads it:
 *
 *   <details>
 *   <summary>Title</summary>
 *
 *   Any markdown.
 *
 *   </details>
 *
 * `<details open>` keeps it open. The blank lines are what lets GitHub read the body as markdown.
 */
const DETAILS_OPEN = /^<details(\s+open(?:=(?:""|''|"open"|'open'))?)?\s*>/i;
const SUMMARY = /^\s*<summary>([\s\S]*?)<\/summary>[ \t]*\n?/i;

// GitHub shows a summary's text as it is, markdown and all, so the summary is plain text: written
// with only what HTML needs escaped, and read back the same way
function encodeSummary(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

function decodeSummary(html: string): string {
  return html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

// a summary is one line of plain text: no formatting, no line breaks
export const DocumentDetailsSummary = DetailsSummary.extend({ marks: '' });

// the end of the `<details>` that opens `src`, past nested sections and code fences
function findDetailsEnd(src: string): { bodyEnd: number; end: number } | null {
  const pattern = /^ {0,3}(```|~~~)|<details[\s>]|<\/details\s*>/gim;
  let depth = 0;
  let fence: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(src))) {
    const found = match[0];
    if (match[1]) {
      if (!fence) fence = match[1];
      else if (fence === match[1]) fence = null;
      continue;
    }
    if (fence) continue;
    if (found.toLowerCase().startsWith('<details')) {
      depth += 1;
    } else if (--depth === 0) {
      // the rest of the closing tag's line belongs to it
      const lineEnd = /^[ \t]*(?:\n|$)/.exec(src.slice(match.index + found.length));
      if (!lineEnd) return null;
      return { bodyEnd: match.index, end: match.index + found.length + lineEnd[0].length };
    }
  }
  return null;
}

// shown in a summary with no text yet
const SUMMARY_PLACEHOLDER = 'Summary';

// the summary the caret is in, and its section
function summaryAt($pos: ResolvedPos) {
  if ($pos.parent.type.name !== 'detailsSummary') return null;
  // the body follows the summary
  return { sectionPos: $pos.before(-1), section: $pos.node(-1), bodyPos: $pos.after() };
}

// the empty paragraph the caret is in, when a section's body holds it directly
function emptyBodyParagraphAt($pos: ResolvedPos) {
  const body = $pos.depth > 1 ? $pos.node(-1) : null;
  if (body?.type.name !== 'detailsContent') return null;
  if ($pos.parent.type.name !== 'paragraph' || $pos.parent.childCount > 0) return null;
  return { body, index: $pos.index(-1), pos: $pos.before(), sectionEnd: $pos.after(-2) };
}

// ↵ in a summary goes to the body: it opens a closed section and puts the caret on an empty first
// line, a new one unless the body starts with one. It never splits the summary.
function enterBody(editor: Editor): boolean {
  const { state, view } = editor;
  const at = summaryAt(state.selection.$head);
  if (!at) return false;
  const tr = state.tr;
  if (!at.section.attrs.open) tr.setNodeMarkup(at.sectionPos, undefined, { open: true });
  const first = state.doc.nodeAt(at.bodyPos)?.firstChild;
  if (first?.type.name !== 'paragraph' || first.childCount > 0) {
    tr.insert(at.bodyPos + 1, state.schema.nodes.paragraph.create());
  }
  tr.setSelection(TextSelection.create(tr.doc, at.bodyPos + 2));
  view.dispatch(tr.scrollIntoView());
  return true;
}

// ↵ on the body's empty last line leaves the section for a new line under it. The line is taken
// out of the body unless it is the body's only one, which a section always has.
function leaveBody(editor: Editor): boolean {
  const { state, view } = editor;
  if (!state.selection.empty) return false;
  const at = emptyBodyParagraphAt(state.selection.$from);
  if (!at || at.index !== at.body.childCount - 1) return false;
  const tr = state.tr.insert(at.sectionEnd, state.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, at.sectionEnd + 1));
  if (at.body.childCount > 1) tr.delete(at.pos, at.pos + 2);
  view.dispatch(tr.scrollIntoView());
  return true;
}

// ⌫ at the start of the body's first line goes back to the end of the summary, taking the line
// with it when it is empty and not the body's only one. The section is never taken apart from
// its body: ⌫ at the start of the summary does that.
function backToSummary(editor: Editor): boolean {
  const { state, view } = editor;
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset > 0 || $from.depth < 2) return false;
  if ($from.node(-1).type.name !== 'detailsContent' || $from.index(-1) > 0) return false;
  if (!$from.parent.isTextblock) return false;
  const tr = state.tr;
  const line = emptyBodyParagraphAt($from);
  if (line && line.body.childCount > 1) tr.delete(line.pos, line.pos + 2);
  // the body's first line starts two past the summary's end: its own opening and the body's
  tr.setSelection(TextSelection.create(tr.doc, $from.before() - 2));
  view.dispatch(tr.scrollIntoView());
  return true;
}

// the closed section furthest out whose body holds the position, with where that section starts
function closedSectionAround($pos: ResolvedPos): { pos: number; node: ProseMirrorNode } | null {
  for (let depth = 1; depth < $pos.depth; depth += 1) {
    const node = $pos.node(depth);
    const inBody = $pos.node(depth + 1).type.name === 'detailsContent';
    if (node.type.name === 'details' && !node.attrs.open && inBody) {
      return { pos: $pos.before(depth), node };
    }
  }
  return null;
}

/**
 * Keeps the caret out of a closed section's body, moving it to the summary's nearer end. Tiptap's
 * own plugin for this asks the page whether the body is shown, which is a step behind the note:
 * the page is drawn after a transaction, so a caret put in a body as it opens was sent back, and
 * an open section is drawn closed for a moment when a note is shown. The note's `open` is what
 * says whether a body can hold the caret.
 */
const closedSections = new Plugin({
  key: new PluginKey('detailsSelection'),
  appendTransaction(transactions, oldState, newState) {
    if (!transactions.some((transaction) => transaction.selectionSet)) return null;
    if (!oldState.selection.empty || !newState.selection.empty) return null;
    const closed = closedSectionAround(newState.selection.$from);
    if (!closed) return null;
    const summary = closed.node.firstChild;
    if (!summary) return null;
    const forward = oldState.selection.from < newState.selection.from;
    const pos = closed.pos + 2 + (forward ? 0 : summary.content.size);
    return newState.tr.setSelection(TextSelection.create(newState.doc, pos));
  },
});

// an empty summary's placeholder, drawn as the editor's other placeholders are
function summaryPlaceholders(editor: Editor): Plugin {
  return new Plugin({
    key: new PluginKey('detailsSummaryPlaceholder'),
    props: {
      decorations(state: EditorState) {
        if (!editor.isEditable) return null;
        const decorations: Decoration[] = [];
        state.doc.descendants((node, pos) => {
          if (node.type.name === 'detailsSummary' && node.childCount === 0) {
            decorations.push(
              Decoration.node(pos, pos + node.nodeSize, {
                class: 'is-empty',
                'data-placeholder': SUMMARY_PLACEHOLDER,
              }),
            );
          }
          // a summary is only ever in a section, which is a block
          return !node.isTextblock;
        });
        return DecorationSet.create(state.doc, decorations);
      },
    },
  });
}

/**
 * Tiptap's section, kept open or closed in the note (`persist`). Its body folds with a transition
 * (EditorContent's stylesheet) only once its chevron has been pressed, which the node view marks
 * with `data-folds`: Tiptap opens an open section a moment after drawing it closed, and that
 * must not play as a fold each time a note is shown.
 *
 * Writing in one: a new section starts open with the caret in its summary; ↵ there goes to the
 * body (`enterBody`); ↵ on the body's empty last line leaves the section (`leaveBody`); ⌫ at the
 * body's start goes back to the summary (`backToSummary`). The arrow keys past a closed section
 * are Tiptap's.
 */
export const DocumentDetails = Details.extend({
  // before the keys of the blocks a body holds, and Tiptap's own ↵ for a body
  priority: 150,

  addCommands() {
    const parent = this.parent?.();
    return {
      ...parent,
      // a new section is open, so its body can be written
      setDetails: () => (props) => {
        if (!parent?.setDetails?.()(props)) return false;
        const at = summaryAt(props.tr.selection.$from);
        if (at) props.tr.setNodeMarkup(at.sectionPos, undefined, { open: true });
        return true;
      },
    };
  },

  addKeyboardShortcuts() {
    const parent = this.parent?.() ?? {};
    return {
      ...parent,
      Enter: ({ editor }) => enterBody(editor) || leaveBody(editor),
      Backspace: (props) => backToSummary(props.editor) || (parent.Backspace?.(props) ?? false),
    };
  },

  addProseMirrorPlugins() {
    return [closedSections, summaryPlaceholders(this.editor)];
  },

  addNodeView() {
    const render = this.parent?.();
    if (!render) return null;
    return (props) => {
      const view = render(props);
      const dom = view.dom;
      if (dom instanceof HTMLElement) {
        // capture: before the chevron's own listener shows or hides the body
        dom.addEventListener(
          'click',
          (event) => {
            if (event.target === dom.querySelector(':scope > button')) dom.dataset.folds = '';
          },
          { capture: true },
        );
      }
      return view;
    };
  },
}).configure({ persist: true });

// where the line ends and blank lines that start at `from` end
function endOfBlankLines(src: string, from: number): number {
  const blank = /(?:[^\S\n]*\n)*/y;
  blank.lastIndex = from;
  blank.exec(src);
  return Math.max(from, blank.lastIndex);
}

export const detailsMarkdown: MarkdownRule = {
  name: 'details',

  tokenizer: {
    name: 'details',
    level: 'block',
    start: (src) => src.search(/<details[\s>]/i),
    tokenize(src, _tokens, lexer) {
      const open = DETAILS_OPEN.exec(src);
      if (!open) return undefined;
      const bounds = findDetailsEnd(src);
      if (!bounds) return undefined;
      let body = src.slice(open[0].length, bounds.bodyEnd);
      const summary = SUMMARY.exec(body);
      if (summary) body = body.slice(summary[0].length);
      return {
        type: 'details',
        // with its line's end and the blank lines after it, as `marked`'s own blocks have them
        raw: src.slice(0, endOfBlankLines(src, bounds.end)),
        open: Boolean(open[1]),
        summary: summary ? decodeSummary(summary[1].trim()) : '',
        tokens: lexer.blockTokens(body.trim()),
      };
    },
  },

  parse(token, helpers) {
    const summary = token.summary ? [{ type: 'text', text: token.summary }] : [];
    const body = helpers.parseChildren(token.tokens ?? []);
    return {
      type: 'details',
      attrs: { open: token.open },
      content: [
        { type: 'detailsSummary', content: summary },
        { type: 'detailsContent', content: body.length ? body : [{ type: 'paragraph' }] },
      ],
    };
  },

  render(node, helpers) {
    const [summary, content] = node.content ?? [];
    const title = encodeSummary(
      (summary?.content ?? []).map((child: JSONContent) => child.text ?? '').join(''),
    );
    const body = content?.content ? helpers.renderChildren(content.content, '\n\n').trim() : '';
    const openTag = node.attrs?.open ? '<details open>' : '<details>';
    return [
      openTag,
      `<summary>${title}</summary>`,
      '',
      ...(body ? [body, ''] : []),
      '</details>',
    ].join('\n');
  },
};
