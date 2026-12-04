import type { EventId, NoteId, TaskId } from '@common/ids';
import {
  LinkState,
  type Event,
  type EventInstance,
  type EventRef,
  type InstanceStart,
} from '@common/types';
import {
  compareInstanceStarts,
  drawnStart,
  instanceStartKey,
  instanceStartText,
  isDay,
  namesByDay,
  ownInstanceStart,
  sameInstanceStart,
} from '@common/instance-starts';
import { hasOccurrenceFrom, instanceStarts, seriesRule, type Occurrence } from '@common/recurrence';
import { eventExceptions, events } from '@main/db/schema/events';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, exists, inArray, notExists, or, type SQL } from 'drizzle-orm';
import { alias, type SQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Db } from '../shared/db';
import { fromDateString, toDateString } from '../shared/dates';
import { InvalidInputError, NotFoundError } from '../shared/errors';
import {
  originalStartOf,
  sameStart,
  startIs,
  startOf,
  storedStart,
  type StartColumns,
} from '../shared/instance-starts';
import { isOccurrence, seriesHasStart } from './recurrence';
import { slotOf, withEventDetails } from './service';

// Refs to events: how a note or a task names the instance it is for (EventRef,
// docs/calendar/occurrence-links.md). An instance is named by its event and its original start, the
// start it was scheduled at, which moving it never changes:
//
// - an occurrence of a series: the series, and the start its rule gives the occurrence. One that
//   has a row (`seriesId`, `originalStartAt`) is still named by its series, so its ref doesn't
//   change when it gets one;
// - a one-off: the event, and the start it was made with (`events.originalStartAt`).
//
// An original start is an InstanceStart: a day for an all-day event's instance, an instant for a
// timed one's. A start of the other kind names nothing of the event's: normalize refuses it.
//
// Everything here is synchronous, so it runs inside a transaction too (`db` can be one).

/**
 * A ref as a caller may give it: an event and the instance's original start, or an event alone
 * when it is an instance itself (a one-off, or an override), whose start core fills in.
 */
export interface EventRefInput {
  eventId: EventId;
  originalStart?: InstanceStart;
}

/** A ref as the columns a note or a task stores it in; all null for no link. */
export interface EventRefColumns {
  linkedEventId: EventId | null;
  linkedEventOriginalStartInstant: Date | null;
  linkedEventOriginalStartDate: string | null;
}

/** The columns a note's or task's link start is stored in (the table, or an alias of it). */
export function linkStartColumns(table: {
  linkedEventOriginalStartInstant: SQLiteColumn;
  linkedEventOriginalStartDate: SQLiteColumn;
}): StartColumns {
  return {
    instant: table.linkedEventOriginalStartInstant,
    date: table.linkedEventOriginalStartDate,
  };
}

const EVENT_START: StartColumns = {
  instant: events.originalStartInstant,
  date: events.originalStartDate,
};
const EXCEPTION_START: StartColumns = {
  instant: eventExceptions.originalStartInstant,
  date: eventExceptions.originalStartDate,
};

/** The original start a note's or task's link columns hold, or null for no link. */
export function linkStartOf(columns: {
  linkedEventOriginalStartInstant: Date | null;
  linkedEventOriginalStartDate: string | null;
}): InstanceStart | null {
  return startOf(columns.linkedEventOriginalStartInstant, columns.linkedEventOriginalStartDate);
}

/** A note's or task's link start columns, as its row has them. */
export interface LinkStartColumns {
  linkedEventOriginalStartInstant: Date | null;
  linkedEventOriginalStartDate: string | null;
}

/**
 * A note or task row as its read model has it (Note, Task): its link's original start, two
 * columns, as one InstanceStart, `linkedEventOriginalStart`.
 */
export function withLinkStart<T extends LinkStartColumns>(
  row: T,
): Omit<T, keyof LinkStartColumns> & { linkedEventOriginalStart: InstanceStart | null } {
  const { linkedEventOriginalStartInstant, linkedEventOriginalStartDate, ...rest } = row;
  return {
    ...rest,
    linkedEventOriginalStart: startOf(
      linkedEventOriginalStartInstant,
      linkedEventOriginalStartDate,
    ),
  };
}

/** A link's original start as the columns a note or task stores it in; null for none. */
export function linkStartValues(start: InstanceStart | null): LinkStartColumns {
  const { instant, date } = storedStart(start);
  return { linkedEventOriginalStartInstant: instant, linkedEventOriginalStartDate: date };
}

/** The ref link columns hold, or null for no link. */
export function refOf(columns: EventRefColumns): EventRef | null {
  const start = linkStartOf(columns);
  if (columns.linkedEventId === null || start === null) return null;
  return { eventId: columns.linkedEventId, originalStart: start };
}

/** A ref as the columns it is stored in; null clears the link. */
export function columnsOf(ref: EventRef | null): EventRefColumns {
  const { instant, date } = storedStart(ref?.originalStart ?? null);
  return {
    linkedEventId: ref?.eventId ?? null,
    linkedEventOriginalStartInstant: instant,
    linkedEventOriginalStartDate: date,
  };
}

/**
 * A ref in normal form, for a note or task link to store: an event (a one-off or a series) and
 * the instance's original start. Throws NotFoundError when the event does not exist, and
 * InvalidInputError for what a link may not name:
 *
 * - a series: the start is required, must not be cancelled (an event_exceptions row), and must be
 *   one of its occurrences: one its rule makes (isOccurrence: a day for an all-day series, an
 *   instant for a timed one), or an override's original start (one edited before the rule
 *   changed). The ref is the series and that start.
 * - an override: it becomes its series and the row's original start.
 * - a one-off: it is the event and its original start.
 *
 * For a row or a one-off, a start given must be its original start.
 */
export function normalize(db: Db, input: EventRefInput): EventRef {
  const event = db
    .select({
      id: events.id,
      recurrenceRule: events.recurrenceRule,
      seriesId: events.seriesId,
      originalStartInstant: events.originalStartInstant,
      originalStartDate: events.originalStartDate,
      startAt: events.startAt,
      allDay: events.allDay,
      startDate: events.startDate,
      timeZone: events.timeZone,
    })
    .from(events)
    .where(eq(events.id, input.eventId))
    .get();
  if (!event) throw new NotFoundError(input.eventId);

  if (event.recurrenceRule === null) {
    // an instance itself: an override is named by its series, a one-off by itself
    const start = originalStartOf(event)!;
    const given = input.originalStart;
    if (given !== undefined && !sameInstanceStart(given, start)) {
      throw new InvalidInputError(
        `Not the original start of ${event.id}: ${instanceStartText(given)}`,
      );
    }
    return { eventId: event.seriesId ?? event.id, originalStart: start };
  }

  const start = input.originalStart;
  if (start === undefined) {
    throw new InvalidInputError(`A repeating event is linked by one of its meetings: ${event.id}`);
  }
  if (isCancelled(db, event.id, start)) {
    throw new InvalidInputError(
      `The meeting was deleted: ${event.id} at ${instanceStartText(start)}`,
    );
  }
  if (!occurrenceRowAt(db, event.id, start) && !madeByRule(event.recurrenceRule, event, start)) {
    throw new InvalidInputError(`Not a meeting of ${event.id}: ${instanceStartText(start)}`);
  }
  return { eventId: event.id, originalStart: start };
}

/**
 * What a ref names, to show it: the event, and where that instance starts and ends now.
 *
 * - A series and a start: the override when it has one, found by `(seriesId,
 *   originalStartAt)`; otherwise the series, at the slot `start` has in it (its length from
 *   `start`, or for an all-day series as many days from the start of that day here), as the
 *   calendar expands it. The start is not checked against the rule here; instanceOf says whether
 *   the series still has it.
 * - Any other event (a one-off, or a row, as a link in a note's file may name one): the event as it
 *   is now, wherever it has moved.
 *
 * An all-day event is where its dates are here, whatever zone its stored instants were written in.
 * Throws NotFoundError when the event does not exist.
 */
export function resolve(db: Db, ref: EventRefInput): Occurrence {
  const event = eventById(db, ref.eventId);
  if (event.recurrenceRule === null || ref.originalStart === undefined) {
    return { event, ...drawnTiming(event) };
  }
  const rowId = occurrenceRowAt(db, event.id, ref.originalStart);
  if (rowId) {
    const row = eventById(db, rowId);
    return { event: row, ...drawnTiming(row) };
  }
  const slot = slotOf(event, ref.originalStart);
  return { event, start: slot.startAt, end: slot.endAt };
}

// where an event is drawn: an all-day one on its dates in the zone the app runs in now (its stored
// instants are the midnights of the zone it was written in), a timed one at its instants
function drawnTiming(event: Event): { start: Date; end: Date } {
  if (event.allDay && event.startDate !== null && event.endDate !== null) {
    return { start: fromDateString(event.startDate), end: fromDateString(event.endDate) };
  }
  return { start: event.startAt, end: event.endAt };
}

/**
 * The original start a link in a note's or an event's text names, given the event it links: the
 * start as written, except that an instant given for an all-day event's instance is read as the
 * day it falls on here. Links to all-day occurrences were written that way before they had a form
 * of their own (`…/20260605`), and nothing rewrites a note's file, so an old link still names its
 * day where it was written (the same zone assumption as migration 0046). Only for a link's start:
 * a ref from anywhere else is taken as it is.
 */
export function linkedStart(
  event: Pick<Event, 'allDay' | 'startDate' | 'recurrenceRule' | 'originalStartAt'>,
  start: InstanceStart,
): InstanceStart {
  if (isDay(start)) return start;
  const byDay =
    event.recurrenceRule !== null
      ? namesByDay(event)
      : event.originalStartAt !== null && isDay(event.originalStartAt);
  return byDay ? toDateString(start) : start;
}

/**
 * What a ref names, as the renderer shows it (`events.getInstance`): what `resolve` finds, and
 * whether it is cancelled: sync removed the event it resolves to (its link `removed`), or the
 * instance is no longer one its event has, as links to it are kept:
 *
 * - the series' occurrence at that start was cancelled (an event_exceptions row);
 * - the series ended before that start, and it has no override there (a "This and following"
 *   delete or a split ended the series; a mention in a note's text still names it, as mentions are
 *   never rewritten);
 * - the series' rule no longer makes that start, and it has no override there: the series' time
 *   changed (its occurrences and their links moved, in DevBrain or by sync, but a mention, which is
 *   never rewritten, still names the old start), or its rule did. This one is also `notInSeries`,
 *   so it is shown as no longer in the series rather than as cancelled: nobody cancelled it;
 * - a one-off named with a start other than its original start (an occurrence of a series that
 *   lost its rule, which a mention or a link sync kept still names). This one is also
 *   `notInSeries`: the event no longer repeats, so nobody cancelled it either.
 *
 * The ref may come from a link in a note's text, so its start is read as `linkedStart` reads one.
 */
export function instanceOf(db: Db, ref: EventRefInput): EventInstance {
  const named = ref.originalStart;
  const at = named === undefined ? undefined : linkedStart(eventById(db, ref.eventId), named);
  const { event, start, end } = resolve(db, { eventId: ref.eventId, originalStart: at });
  const series = at !== undefined && event.recurrenceRule !== null;
  const cancelledInSeries =
    series && (isCancelled(db, event.id, at) || seriesEndedBefore(event, at));
  const notInSeries = series && !cancelledInSeries && !seriesHasStart(event, at);
  const goneOneOff =
    at !== undefined &&
    event.recurrenceRule === null &&
    event.seriesId === null &&
    event.originalStartAt !== null &&
    !sameInstanceStart(event.originalStartAt, at);
  return {
    event,
    start,
    end,
    ...(at !== undefined && { originalStart: at }),
    cancelled:
      event.external?.state === LinkState.REMOVED || cancelledInSeries || notInSeries || goneOneOff,
    ...((notInSeries || goneOneOff) && { notInSeries: true }),
  };
}

// whether the series' rule ends before `at`; a rule rrule cannot expand is taken to go on
function seriesEndedBefore(series: Event, at: InstanceStart): boolean {
  try {
    return !hasOccurrenceFrom(seriesRule(series, series.recurrenceRule!), at);
  } catch {
    return false;
  }
}

/**
 * The link columns a note or task write stores, from its `linkedEventId` and `linkedEventOriginalStart`:
 * the ref they make, normalized (normalize, which throws what it refuses), or no link for a null
 * or missing id. A start without an id is refused: it names an instance of no event.
 */
export function linkColumns(
  db: Db,
  linkedEventId: EventId | null | undefined,
  linkedEventOriginalStart: InstanceStart | undefined,
): EventRefColumns {
  if (linkedEventId == null) {
    if (linkedEventOriginalStart !== undefined) {
      throw new InvalidInputError("An instance's start needs its event's id");
    }
    return columnsOf(null);
  }
  return columnsOf(
    normalize(db, { eventId: linkedEventId, originalStart: linkedEventOriginalStart }),
  );
}

/**
 * A list filter on a note's or task's event link (`notes.list`, `tasks.list`), as what the stored
 * columns must hold:
 *
 * - an id and a start: that instance;
 * - an id alone: every link with that id (a series' occurrences, or a one-off's one instance), or for
 *   an override, that occurrence (its series and original start);
 * - a null id: no link (a start is then refused).
 *
 * It refuses nothing else, so a filter on a ref nothing could store (a day for a timed event's
 * instance) matches nothing. Returns undefined when the filter has no event link.
 */
export function linkFilter(
  db: Db,
  eventId: EventId | null | undefined,
  start: InstanceStart | undefined,
): { linkedEventId: EventId | null; linkedEventOriginalStart?: InstanceStart } | undefined {
  if (eventId == null) {
    if (start !== undefined)
      throw new InvalidInputError("An instance's start needs its event's id");
    return eventId === null ? { linkedEventId: null } : undefined;
  }
  const row = db
    .select({
      seriesId: events.seriesId,
      originalStartInstant: events.originalStartInstant,
      originalStartDate: events.originalStartDate,
    })
    .from(events)
    .where(eq(events.id, eventId))
    .get();
  if (row?.seriesId) {
    return {
      linkedEventId: row.seriesId,
      linkedEventOriginalStart: start ?? originalStartOf(row)!,
    };
  }
  return start === undefined
    ? { linkedEventId: eventId }
    : { linkedEventId: eventId, linkedEventOriginalStart: start };
}

/** The notes and tasks whose event link a write moved or cleared, for their services to announce. */
export interface LinkChanges {
  noteIds: NoteId[];
  taskIds: TaskId[];
}

export function noLinkChanges(): LinkChanges {
  return { noteIds: [], taskIds: [] };
}

/** Adds `more` to `into`, each id once, and returns `into`. */
export function addLinkChanges(into: LinkChanges, more: LinkChanges): LinkChanges {
  for (const id of more.noteIds) if (!into.noteIds.includes(id)) into.noteIds.push(id);
  for (const id of more.taskIds) if (!into.taskIds.includes(id)) into.taskIds.push(id);
  return into;
}

export function hasLinkChanges(changes: LinkChanges): boolean {
  return changes.noteIds.length > 0 || changes.taskIds.length > 0;
}

/**
 * Moves the note and task links that name `from` to name `to`, for a write that gives an instance
 * to another event or another start (docs/calendar/occurrence-links.md, "Keeping refs on their
 * occurrence"). Run in that write's transaction. Returns the notes and tasks it moved.
 *
 * An instance has one note, so a note is moved only when `to` has none: one that would meet
 * another stays on `from`, where resolve still finds what it names. A ref is never dropped.
 */
export function moveRefs(db: Db, from: EventRef, to: EventRef): LinkChanges {
  if (from.eventId === to.eventId && sameInstanceStart(from.originalStart, to.originalStart)) {
    return noLinkChanges();
  }
  const other = alias(notes, 'other');
  const noteIds = db
    .update(notes)
    .set(columnsOf(to))
    .where(
      and(
        eq(notes.linkedEventId, from.eventId),
        startIs(linkStartColumns(notes), from.originalStart),
        notExists(
          db
            .select({ id: other.id })
            .from(other)
            .where(
              and(
                eq(other.linkedEventId, to.eventId),
                startIs(linkStartColumns(other), to.originalStart),
              ),
            ),
        ),
      ),
    )
    .returning({ id: notes.id })
    .all()
    .map((row) => row.id);
  const taskIds = db
    .update(tasks)
    .set(columnsOf(to))
    .where(
      and(
        eq(tasks.linkedEventId, from.eventId),
        startIs(linkStartColumns(tasks), from.originalStart),
      ),
    )
    .returning({ id: tasks.id })
    .all()
    .map((row) => row.id);
  return { noteIds, taskIds };
}

/**
 * Moves the links to the occurrences of `fromId` that start at `starts` onto `toId`, each start
 * shifted by `shift`: a "This and following" edit, whose later occurrences move as its rows and
 * cancellations do. Within one event (the series updated in place), a start may shift onto another
 * one being moved, so the starts are moved in the order that leaves each target empty when it is
 * reached: the latest first when they move later, the earliest first when earlier.
 */
export function shiftRefs(
  db: Db,
  fromId: EventId,
  toId: EventId,
  starts: InstanceStart[],
  shift: (at: InstanceStart) => InstanceStart,
): LinkChanges {
  const moves = starts
    .map((start) => ({ from: start, to: shift(start) }))
    .filter((move) => fromId !== toId || !sameInstanceStart(move.from, move.to));
  const later = moves.some((move) => compareInstanceStarts(move.to, move.from) > 0);
  moves.sort((a, b) =>
    later ? compareInstanceStarts(b.from, a.from) : compareInstanceStarts(a.from, b.from),
  );
  const changes = noLinkChanges();
  for (const move of moves) {
    addLinkChanges(
      changes,
      moveRefs(
        db,
        { eventId: fromId, originalStart: move.from },
        { eventId: toId, originalStart: move.to },
      ),
    );
  }
  return changes;
}

/**
 * The original starts the note and task links to a series' occurrences name, each once, in time
 * order: those `where` keeps, or all of them.
 */
export function linkedStarts(
  db: Db,
  seriesId: EventId,
  where: (start: InstanceStart) => boolean = () => true,
): InstanceStart[] {
  const starts = new Map<string, InstanceStart>();
  for (const table of [notes, tasks] as const) {
    db.selectDistinct({
      instant: table.linkedEventOriginalStartInstant,
      date: table.linkedEventOriginalStartDate,
    })
      .from(table)
      .where(eq(table.linkedEventId, seriesId))
      .all()
      .forEach(({ instant, date }) => {
        const start = startOf(instant, date)!;
        starts.set(instanceStartKey(start), start);
      });
  }
  return [...starts.values()].filter(where).sort(compareInstanceStarts);
}

/**
 * Whether a note or a task links to the `events` row a query is on, as SQL: by its id (a one-off, or
 * any occurrence of a series), or for an override, by its series and original start. What sync and
 * disconnect keep an event for rather than delete it.
 */
export function isLinked(db: Db): SQL {
  return or(
    ...[notes, tasks].flatMap((table) => [
      exists(db.select({ id: table.id }).from(table).where(eq(table.linkedEventId, events.id))),
      exists(
        db
          .select({ id: table.id })
          .from(table)
          .where(
            and(
              eq(table.linkedEventId, events.seriesId),
              sameStart(linkStartColumns(table), EVENT_START),
            ),
          ),
      ),
    ]),
  )!;
}

/**
 * Clears the note and task links to any instance of these events, before they are deleted. Returns
 * the notes and tasks it unlinked.
 */
export function clearRefs(db: Db, eventIds: EventId[]): LinkChanges {
  if (eventIds.length === 0) return noLinkChanges();
  return clearLinks(db, eventIds);
}

/** Clears the note and task links to one instance: an occurrence deleted on its own ("This event"). */
export function clearRef(db: Db, ref: EventRef): LinkChanges {
  return clearLinks(db, [ref.eventId], ref.originalStart);
}

// clears the note and task links to these events: every instance, or only the one at `start`
function clearLinks(db: Db, eventIds: EventId[], start?: InstanceStart): LinkChanges {
  const noteIds = db
    .update(notes)
    .set(columnsOf(null))
    .where(
      and(
        inArray(notes.linkedEventId, eventIds),
        start !== undefined ? startIs(linkStartColumns(notes), start) : undefined,
      ),
    )
    .returning({ id: notes.id })
    .all()
    .map((row) => row.id);
  const taskIds = db
    .update(tasks)
    .set(columnsOf(null))
    .where(
      and(
        inArray(tasks.linkedEventId, eventIds),
        start !== undefined ? startIs(linkStartColumns(tasks), start) : undefined,
      ),
    )
    .returning({ id: tasks.id })
    .all()
    .map((row) => row.id);
  return { noteIds, taskIds };
}

/**
 * The original start of a series' first occurrence: its own (its start, or for an all-day series
 * its start date) when its rule makes an occurrence there, else the first the rule makes after (a
 * series made on a Wednesday that repeats on Mondays). Its own when the rule makes none, or can't
 * be expanded.
 */
export function firstOccurrenceStart(
  series: Pick<Event, 'recurrenceRule' | 'startAt' | 'allDay' | 'startDate' | 'timeZone'>,
): InstanceStart {
  const rule = series.recurrenceRule!;
  const own = ownInstanceStart(series);
  if (madeByRule(rule, series, own)) return own;
  try {
    const from = drawnStart(own);
    const until = new Date(from.getTime() + 2 * 366 * 24 * 60 * 60 * 1000);
    return instanceStarts(seriesRule(series, rule), from, until)[0] ?? own;
  } catch {
    return own;
  }
}

// the event with its details, or NotFoundError
function eventById(db: Db, id: EventId): Event {
  const row = db.select().from(events).where(eq(events.id, id)).get();
  if (!row) throw new NotFoundError(id);
  return withEventDetails(db, [row])[0];
}

// the id of the series' override for the occurrence at `at`, if it has one
function occurrenceRowAt(db: Db, seriesId: EventId, at: InstanceStart): EventId | undefined {
  return db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.seriesId, seriesId), startIs(EVENT_START, at)))
    .get()?.id;
}

// whether the series' occurrence at `at` was cancelled
function isCancelled(db: Db, seriesId: EventId, at: InstanceStart): boolean {
  return (
    db
      .select({ seriesId: eventExceptions.seriesId })
      .from(eventExceptions)
      .where(and(eq(eventExceptions.seriesId, seriesId), startIs(EXCEPTION_START, at)))
      .get() !== undefined
  );
}

// whether the rule makes an occurrence at `at`; a synced rule rrule cannot expand makes none
function madeByRule(
  rule: string,
  series: Parameters<typeof isOccurrence>[1],
  at: InstanceStart,
): boolean {
  try {
    return isOccurrence(rule, series, at);
  } catch {
    return false;
  }
}
