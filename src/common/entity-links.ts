/**
 * DevBrain's links to its own tasks, projects, notes and events in markdown: an ordinary link with
 * DevBrain's own scheme, `[Fix login](devbrain://task/tsk_…)`, so a note stays readable in any
 * other markdown app. An event's may name one occurrence of a series (`entityUrl`). The editor draws one as a pill (renderer `extensions/entity-link.ts`); core
 * reads them out of saved markdown to know what mentions what (`core/mentions`). Both read them
 * with `entityLinkTokenizer`, plugged into `marked`, so a link the editor shows as a pill is one
 * core counts, and one in code is neither.
 */

export const ENTITY_URL_PREFIX = 'devbrain://';

/** the item types a link can name */
export const ENTITY_LINK_TYPES = ['task', 'project', 'note', 'event'] as const;
export type EntityLinkType = (typeof ENTITY_LINK_TYPES)[number];

// [label](devbrain://type/id), or for an event [label](devbrain://event/id/start), the label
// without unescaped brackets or line breaks. Groups: the escaped label, the type, the id, the start
// (only an event's is read; another type's link with one is an ordinary link)
const LINK = String.raw`\[((?:\\.|[^\\\]\n])*)\]\(devbrain:\/\/(task|project|note|event)\/([A-Za-z0-9_-]+)(?:\/(\d{8}T\d{6}Z))?\)`;

// a link at the start of the text, and where one may start (the tokenizer's `start`)
const ENTITY_LINK = new RegExp(`^${LINK}`);
const ENTITY_LINK_START = /\[(?:\\.|[^\\\]\n])*\]\(devbrain:\/\//;

/**
 * A link's URL. An event's may name one occurrence of a series by a third segment, its original
 * start in basic ISO form (`devbrain://event/evt_1on1/20260616T143000Z`, as Google names an
 * instance); without one it names the event, a whole series included
 * (docs/calendar/occurrence-links.md, "Mentions").
 */
export function entityUrl(type: EntityLinkType, id: string, originalStart?: Date | null): string {
  const url = `${ENTITY_URL_PREFIX}${type}/${id}`;
  return type === 'event' && originalStart ? `${url}/${formatLinkStart(originalStart)}` : url;
}

/** An original start as a link's third segment: basic ISO form in UTC, to the second. */
export function formatLinkStart(at: Date): string {
  return at
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');
}

/**
 * A link's third segment as the instant it names, or null when it names none: only the form
 * `formatLinkStart` writes, of a real date and time.
 */
export function parseLinkStart(segment: string): Date | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(segment);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  const at = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  // Date.UTC rolls over what is out of range (a 13th month, a 61st second): that names nothing
  return formatLinkStart(at) === segment ? at : null;
}

export function escapeLinkLabel(label: string): string {
  return label.replace(/[\\[\]]/g, (char) => `\\${char}`);
}

function unescapeLinkLabel(label: string): string {
  return label.replace(/\\(.)/g, '$1');
}

/** An entity link as `entityLinkTokenizer` reads it: a `marked` token of type `entityLink`. */
export interface EntityLinkToken {
  type: 'entityLink';
  raw: string;
  label: string;
  entityType: EntityLinkType;
  id: string;
  /** an event link's third segment, as written: one occurrence of a series. Absent for none */
  originalStart?: string;
}

/**
 * The inline tokenizer that reads an entity link, in the shape of a `marked` extension's: the
 * editor's markdown layer plugs it in with its own (`entityLinkMarkdown`), and core with `marked`
 * alone (`core/mentions/extract.ts`).
 */
export const entityLinkTokenizer = {
  name: 'entityLink',
  level: 'inline',
  start: (src: string): number => src.search(ENTITY_LINK_START),
  tokenize(src: string): EntityLinkToken | undefined {
    const match = ENTITY_LINK.exec(src);
    if (!match) return undefined;
    const entityType = match[2] as EntityLinkType;
    const start = match[4];
    // a start on another type's link, or one that names no instant, leaves it an ordinary link
    if (start !== undefined && (entityType !== 'event' || !parseLinkStart(start))) return undefined;
    return {
      type: 'entityLink',
      raw: match[0],
      label: unescapeLinkLabel(match[1]),
      entityType,
      id: match[3],
      ...(start !== undefined && { originalStart: start }),
    };
  },
} as const;
