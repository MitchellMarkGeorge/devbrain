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
 * - A link keeps the form it was written in: `<https://…>` and a bare URL are written back the
 *   same way rather than as `[https://…](https://…)`.
 * - An address made a link as it is typed or pasted is a bare URL too, as GitHub's markdown reads
 *   one: it is written `https://…`, for as long as its text is its address.
 */

type LinkForm = 'inline' | 'angle' | 'bare';

function linkForm(token: { raw?: string; href?: string; text?: string }): LinkForm {
  const raw = token.raw ?? '';
  if (raw.startsWith('<') && raw.endsWith('>')) return 'angle';
  if (!raw.startsWith('[')) return 'bare';
  return 'inline';
}

export const SafeLink = Link.extend({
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
      // How the link is written. Reading a file sets the form it was written in; a link made in
      // the editor has the default, so an address typed or pasted (TipTap's autolink and paste
      // rule make the mark with an href alone) is written bare. `render` writes `[text](url)`
      // whenever the text is not the address, so a link with text of its own is unchanged.
      form: { default: 'bare', rendered: false },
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
    const form: LinkForm = node.attrs?.form ?? 'bare';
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
      (markText === href || `http://${markText}` === href) &&
      readsAsBareUrl(markText, ctx.meta.textAfter ?? '')
    ) {
      return text;
    }
    const target = destination(href);
    return title ? `[${text}](${target} "${title}")` : `[${text}](${target})`;
  },
};

// whether every `(` in `text` is closed, and every `)` closes one
function bracketsPair(text: string): boolean {
  let open = 0;
  for (const character of text) {
    if (character === '(') open += 1;
    else if (character === ')') open -= 1;
    if (open < 0) return false;
  }
  return open === 0;
}

// An address as `[text](…)` holds it: between `<` and `>` when it has a space or a bracket that
// doesn't pair up, which would end it early.
function destination(href: string): string {
  const needsBrackets = /[ \t]/.test(href) || !bracketsPair(href);
  return needsBrackets && !/[<>\n]/.test(href) ? `<${href}>` : href;
}

/**
 * Whether `text`, written as it is with `after` straight after it, reads back as a link to all
 * of it and no more. A bare URL runs to the next space or `<`, and then gives up the punctuation
 * it ends with and a `)` that closes nothing in it (as GitHub reads one). So the text can't hold
 * a space or end with such punctuation, its brackets must pair up, and what follows it before the
 * next space can only be punctuation the URL gives up (`https://… .` or `),`), or a line break
 * (never a backslash, a letter or another inline node: they would be read into the address).
 */
function readsAsBareUrl(text: string, after: string): boolean {
  if (text === '' || /\s/.test(text) || /[?!.,:;*_'"~]$/.test(text)) return false;
  // (pairs of brackets one after another: one inside another is not read to its end)
  if (/[()]/.test(text.replace(/\([^()]*\)/g, ''))) return false;
  return /^[?!.,:;)]*(?:\s|$)/.test(after);
}
