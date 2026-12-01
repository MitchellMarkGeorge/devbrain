import { isId, type EventId } from '@common/ids';
import type { MentionSourceId, MentionTargetId } from '@common/types';
import { events } from '@main/db/schema/events';
import { mentions, occurrenceMentions } from '@main/db/schema/mentions';
import { and, eq } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { RunResult } from 'better-sqlite3';
import type { MentionLink } from './extract';

// What a mention names, as it is stored (docs/calendar/occurrence-links.md, "Mentions"): an item
// or a whole event in `mentions`, or one occurrence of a series, by its series and original start
// as an EventRef names it, in `occurrence_mentions`. Synchronous, so it runs in a transaction too.

type Db = BaseSQLiteDatabase<'sync', RunResult>;

/** A mention's target as stored: an item (a row of `mentions`), or an occurrence. */
export type MentionKey =
  | { kind: 'item'; targetId: MentionTargetId }
  | { kind: 'occurrence'; eventId: EventId; originalStart: Date };

/** a key's identity, to deduplicate them */
export function keyOf(key: MentionKey): string {
  return key.kind === 'item' ? key.targetId : `${key.eventId}@${key.originalStart.getTime()}`;
}

/**
 * A link as a mention stores it. Only an event link changes:
 *
 * - an override, named by its own id (a link written before links named occurrences, or picked
 *   from search): its occurrence, its series and original start, whatever start the link holds;
 * - a series: the whole series without a start (a link written before step 7), the occurrence
 *   with one;
 * - a one-off: the event, whether its link has its own start or none. A start it doesn't have (an
 *   occurrence of a series that became this one-off) is kept as an occurrence: it names an instance
 *   that is gone, which `instanceOf` shows as cancelled;
 * - an event that doesn't exist: as written, as a link to a deleted task is kept.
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
      originalStartAt: events.originalStartAt,
    })
    .from(events)
    .where(eq(events.id, link.targetId))
    .get();
  if (!event) return asWritten;
  if (event.seriesId !== null) {
    return { kind: 'occurrence', eventId: event.seriesId, originalStart: event.originalStartAt! };
  }
  if (event.recurrenceRule !== null) return asWritten;
  const own =
    link.originalStart === null ||
    link.originalStart.getTime() === event.originalStartAt?.getTime();
  return own ? item : asWritten;
}

/**
 * What a Mentioned in is shown for, as the rows that name it:
 *
 * - an occurrence (a series and a start, or an override by its id): its `occurrence_mentions`,
 *   and the `mentions` of its series (links written before mentions named an occurrence);
 * - anything else (a task, project, note, a one-off, a series named alone): its `mentions`.
 */
export function mentionSourcesOf(
  db: Db,
  targetId: MentionTargetId,
  originalStart?: Date,
): MentionSourceId[] {
  const key = normalizeMention(db, { targetId, originalStart: originalStart ?? null });
  const itemId = key.kind === 'item' ? key.targetId : key.eventId;
  const sources = db
    .select({ sourceId: mentions.mentionedInId })
    .from(mentions)
    .where(eq(mentions.targetId, itemId))
    .all()
    .map((row) => row.sourceId);
  if (key.kind === 'occurrence') {
    sources.push(
      ...db
        .select({ sourceId: occurrenceMentions.mentionedInId })
        .from(occurrenceMentions)
        .where(
          and(
            eq(occurrenceMentions.eventId, key.eventId),
            eq(occurrenceMentions.originalStart, key.originalStart),
          ),
        )
        .all()
        .map((row) => row.sourceId),
    );
  }
  return [...new Set(sources)];
}
