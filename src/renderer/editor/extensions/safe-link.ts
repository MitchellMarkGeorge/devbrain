import { InputRule } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import { safeExternalUrl } from '@common/safe-url';
import type { MarkdownRule } from '../markdown/types';

/**
 * TipTap's Link with DevBrain's rules (docs/security/untrusted-content.md):
 *
 * - The element only gets an href when safeExternalUrl accepts it, and a click never navigates
 *   the window: the editor's click handler passes a safe URL to the host's onOpenUrl. A refused
 *   target stays in the markdown (so saving loses nothing) but draws as plain text.
 * - Only http and https text is autolinked as you type or paste.
 * - Typing a markdown link, `[text](address)`, makes the text a link when the `)` is typed, as
 *   `**bold**` makes bold: with an address `linkHref` takes. Otherwise it stays as typed.
 * - A link keeps the form it was written in: `<https://…>` and a bare URL are written back the
 *   same way rather than as `[https://…](https://…)`.
 */

type LinkForm = 'inline' | 'angle' | 'bare';

function linkForm(token: { raw?: string; href?: string; text?: string }): LinkForm {
  const raw = token.raw ?? '';
  if (raw.startsWith('<') && raw.endsWith('>')) return 'angle';
  if (!raw.startsWith('[')) return 'bare';
  return 'inline';
}

// a link as typed: a bare address ("example.com") is taken as https; null when it can't be opened
export function linkHref(typed: string): string | null {
  const value = typed.trim();
  if (!value) return null;
  return safeExternalUrl(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
}

// `[text](address)` up to the caret, the `)` being typed; not an image's `![alt](src)`
const TYPED_LINK = /(?<!!)\[([^[\]\n]+)\]\(([^()\s]+)\)$/;

export const SafeLink = Link.extend({
  addInputRules() {
    return [
      new InputRule({
        find: TYPED_LINK,
        handler: ({ state, range, match }) => {
          const href = linkHref(match[2]);
          // null: the text stays as typed
          if (!href) return null;
          // the `[` at range.from, then the text, then `](address`; the `)` isn't in the text yet
          const textEnd = range.from + 1 + match[1].length;
          state.tr
            .delete(textEnd, range.to)
            .delete(range.from, range.from + 1)
            .addMark(range.from, textEnd - 1, this.type.create({ href }))
            // what is typed next is not part of the link
            .removeStoredMark(this.type);
        },
      }),
    ];
  },

  addOptions() {
    return {
      ...this.parent!(),
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      shouldAutoLink: (url: string) => safeExternalUrl(url) !== null,
      HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: null, class: null },
    };
  },

  addAttributes() {
    return {
      ...this.parent!(),
      form: { default: 'inline', rendered: false },
    };
  },

  renderHTML({ HTMLAttributes }) {
    const { href, ...rest } = HTMLAttributes as { href?: string };
    const safe = safeExternalUrl(href);
    return safe ? ['a', { ...rest, href: safe }, 0] : ['span', { 'data-unsafe-link': '' }, 0];
  },
});

// read from marked's link token, and written in the form it was read in (markdown/rules.ts)
export const safeLinkMarkdown: MarkdownRule = {
  name: 'link',

  parse(token, helpers) {
    return helpers.applyMark('link', helpers.parseInline(token.tokens || []), {
      href: token.href,
      title: token.title || null,
      form: linkForm(token),
    });
  },

  render(node, helpers, ctx) {
    const href: string = node.attrs?.href ?? '';
    const title: string = node.attrs?.title ?? '';
    const form: LinkForm = node.attrs?.form ?? 'inline';
    // a mark renders around a placeholder for its text; the text itself is in meta.markText
    const text = helpers.renderChildren(node);
    const markText: string | undefined = ctx.meta.markText;
    // only while the text is still the URL and has nothing the serializer would escape; an edited
    // text needs the [text](url) form
    const plain = markText !== undefined && !/[\\`*_[\]~&<>]/.test(markText);
    if (!title && plain && form === 'angle' && markText === href) return `<${text}>`;
    if (
      !title &&
      plain &&
      form === 'bare' &&
      (markText === href || `http://${markText}` === href)
    ) {
      return text;
    }
    return title ? `[${text}](${href} "${title}")` : `[${text}](${href})`;
  },
};
