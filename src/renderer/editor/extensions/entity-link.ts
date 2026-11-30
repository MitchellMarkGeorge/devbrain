import { mergeAttributes, Node } from '@tiptap/core';
import {
  entityLinkTokenizer,
  entityUrl,
  escapeLinkLabel,
  parseLinkStart,
} from '@common/entity-links';
import type { MarkdownRule } from '../markdown/types';
import { EDITOR_ENTITY_TYPES, type EditorEntityType } from '../types';

/**
 * A link to a task, project, note or event, drawn as an EntityPill.
 *
 * In markdown it is an ordinary link with DevBrain's own scheme, `[Fix login](devbrain://task/tsk_…)`,
 * so a note stays readable in any other markdown app. An event's may name one occurrence of a
 * series by a third segment, `devbrain://event/evt_1on1/20260616T143000Z`, held as `originalStart`
 * (the segment as written; null names the event, a whole series included). The label is the title when the link was
 * made; the pill shows the current title when the host can resolve it, and the label otherwise.
 * These links are resolved in the app and never reach openUrl (docs/security/untrusted-content.md).
 */

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    entityLink: {
      insertEntityLink: (attrs: {
        type: EditorEntityType;
        id: string;
        label: string;
        // an event's occurrence: its original start, as a link's third segment (formatLinkStart)
        originalStart?: string | null;
      }) => ReturnType;
    };
  }
}

export const EntityLink = Node.create({
  name: 'entityLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      type: { default: 'task' },
      id: { default: '' },
      label: { default: '' },
      originalStart: { default: null },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-entity-type]',
        getAttrs: (element) => {
          const type = element.getAttribute('data-entity-type') as EditorEntityType;
          if (!EDITOR_ENTITY_TYPES.includes(type)) return false;
          return {
            type,
            id: element.getAttribute('data-entity-id') ?? '',
            label: element.textContent ?? '',
            originalStart: readStart(element.getAttribute('data-original-start')),
          };
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-entity-type': node.attrs.type,
        'data-entity-id': node.attrs.id,
        'data-original-start': node.attrs.originalStart ?? undefined,
      }),
      node.attrs.label,
    ];
  },

  renderText({ node }) {
    return node.attrs.label;
  },

  addCommands() {
    return {
      insertEntityLink:
        (attrs) =>
        ({ chain }) =>
          chain()
            .insertContent([
              { type: this.name, attrs },
              { type: 'text', text: ' ' },
            ])
            .run(),
    };
  },
});

// read and written in markdown (markdown/rules.ts)
export const entityLinkMarkdown: MarkdownRule = {
  name: 'entityLink',

  // the tokenizer core reads mentions with too (@common/entity-links)
  tokenizer: entityLinkTokenizer,

  parse(token) {
    return {
      type: 'entityLink',
      attrs: {
        type: token.entityType,
        id: token.id,
        label: token.label,
        // left out for none, so the node is as it was before links named an occurrence
        ...(token.originalStart !== undefined && { originalStart: token.originalStart }),
      },
    };
  },

  render(node) {
    const { type, id, label, originalStart } = node.attrs ?? {};
    const start = typeof originalStart === 'string' ? parseLinkStart(originalStart) : null;
    return `[${escapeLinkLabel(label ?? '')}](${entityUrl(type, id, start)})`;
  },
};

// a pasted pill's start, kept only when it names an instant
function readStart(value: string | null): string | null {
  return value !== null && parseLinkStart(value) ? value : null;
}
