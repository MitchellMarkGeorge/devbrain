import { isId, type EventId } from '@common/ids';
import { originalStartKey, sameOriginalStart } from '@common/original-starts';
import type { MentionSourceId, MentionTargetId, OriginalStart } from '@common/types';
import { events } from '@main/db/schema/events';
import { eq } from 'drizzle-orm';
import { originalStartOfLink } from '../events/refs';
import type { Db } from '../shared/db';
import { extractMentions, type MentionLink } from './extract';

// a row of `mentions`: a source mentions an item, or a whole event
interface MentionRow {
  mentionedInId: MentionSourceId;
  targetId: MentionTargetId;
}

// a row of `occurrence_mentions`: a source mentions one occurrence of a series
interface OccurrenceMentionRow {
  mentionedInId: MentionSourceId;
  eventId: EventId;
  originalStart: OriginalStart;
}

/** A source's rows in both tables: what it mentions whole, and the occurrences it mentions. */
export interface SourceRows {
  items: MentionRow[];
  occurrences: OccurrenceMentionRow[];
}

/**
 * The rows for what `text` mentions, each target once as `normalizeMention` stores it, leaving out
 * the source itself (and, for an event, its own occurrences).
 */
export function rowsOf(db: Db, sourceId: MentionSourceId, text: string): SourceRows {
  const keys = new Map<string, MentionKey>();
  for (const link of extractMentions(text)) {
    if (link.targetId === sourceId) continue;
    const key = normalizeMention(db, link);
    if ((key.kind === 'item' ? key.targetId : key.eventId) === sourceId) continue;
    keys.set(keyOf(key), key);
  }
  const rows = noRows();
  for (const key of keys.values()) {
    if (key.kind === 'item') rows.items.push({ mentionedInId: sourceId, targetId: key.targetId });
    else {
      rows.occurrences.push({
        mentionedInId: sourceId,
        eventId: key.eventId,
        originalStart: key.originalStart,
      });
    }
  }
  return rows;
}

export function noRows(): SourceRows {
  return { items: [], occurrences: [] };
}

/**
 * The targets whose Mentioned in changed: mentioned before or after, but not both (an item, or a
 * series for any of its occurrences).
 */
export function changedTargets(before: SourceRows, after: SourceRows): MentionTargetId[] {
  const keys = (rows: SourceRows) =>
    new Map<string, MentionTargetId>([
      ...rows.items.map((row): [string, MentionTargetId] => [row.targetId, row.targetId]),
      ...rows.occurrences.map((row): [string, MentionTargetId] => [
        `${row.eventId}@${originalStartKey(row.originalStart)}`,
        row.eventId,
      ]),
    ]);
  const old = keys(before);
  const now = keys(after);
  const changed = [...old, ...now].filter(([key]) => old.has(key) !== now.has(key));
  return [...new Set(changed.map(([, id]) => id))];
}

// What a mention names, as it is stored (docs/calendar/occurrence-links.md, "Mentions"): an item
// or a whole event in `mentions`, or one occurrence of a series, by its series and original start
// as an EventRef names it, in `occurrence_mentions`.

/** A mention's target as stored: an item (a row of `mentions`), or an occurrence. */
type MentionKey =
  | { kind: 'item'; targetId: MentionTargetId }
  | { kind: 'occurrence'; eventId: EventId; originalStart: OriginalStart };

/** a key's identity, to deduplicate them */
function keyOf(key: MentionKey): string {
  return key.kind === 'item'
    ? key.targetId
    : `${key.eventId}@${originalStartKey(key.originalStart)}`;
}

/**
 * A link as a mention stores it. Only an event link changes:
 *
 * - an override, named by its own id (a link written before links named occurrences, or picked
 *   from search): its occurrence, its series and original start, whatever start the link holds;
 * - a series: the whole series without a start (a link written before links named occurrences), the occurrence
 *   with one;
 * - a one-off: the event, whether its link has its own start or none. A start it doesn't have (an
 *   occurrence of a series that became this one-off) is kept as an occurrence: it names an instance
 *   that is gone, which `instanceOf` shows as cancelled;
 * - an event that doesn't exist: as written, as a link to a deleted task is kept.
 *
 * A link's start to an all-day event's instance written as an instant (before such links had a
 * day of their own) is read as the day it falls on (`originalStartOfLink`).
 *
 * A mention is never moved afterwards: it is read again from its text, as written.
 */
export function normalizeMention(db: Db, link: MentionLink): MentionKey {
  const item: MentionKey = { kind: 'item', targetId: link.targetId };
  if (!isId('event', link.targetId)) return item;
  const asWritten: MentionKey = link.originalStart
    ? { kind: 'occurrence', eventId: link.targetId, originalStart: link.originalStart }
    : item;
  const event = db
    .select({
      seriesId: events.seriesId,
      recurrenceRule: events.recurrenceRule,
      allDay: events.allDay,
      startDate: events.startDate,
      originalStartAt: events.originalStartAt,
    })
    .from(events)
    .where(eq(events.id, link.targetId))
    .get();
  if (!event) return asWritten;
  if (event.seriesId !== null) {
    return { kind: 'occurrence', eventId: event.seriesId, originalStart: event.originalStartAt! };
  }
  const start = link.originalStart && originalStartOfLink(event, link.originalStart);
  if (event.recurrenceRule !== null) {
    return start ? { kind: 'occurrence', eventId: link.targetId, originalStart: start } : item;
  }
  const own =
    start === null ||
    (event.originalStartAt !== null && sameOriginalStart(start, event.originalStartAt));
  return own ? item : { kind: 'occurrence', eventId: link.targetId, originalStart: start };
}
