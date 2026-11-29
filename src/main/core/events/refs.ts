import type { EventId } from '@common/ids';
import type { Event, EventRef } from '@common/types';
import type { Occurrence } from '@common/recurrence';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, eq } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { RunResult } from 'better-sqlite3';
import { InvalidInputError, NotFoundError } from '../shared/errors';
import { isOccurrence } from './recurrence';
import { slotOf, withEventDetails } from './service';

// Refs to events: how a note, a task or a mention names an event, or one meeting of a repeating
// event (EventRef, docs/calendar/meeting-links.md). A meeting nobody has edited has no row, so it
// is named by its series and its original start; one with a row (`seriesId`, `originalStartAt`)
// is named by the row. Everything here is synchronous, so it runs inside a transaction too (`db`
// can be one).

type Db = BaseSQLiteDatabase<'sync', RunResult>;

/** A ref as the two columns a note or a task stores it in. */
export interface EventRefColumns {
  linkedEventId: EventId | null;
  linkedEventStart: Date | null;
}

/** The ref two link columns hold, or null for no link. */
export function refOf(columns: EventRefColumns): EventRef | null {
  if (columns.linkedEventId === null) return null;
  return columns.linkedEventStart === null
    ? { eventId: columns.linkedEventId }
    : { eventId: columns.linkedEventId, start: columns.linkedEventStart };
}

/** A ref as the columns it is stored in; null clears the link. */
export function columnsOf(ref: EventRef | null): EventRefColumns {
  if (ref === null) return { linkedEventId: null, linkedEventStart: null };
  return { linkedEventId: ref.eventId, linkedEventStart: startOf(ref) };
}

/** The ref's start, or null for a ref to an event's own row. */
export function startOf(ref: EventRef): Date | null {
  return 'start' in ref ? ref.start : null;
}

/**
 * A ref in normal form, for a note or task link to store, once it is clear it names something a
 * link may point at. Throws:
 *
 * - NotFoundError when the event does not exist;
 * - InvalidInputError for a series without a start (a link names one meeting of it, never the
 *   series), a start on an event that does not repeat, a start that is not one of the series'
 *   meetings (isOccurrence, as EventService.getSeries checks an occurrence edit's), or a meeting
 *   that was cancelled (an event_exceptions row).
 *
 * A series and the start of a meeting that has a row becomes the row's `{ eventId }`. The row is
 * looked up before the rule is read, so a meeting the rule no longer makes (edited since) is
 * still found by its row, as getSeries finds it.
 */
export function normalize(db: Db, ref: EventRef): EventRef {
  const event = db
    .select({
      id: events.id,
      recurrenceRule: events.recurrenceRule,
      startAt: events.startAt,
      allDay: events.allDay,
      startDate: events.startDate,
      timeZone: events.timeZone,
    })
    .from(events)
    .where(eq(events.id, ref.eventId))
    .get();
  if (!event) throw new NotFoundError(ref.eventId);

  const start = startOf(ref);
  if (start === null) {
    if (event.recurrenceRule !== null) {
      throw new InvalidInputError(
        `A repeating event is linked by one of its meetings: ${event.id}`,
      );
    }
    return { eventId: event.id };
  }
  if (event.recurrenceRule === null) {
    throw new InvalidInputError(`Not a repeating event: ${event.id}`);
  }

  const rowId = occurrenceRowAt(db, event.id, start);
  if (rowId) return { eventId: rowId };
  if (isCancelled(db, event.id, start)) {
    throw new InvalidInputError(`The meeting was deleted: ${event.id} at ${start.toISOString()}`);
  }
  if (!madeByRule(event.recurrenceRule, event, start)) {
    throw new InvalidInputError(`Not a meeting of ${event.id}: ${start.toISOString()}`);
  }
  return { eventId: event.id, start };
}

/**
 * What a ref names, to show it: the event, and where that meeting starts and ends.
 *
 * - `{ eventId }`: the event as it is stored, at its own start and end (a series' first meeting).
 * - `{ eventId, start }`: the meeting's row when it has one, found by `(seriesId,
 *   originalStartAt)` (a ref not in normal form, as one in a note's file can be, since a file
 *   can't be rewritten in a transaction); otherwise the series, at the slot `start` has in it
 *   (its length from `start`, or for an all-day series as many days), as the calendar expands it.
 *
 * The start is not checked against the rule: a ref whose series' time has changed since still
 * opens the series at its date. Throws NotFoundError when the event does not exist.
 */
export function resolve(db: Db, ref: EventRef): Occurrence {
  const start = startOf(ref);
  const rowId = start === null ? ref.eventId : (occurrenceRowAt(db, ref.eventId, start) ?? null);
  if (rowId !== null) {
    const event = eventById(db, rowId);
    return { event, start: event.startAt, end: event.endAt };
  }
  const series = eventById(db, ref.eventId);
  const slot = slotOf(series, start!);
  return { event: series, start: slot.startAt, end: slot.endAt };
}

/**
 * The id a list filter matches stored refs on, for a ref that may not be in normal form: a series
 * and the start of a meeting that has a row is the row; any other is as it is. Unlike normalize,
 * it refuses nothing, so a filter on a ref nothing could store matches nothing.
 */
export function storedFormOf(db: Db, ref: EventRef): EventRefColumns {
  const start = startOf(ref);
  if (start !== null) {
    const rowId = occurrenceRowAt(db, ref.eventId, start);
    if (rowId) return { linkedEventId: rowId, linkedEventStart: null };
  }
  return columnsOf(ref);
}

/**
 * The link columns a note or task write stores, from its `linkedEventId` and `linkedEventStart`:
 * the ref they make, normalized (normalize, which throws what it refuses), or no link for a null
 * or missing id. A start without an id is refused: it names a meeting of no series.
 */
export function linkColumns(
  db: Db,
  linkedEventId: EventId | null | undefined,
  linkedEventStart: Date | null | undefined,
): EventRefColumns {
  if (linkedEventId == null) {
    if (linkedEventStart != null) {
      throw new InvalidInputError("A meeting's start needs its series' id");
    }
    return columnsOf(null);
  }
  const ref: EventRef =
    linkedEventStart == null
      ? { eventId: linkedEventId }
      : { eventId: linkedEventId, start: linkedEventStart };
  return columnsOf(normalize(db, ref));
}

/**
 * A list filter on a note's or task's event link (`notes.list`, `tasks.list`), as what the stored
 * columns must hold:
 *
 * - an id and a start: that meeting, matched in normal form (storedFormOf), so a series and the
 *   start of a meeting with a row match what links to the row;
 * - an id and a null start: links to that event or row itself;
 * - an id alone (start left out): every link with that id, a series' meetings included;
 * - a null id: no link (a start is then refused).
 *
 * Returns undefined when the filter has no event link.
 */
export function linkFilter(
  db: Db,
  eventId: EventId | null | undefined,
  start: Date | null | undefined,
): { linkedEventId: EventId | null; linkedEventStart?: Date | null } | undefined {
  if (eventId === undefined || eventId === null) {
    if (start != null) throw new InvalidInputError("A meeting's start needs its series' id");
    return eventId === null ? { linkedEventId: null } : undefined;
  }
  if (start === undefined) return { linkedEventId: eventId };
  return storedFormOf(db, start === null ? { eventId } : { eventId, start });
}

// the event with its details, or NotFoundError
function eventById(db: Db, id: EventId): Event {
  const row = db.select().from(events).where(eq(events.id, id)).get();
  if (!row) throw new NotFoundError(id);
  return withEventDetails(db, [row])[0];
}

// the id of the series' meeting row for the slot starting at `at`, if it has one
function occurrenceRowAt(db: Db, seriesId: EventId, at: Date): EventId | undefined {
  return db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.seriesId, seriesId), eq(events.originalStartAt, at)))
    .get()?.id;
}

// whether the series' meeting starting at `at` was cancelled
function isCancelled(db: Db, seriesId: EventId, at: Date): boolean {
  return (
    db
      .select({ seriesId: eventExceptions.seriesId })
      .from(eventExceptions)
      .where(and(eq(eventExceptions.seriesId, seriesId), eq(eventExceptions.originalStartAt, at)))
      .get() !== undefined
  );
}

// whether the rule makes a meeting at `at`; a synced rule rrule cannot expand makes none
function madeByRule(rule: string, series: Parameters<typeof isOccurrence>[1], at: Date): boolean {
  try {
    return isOccurrence(rule, series, at);
  } catch {
    return false;
  }
}
