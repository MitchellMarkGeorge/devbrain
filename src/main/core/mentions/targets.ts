import { isId, type EventId, type NoteId, type ProjectId, type TaskId } from '@common/ids';
import type { EventRef, MentionSourceId, MentionTargetId } from '@common/types';
import { events } from '@main/db/schema/events';
import { mentions } from '@main/db/schema/mentions';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNull, or, type SQL } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { RunResult } from 'better-sqlite3';
import { rewriteEventLinks, type EventLinkMove, type MentionLink } from './extract';

// What a mention names, as `mentions` stores it (docs/calendar/occurrence-links.md, "Mentions"):
// an item, a whole series, a one-off, or one occurrence of a series by its series and original
// start, as an EventRef names it. Synchronous, so it runs inside a write's transaction too.

type Db = BaseSQLiteDatabase<'sync', RunResult>;

/** A mention's target as stored: `originalStart` set only for an occurrence of a series. */
export interface MentionKey {
  targetId: MentionTargetId;
  originalStart: Date | null;
}

/**
 * A link as a mention stores it. Only an event link changes:
 *
 * - an override, by its own id (a link written before links named occurrences, or from search):
 *   its series and original start, whatever start the link holds;
 * - a series: as written, a whole series without a start, an occurrence with one;
 * - a one-off: the event alone, without a start or with its own. A start it doesn't have (an
 *   occurrence of a series that became this one-off) is kept: it names an instance that is gone,
 *   which `instanceOf` shows as cancelled;
 * - an event that doesn't exist: as written, as a link to a deleted task is kept.
 */
export function normalizeMention(db: Db, link: MentionLink): MentionKey {
  if (!isId('event', link.targetId)) return { targetId: link.targetId, originalStart: null };
  const event = eventOf(db, link.targetId);
  if (!event) return link;
  if (event.seriesId !== null) {
    return { targetId: event.seriesId, originalStart: event.originalStartAt };
  }
  if (event.recurrenceRule !== null) return link;
  const own =
    link.originalStart === null ||
    link.originalStart.getTime() === event.originalStartAt?.getTime();
  return own ? { targetId: event.id, originalStart: null } : link;
}

/**
 * What mentions the item or instance a Mentioned in is shown for, as a condition on `mentions`:
 *
 * - an occurrence (a series and a start, or an override by its id): mentions of it and of its
 *   series;
 * - a series with no start: mentions of the series;
 * - a one-off, or any other item: mentions of it.
 */
export function mentionsOf(db: Db, targetId: MentionTargetId, originalStart?: Date): SQL {
  const key = normalizeMention(db, { targetId, originalStart: originalStart ?? null });
  return and(
    eq(mentions.targetId, key.targetId),
    key.originalStart === null
      ? isNull(mentions.targetOriginalStart)
      : or(
          isNull(mentions.targetOriginalStart),
          eq(mentions.targetOriginalStart, key.originalStart),
        ),
  )!;
}

/** What one `moveMentions` changed: the rows moved, and the texts it rewrote or left to rewrite. */
export interface MentionMove {
  move: EventLinkMove;
  // the notes that mention what moved, whose files are rewritten once the write commits
  noteIds: NoteId[];
  // the descriptions rewritten in the write's transaction
  taskIds: TaskId[];
  projectIds: ProjectId[];
  eventIds: EventId[];
}

/**
 * Moves the mentions of an instance to where a write moved it, in that write's transaction, as
 * `moveRefs` moves note and task links (docs/calendar/occurrence-links.md, "Keeping mentions on
 * their occurrence"). A mention's ref is also the link in its source's text, read again on every
 * save, so the link is rewritten too: here for a task's, project's or event's description (a row),
 * and by `MentionService.rewriteNoteLinks` once the write commits for a note's file.
 *
 * What moves: the mentions of `from`, and those of `aliases` (an override's own id: one that
 * holds `from`, or one a write deletes as its occurrence lives on as another event). An override
 * of `from.eventId` itself (a row sync adopted into its series) is an alias too. Moved onto `to`
 * as a mention stores it (a one-off alone). A source that already mentions `to` keeps one row.
 * Returns null when nothing mentioned it.
 */
export function moveMentions(
  db: Db,
  from: EventRef,
  to: EventRef,
  aliases: EventId[] = [],
): MentionMove | null {
  const fromEvent = eventOf(db, from.eventId);
  const names = [...aliases];
  if (fromEvent?.seriesId != null) names.push(from.eventId);
  const row = db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.seriesId, from.eventId), eq(events.originalStartAt, from.originalStart)))
    .get();
  if (row) names.push(row.id);

  const matching = or(
    and(eq(mentions.targetId, from.eventId), eq(mentions.targetOriginalStart, from.originalStart)),
    names.length > 0 ? inArray(mentions.targetId, names) : undefined,
  );
  const moved = db.delete(mentions).where(matching).returning().all();
  if (moved.length === 0) return null;

  const key = normalizeMention(db, { targetId: to.eventId, originalStart: to.originalStart });
  const sourceIds = [...new Set(moved.map((mention) => mention.sourceId))];
  for (const sourceId of sourceIds) {
    const has = db
      .select({ sourceId: mentions.sourceId })
      .from(mentions)
      .where(
        and(
          eq(mentions.sourceId, sourceId),
          eq(mentions.targetId, key.targetId),
          key.originalStart === null
            ? isNull(mentions.targetOriginalStart)
            : eq(mentions.targetOriginalStart, key.originalStart),
        ),
      )
      .get();
    if (!has) {
      db.insert(mentions)
        .values({ sourceId, targetId: key.targetId, targetOriginalStart: key.originalStart })
        .run();
    }
  }

  const move: EventLinkMove = {
    from,
    aliases: [...new Set(names)],
    to: { eventId: key.targetId as EventId, originalStart: key.originalStart },
  };
  return {
    move,
    noteIds: sourceIds.filter((id): id is NoteId => isId('note', id)),
    taskIds: rewriteDescriptions(db, tasks, sourceIds, 'task', move),
    projectIds: rewriteDescriptions(db, projects, sourceIds, 'project', move),
    eventIds: rewriteDescriptions(db, events, sourceIds, 'event', move),
  };
}

// rewrites the links in the descriptions of the sources of one type; returns those it changed
function rewriteDescriptions<Id extends TaskId | ProjectId | EventId>(
  db: Db,
  table: typeof tasks | typeof projects | typeof events,
  sourceIds: MentionSourceId[],
  type: 'task' | 'project' | 'event',
  move: EventLinkMove,
): Id[] {
  const ids = sourceIds.filter((id) => isId(type, id));
  if (ids.length === 0) return [];
  const rewritten: Id[] = [];
  for (const { id, description } of db
    .select({ id: table.id, description: table.description })
    .from(table)
    .where(inArray(table.id, ids))
    .all()) {
    if (!description) continue;
    const text = rewriteEventLinks(description, [move]);
    if (text === description) continue;
    db.update(table).set({ description: text }).where(eq(table.id, id)).run();
    rewritten.push(id as Id);
  }
  return rewritten;
}

function eventOf(db: Db, id: EventId) {
  return db
    .select({
      id: events.id,
      seriesId: events.seriesId,
      recurrenceRule: events.recurrenceRule,
      originalStartAt: events.originalStartAt,
    })
    .from(events)
    .where(eq(events.id, id))
    .get();
}
