import type { EventId, NoteId, TaskId } from '@common/ids';
import type { Event, EventRef } from '@common/types';
import { occurrenceStarts, seriesRule } from '@common/recurrence';
import { eventExceptions, events } from '@main/db/schema/events';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { RunResult } from 'better-sqlite3';
import { columnsOf, startOf } from './refs';
import { withEventDetails } from './service';

type Db = BaseSQLiteDatabase<'sync', RunResult>;

// how far either side of a link's createdAt to look for meetings, widened in turn until one is found
const DAY = 24 * 60 * 60 * 1000;
const SPANS = [7, 35, 400, 4000, 40000].map((days) => days * DAY);

/** What assignSeriesLinks moved onto a meeting. */
export interface AssignedSeriesLinks {
  noteIds: NoteId[];
  taskIds: TaskId[];
}

/**
 * Gives every note and task link to a whole series (an event with a recurrenceRule, linked with no
 * `linkedEventStart`) the meeting nearest when the link was made (its `createdAt`), normalized: a
 * meeting with a row becomes the row. Links to a series were made from some meeting, but which
 * wasn't recorded; a note started during a meeting lands on it.
 *
 * It is code rather than a data migration because it expands the series' rule
 * (`occurrenceStarts`), which SQL can't (docs/calendar/meeting-links.md, "Links made before
 * this"). It runs when a workspace opens, after the migrations, and in the transaction where an
 * event gains a rule (EventService.updateEvent, the sync writer's upsert), for the links the
 * one-off had. `seriesIds` limits it to those events; left out, every series.
 *
 * - The meetings considered are the ones the rule makes, less the cancelled ones, and the
 *   original starts of the series' meeting rows (which the rule may no longer make).
 * - A note takes the nearest meeting that has no note yet (one note per meeting); a task the
 *   nearest. Of two equally near, the earlier.
 * - A link to a series with no meeting at all (every one cancelled, or a rule rrule can't expand)
 *   is left as it is.
 * - The rows keep their `updatedAt`: the repair is not an edit.
 *
 * Only links to a series without a start are touched, which normal form rules out, so a second
 * run changes nothing. Synchronous, in one transaction (a savepoint inside the caller's). Sends no
 * change: at open nothing is listening yet, and an event's own `updated` refetches the notes and
 * tasks that show it. Returns the notes and tasks it moved.
 */
export function assignSeriesLinks(db: Db, seriesIds?: EventId[]): AssignedSeriesLinks {
  return db.transaction((tx) => {
    const isSeries = and(
      isNotNull(events.recurrenceRule),
      seriesIds ? inArray(events.id, seriesIds) : undefined,
    );
    const noteLinks = tx
      .select({
        id: notes.id,
        eventId: events.id,
        createdAt: notes.createdAt,
        updatedAt: notes.updatedAt,
      })
      .from(notes)
      .innerJoin(events, eq(events.id, notes.linkedEventId))
      .where(and(isNull(notes.linkedEventStart), isSeries))
      .all();
    const taskLinks = tx
      .select({
        id: tasks.id,
        eventId: events.id,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .innerJoin(events, eq(events.id, tasks.linkedEventId))
      .where(and(isNull(tasks.linkedEventStart), isSeries))
      .all();

    const meetings = new Map<EventId, SeriesMeetings>();
    const meetingsOf = (seriesId: EventId) => {
      let found = meetings.get(seriesId);
      if (!found) meetings.set(seriesId, (found = seriesMeetings(tx, seriesId)));
      return found;
    };

    const assigned: AssignedSeriesLinks = { noteIds: [], taskIds: [] };
    for (const link of noteLinks) {
      const ref = first(meetingsOf(link.eventId).nearest(link.createdAt), (m) => !hasNote(tx, m));
      if (!ref) continue;
      tx.update(notes)
        .set({ ...columnsOf(ref), updatedAt: link.updatedAt })
        .where(eq(notes.id, link.id))
        .run();
      assigned.noteIds.push(link.id);
    }
    for (const link of taskLinks) {
      const ref = first(meetingsOf(link.eventId).nearest(link.createdAt), () => true);
      if (!ref) continue;
      tx.update(tasks)
        .set({ ...columnsOf(ref), updatedAt: link.updatedAt })
        .where(eq(tasks.id, link.id))
        .run();
      assigned.taskIds.push(link.id);
    }
    return assigned;
  });
}

interface SeriesMeetings {
  /** the series' meetings as refs in normal form, nearest `at` first (the earlier of a tie) */
  nearest(at: Date): Generator<EventRef>;
}

// the first of `refs` that `accept` takes, reading no further
function first(refs: Iterable<EventRef>, accept: (ref: EventRef) => boolean): EventRef | undefined {
  for (const ref of refs) if (accept(ref)) return ref;
  return undefined;
}

// a series' meetings, read once for every link to it
function seriesMeetings(db: Db, seriesId: EventId): SeriesMeetings {
  const [series] = withEventDetails(
    db,
    db.select().from(events).where(eq(events.id, seriesId)).all(),
  );
  const rows = db
    .select({ id: events.id, originalStartAt: events.originalStartAt })
    .from(events)
    .where(eq(events.seriesId, seriesId))
    .all();
  const rowAt = new Map(rows.map((row) => [row.originalStartAt!.getTime(), row.id]));
  const cancelled = db
    .select({ at: eventExceptions.originalStartAt })
    .from(eventExceptions)
    .where(eq(eventExceptions.seriesId, seriesId))
    .all()
    .map((row) => row.at);

  // the meeting starts in [from, to]: what the rule makes but for the cancelled ones, and the rows'
  const startsBetween = (from: Date, to: Date): number[] => {
    const starts = new Set(
      rows
        .map((row) => row.originalStartAt!.getTime())
        .filter((at) => at >= from.getTime() && at <= to.getTime()),
    );
    for (const at of ruleStarts(series, cancelled, from, to)) starts.add(at.getTime());
    return [...starts];
  };

  return {
    nearest(at) {
      return (function* () {
        const seen = new Set<number>();
        for (const span of SPANS) {
          const found = startsBetween(new Date(at.getTime() - span), new Date(at.getTime() + span))
            .filter((start) => !seen.has(start))
            .sort((a, b) => Math.abs(a - at.getTime()) - Math.abs(b - at.getTime()) || a - b);
          // each wider window only adds starts farther away than every one before it
          for (const start of found) {
            seen.add(start);
            const rowId = rowAt.get(start);
            yield rowId ? { eventId: rowId } : { eventId: seriesId, start: new Date(start) };
          }
        }
      })();
    },
  };
}

// the starts the series' rule makes in [from, to], less the cancelled ones; none for a rule rrule
// can't expand
function ruleStarts(series: Event, cancelled: Date[], from: Date, to: Date): Date[] {
  try {
    return occurrenceStarts(seriesRule(series, series.recurrenceRule!, cancelled), from, to);
  } catch {
    return [];
  }
}

// whether a note already links to the meeting `ref` names
function hasNote(db: Db, ref: EventRef): boolean {
  const start = startOf(ref);
  return (
    db
      .select({ id: notes.id })
      .from(notes)
      .where(
        and(
          eq(notes.linkedEventId, ref.eventId),
          start === null ? isNull(notes.linkedEventStart) : eq(notes.linkedEventStart, start),
        ),
      )
      .get() !== undefined
  );
}
