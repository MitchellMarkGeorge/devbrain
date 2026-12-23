import { Mark, markInputRule, type JSONContent } from '@tiptap/core';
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
 * | `<details>` with `<summary>`         | a collapsible section (details.ts)               |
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
