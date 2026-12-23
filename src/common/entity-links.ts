import { DateTime } from 'luxon';
import { isDateString } from './dates';
import { isDayStart } from './original-starts';
import type { OriginalStart } from './types';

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

// devbrain://type/id, or for an event devbrain://event/id/start. Groups: the type, the id, the
// start (only an event's is read; another type's link with one is an ordinary link)
const ENTITY_URL_PATTERN = String.raw`devbrain:\/\/(task|project|note|event)\/([A-Za-z0-9_-]+)(?:\/(\d{8}(?:T\d{6}Z)?))?`;

// [label](url), the label without unescaped brackets or line breaks. Groups: the escaped label,
// then the URL's
const LINK = String.raw`\[((?:\\.|[^\\\]\n])*)\]\(${ENTITY_URL_PATTERN}\)`;

const ENTITY_URL = new RegExp(`^${ENTITY_URL_PATTERN}$`);

/** What an entity link's URL names: the item, and for an event's the occurrence, as written. */
export interface EntityUrlParts {
  type: EntityLinkType;
  id: string;
  /** an event link's third segment, as written. Absent for none */
  originalStart?: string;
}

/**
 * A link's URL alone (`devbrain://task/tsk_…`) as what it names, or null when it is not one a
 * link in markdown would be read with: the forms `entityLinkTokenizer` accepts, and no others.
 */
export function parseEntityUrl(url: string): EntityUrlParts | null {
  const match = ENTITY_URL.exec(url);
  if (!match) return null;
  const type = match[1] as EntityLinkType;
  const start = match[3];
  if (start !== undefined && (type !== 'event' || !parseLinkStart(start))) return null;
  return { type, id: match[2], ...(start !== undefined && { originalStart: start }) };
}

// a link at the start of the text, and where one may start (the tokenizer's `start`)
const ENTITY_LINK = new RegExp(`^${LINK}`);
const ENTITY_LINK_START = /\[(?:\\.|[^\\\]\n])*\]\(devbrain:\/\//;

/**
 * A link's URL. An event's may identify one occurrence of a series by a third segment, its original
 * start in basic ISO form, as Google identifies an occurrence: a timed one's instant in UTC
 * (`devbrain://event/evt_1on1/20260616T143000Z`), an all-day one's day
 * (`devbrain://event/evt_offsite/20260605`, iCalendar's VALUE=DATE). Without one it links the
 * event, a whole series included (docs/calendar/occurrence-links.md, "Mentions").
 */
export function entityUrl(
  type: EntityLinkType,
  id: string,
  originalStart?: OriginalStart | null,
): string {
  const url = `${ENTITY_URL_PREFIX}${type}/${id}`;
  return type === 'event' && originalStart ? `${url}/${formatLinkStart(originalStart)}` : url;
}

// an instant as a link's third segment: basic ISO form in UTC, to the second, as Google identifies
// an occurrence (20260616T143000Z)
const LINK_INSTANT = "yyyyMMdd'T'HHmmss'Z'";
// a day as one: basic ISO form (20260605), as Google identifies an all-day occurrence
const LINK_DAY = 'yyyyMMdd';

/** An original start as a link's third segment: a day as `LINK_DAY`, an instant as `LINK_INSTANT`. */
export function formatLinkStart(start: OriginalStart): string {
  if (isDayStart(start)) return start.replaceAll('-', '');
  return DateTime.fromJSDate(start).toUTC().toFormat(LINK_INSTANT);
}

/**
 * A link's third segment as the original start it holds, or null when it holds none: only the
 * forms `formatLinkStart` writes, of a real date (and time; Luxon refuses a 13th month or a 25th
 * hour). Eight digits are a day, an all-day occurrence's; the rest an instant, a timed one's. A link
 * to an all-day occurrence written before days had their own form holds the instant of its day's
 * local midnight: core reads that as the day it falls on, where it knows the event is all-day
 * (`originalStartOfLink`, core/events/refs.ts).
 */
export function parseLinkStart(segment: string): OriginalStart | null {
  if (/^\d{8}$/.test(segment)) {
    const day = DateTime.fromFormat(segment, LINK_DAY, { zone: 'utc' });
    const date = day.isValid ? day.toISODate() : null;
    return date !== null && isDateString(date) ? date : null;
  }
  const at = DateTime.fromFormat(segment, LINK_INSTANT, { zone: 'utc' });
  return at.isValid ? at.toJSDate() : null;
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
    // a start on another type's link, or one that is no day or instant, leaves it an ordinary
    // link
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
