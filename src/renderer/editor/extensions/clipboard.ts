import { Extension, type Editor } from '@tiptap/core';
import { Fragment, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { parseEntityUrl, type EntityLinkType } from '@common/entity-links';

/**
 * Copy and paste in markdown, so notes move between DevBrain, GitHub, VS Code and chat apps intact.
 *
 * - Copy puts the selection's markdown on the clipboard as plain text, beside the HTML that rich
 *   apps read. Inside a code block it copies the code as it is.
 * - Pasting plain text reads it as what it is, in this order:
 *   - an entity link's address alone (`devbrain://task/tsk_…`) is the link, its pill, labelled
 *     with the selected text when it is pasted over some;
 *   - text that looks like markdown is read as markdown: headings, lists, tables, fences, quotes,
 *     links;
 *   - several lines pasted into a list item are an item each, in that list;
 *   - other text is text, as are a paste into a code block and Shift+⌘V.
 * - Pasting from VS Code (which also puts its own HTML on the clipboard) reads a markdown file's
 *   text as markdown, and code from any other file as a code block in its language.
 * - Pasting from a web page or a document keeps TipTap's reading of its HTML.
 * - A pasted or dropped image with no text beside it is refused, and the editor's owner told
 *   (`onImageRefused`): the format has no images yet. One that comes with text or HTML, as a copy
 *   from many apps does, pastes the text.
 */

// lines and spans that only markdown would write; one is enough to read the text as markdown
const MARKDOWN_SIGNS = [
  /^ {0,3}#{1,6}[ \t]+\S/m, // a heading
  /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+\S/m, // a list item
  /^ {0,3}(?:```|~~~)/m, // a code fence
  /^ {0,3}>[ \t]?\S/m, // a quote
  /^ {0,3}\|?.*\|.*\n {0,3}\|?[ \t]*:?-{3,}/m, // a table: a row over its delimiter row
  /\[[^\]\n]+\]\([^)\s]+\)/, // a link
  /(?:\*\*|__)\S[^\n]*?\S?(?:\*\*|__)/, // bold
  /`[^`\n]+`/, // inline code
];

export function looksLikeMarkdown(text: string): boolean {
  return MARKDOWN_SIGNS.some((sign) => sign.test(text));
}

// the markdown as a slice that pastes like copied content: open at both ends, so a single line
// joins the paragraph it lands in
function markdownSlice(editor: Editor, text: string): Slice | null {
  const json = editor.markdownToContent(text);
  if (!json.content?.length) return null;
  const doc = editor.schema.nodeFromJSON(json);
  return Slice.maxOpen(doc.content);
}

// VS Code's own clipboard entry: the language of the file the text came from
function vscodeLanguage(event: ClipboardEvent): string | null {
  const data = event.clipboardData?.getData('vscode-editor-data');
  if (!data) return null;
  try {
    const mode = (JSON.parse(data) as { mode?: unknown }).mode;
    return typeof mode === 'string' && mode ? mode : null;
  } catch {
    return null;
  }
}

// what clipboardTextParser returns to leave the text to ProseMirror's own reading
const READ_AS_TEXT = undefined as unknown as Slice;

const inCode = (view: EditorView) => Boolean(view.state.selection.$from.parent.type.spec.code);

function codeBlockSlice(editor: Editor, text: string, language: string): Slice {
  const block: ProseMirrorNode = editor.schema.nodes.codeBlock.create(
    { language: language === 'plaintext' ? null : language },
    text ? editor.schema.text(text) : undefined,
  );
  return new Slice(Fragment.from(block), 0, 0);
}

// what a pill made from an address alone is labelled, until its entity is found: the pill shows
// the title then, and the label is what the markdown says elsewhere
const ADDRESS_LABELS: Record<EntityLinkType, string> = {
  task: 'Task',
  project: 'Project',
  note: 'Note',
  event: 'Event',
};

// An entity link's address pasted alone, as the link: over selected text it takes the text as
// its label, as a pasted URL links the text it is pasted over.
function entityAddressSlice(view: EditorView, text: string): Slice | null {
  const link = parseEntityUrl(text.trim());
  const type = view.state.schema.nodes.entityLink;
  if (!link || !type) return null;
  const { from, to, $from, $to } = view.state.selection;
  const selected = $from.sameParent($to) ? view.state.doc.textBetween(from, to, ' ').trim() : '';
  const node = type.create({
    type: link.type,
    id: link.id,
    label: selected || ADDRESS_LABELS[link.type],
    ...(link.originalStart !== undefined && { originalStart: link.originalStart }),
  });
  return new Slice(Fragment.from(node), 0, 0);
}

// Several lines pasted into a list item, as an item each in the list the caret is in (a to-do
// item's are unchecked). Open at both ends, as copied items are: the first line joins the item at
// the caret, and what followed the caret ends the last.
function listLinesSlice(view: EditorView, text: string): Slice | null {
  const { $from } = view.state.selection;
  if ($from.depth < 2 || $from.parent.type.name !== 'paragraph') return null;
  const item = $from.node(-1);
  if (item.type.name !== 'listItem' && item.type.name !== 'taskItem') return null;
  const lines = text
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  const { schema } = view.state;
  const items = lines.map((line) =>
    item.type.create(null, schema.nodes.paragraph.create(null, schema.text(line))),
  );
  return new Slice(Fragment.from($from.node(-2).type.create(null, items)), 3, 3);
}

// A code block alone, read from plain text (one markdown fence):
// ProseMirror opens what a text parser gives, which would pour the code into the paragraph at
// the caret.
function loneCodeBlock(slice: Slice): Slice | null {
  const block = slice.content.childCount === 1 ? slice.content.firstChild : null;
  if (block?.type.name !== 'codeBlock' || slice.openStart === 0) return null;
  return new Slice(slice.content, 0, 0);
}

// what a paste or a drop carries: image files, and whether any text comes with them
function carriesOnlyImages(data: DataTransfer | null): boolean {
  if (!data) return false;
  const images = Array.from(data.files).some((file) => file.type.startsWith('image/'));
  if (!images || data.getData('text/plain').trim()) return false;
  const html = data.getData('text/html');
  if (!html) return true;
  // HTML beside the image is often only its <img>, which the editor reads nothing from
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  return !body.textContent?.trim();
}

export interface MarkdownClipboardOptions {
  // an image was pasted or dropped with no text beside it, and left out: the format has no images
  // yet. RichTextEditor says so in a toast.
  onImageRefused?: () => void;
}

export const MarkdownClipboard = Extension.create<MarkdownClipboardOptions>({
  name: 'markdownClipboard',
  // ahead of TipTap's own clipboard text serializer, which writes plain text
  priority: 1000,

  addOptions() {
    return { onImageRefused: undefined };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const refuseImage = () => this.options.onImageRefused?.();
    return [
      new Plugin({
        key: new PluginKey('markdownClipboard'),
        props: {
          clipboardTextSerializer(slice, view) {
            const { $from, $to } = view.state.selection;
            if ($from.parent.type.spec.code && $from.sameParent($to)) {
              return slice.content.textBetween(0, slice.content.size, '\n');
            }
            return editor.contentToMarkdown(slice.content.toJSON() ?? []);
          },

          // plain text with no HTML beside it (ProseMirror reads the HTML otherwise)
          clipboardTextParser(text, _context, plain, view) {
            // Shift+⌘V, and text pasted into code, stay text
            if (plain || inCode(view)) return READ_AS_TEXT;
            const address = entityAddressSlice(view, text);
            if (address) return address;
            if (looksLikeMarkdown(text)) return markdownSlice(editor, text) ?? READ_AS_TEXT;
            return listLinesSlice(view, text) ?? READ_AS_TEXT;
          },

          handlePaste(view, event, pasted) {
            if (carriesOnlyImages(event.clipboardData)) {
              refuseImage();
              return true;
            }
            // read from plain text by clipboardTextParser (HTML is ProseMirror's to place)
            const block = event.clipboardData?.getData('text/html') ? null : loneCodeBlock(pasted);
            if (block && !inCode(view)) {
              view.dispatch(view.state.tr.replaceSelection(block).scrollIntoView());
              return true;
            }
            const language = vscodeLanguage(event);
            const text = event.clipboardData?.getData('text/plain') ?? '';
            if (!language || !text || inCode(view)) return false;
            // a few words of code stay text in the line (TipTap's code block would make any
            // VS Code paste a block, so the text is inserted here)
            if (language !== 'markdown' && !text.includes('\n')) {
              view.dispatch(view.state.tr.insertText(text).scrollIntoView());
              return true;
            }
            const slice =
              language === 'markdown'
                ? markdownSlice(editor, text)
                : codeBlockSlice(editor, text.replace(/\n$/, ''), language);
            if (!slice) return false;
            view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
            return true;
          },

          // a dropped image file, which would otherwise do nothing (or open in the window);
          // heard before ProseMirror looks for where it was dropped
          handleDOMEvents: {
            drop(_view, event) {
              if (!carriesOnlyImages(event.dataTransfer)) return false;
              event.preventDefault();
              refuseImage();
              return true;
            },
          },
        },
      }),
    ];
  },
});
