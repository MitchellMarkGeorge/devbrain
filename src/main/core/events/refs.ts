import type { EventId } from '@common/ids';
import {
  LinkState,
  type Event,
  type EventInstance,
  type EventRef,
  type OriginalStart,
} from '@common/types';
import {
  originalStartToDate,
  formatOriginalStart,
  isDayStart,
  type AllDayFields,
  originalStartOf,
  sameOriginalStart,
} from '@common/original-starts';
import {
  hasOccurrenceFrom,
  originalStartsBetween,
  seriesRule,
  type Occurrence,
} from '@common/recurrence';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../shared/db';
import { toDateString } from '../shared/dates';
import { InvalidInputError, NotFoundError } from '../shared/errors';
import { isOccurrence, seriesHasStart } from './recurrence';
import { withAllDayDates } from './model';
import { withEventDetails } from './details';
import { slotOf } from './timing';

// Refs to events: how a note or a task names the instance it is for (EventRef,
// docs/calendar/occurrence-links.md). An instance is named by its event and its original start, the
// start it was scheduled at, which moving it never changes:
//
// - an occurrence of a series: the series, and the start its rule gives the occurrence. One that
//   has a row (`seriesId`, `originalStartAt`) is still named by its series, so its ref doesn't
//   change when it gets one;
// - a one-off: the event, and the start it was made with (`events.originalStartAt`).
//
// An original start is an OriginalStart: a day for an all-day event's occurrence, an instant for a
// timed one's (stored as text, schema/utils.ts's originalStart, and matched by equality). A start of
// the other kind identifies nothing of the event's: normalize refuses it.
//
// Everything here is synchronous, so it runs inside a transaction too (`db` can be one).

/**
 * A ref as a caller may give it: an event and the instance's original start, or an event alone
 * when it is an instance itself (a one-off, or an override), whose start core fills in.
 */
export interface EventRefInput {
  eventId: EventId;
  originalStart?: OriginalStart;
}

/** A ref as the two columns a note or a task stores it in; both null for no link. */
export interface EventRefColumns {
  linkedEventId: EventId | null;
  linkedEventOriginalStart: OriginalStart | null;
}

/** The ref two link columns hold, or null for no link. */
export function refOf(columns: EventRefColumns): EventRef | null {
  if (columns.linkedEventId === null || columns.linkedEventOriginalStart === null) return null;
  return { eventId: columns.linkedEventId, originalStart: columns.linkedEventOriginalStart };
}

/** A ref as the columns it is stored in; null clears the link. */
export function columnsOf(ref: EventRef | null): EventRefColumns {
  if (ref === null) return { linkedEventId: null, linkedEventOriginalStart: null };
  return { linkedEventId: ref.eventId, linkedEventOriginalStart: ref.originalStart };
}

/**
 * A ref in normal form, for a note or task link to store: an event (a one-off or a series) and
 * the instance's original start. Throws NotFoundError when the event does not exist, and
 * InvalidInputError for what a link may not name:
 *
 * - a series: the start is required, must not be cancelled (an event_exceptions row), and must be
 *   one of its occurrences: one its rule makes (isOccurrence: a day for an all-day series, an
 *   instant for a timed one), or an override's `originalStartAt` (one edited before the rule
 *   changed). The ref is the series and that start.
 * - an override: it becomes its series and the row's original start.
 * - a one-off: it is the event and its original start.
 *
 * For a row or a one-off, a start given must be its original start.
 */
export function normalize(db: Db, input: EventRefInput): EventRef {
  const row = db
    .select({
      id: events.id,
      recurrenceRule: events.recurrenceRule,
      seriesId: events.seriesId,
      originalStartAt: events.originalStartAt,
      startAt: events.startAt,
      endAt: events.endAt,
      allDay: events.allDay,
      startDate: events.startDate,
      endDate: events.endDate,
      timeZone: events.timeZone,
    })
    .from(events)
    .where(eq(events.id, input.eventId))
    .get();
  if (!row) throw new NotFoundError(input.eventId);
  const event = withAllDayDates(row);

  if (event.recurrenceRule === null) {
    // an instance itself: an override is named by its series, a one-off by itself
    const start = event.originalStartAt!;
    const given = input.originalStart;
    if (given !== undefined && !sameOriginalStart(given, start)) {
      throw new InvalidInputError(
        `Not the original start of ${event.id}: ${formatOriginalStart(given)}`,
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
      `The meeting was deleted: ${event.id} at ${formatOriginalStart(start)}`,
    );
  }
  if (!occurrenceRowAt(db, event.id, start) && !madeByRule(event.recurrenceRule, event, start)) {
    throw new InvalidInputError(`Not a meeting of ${event.id}: ${formatOriginalStart(start)}`);
  }
  return { eventId: event.id, originalStart: start };
}

/**
 * What a ref names, to show it: the event, and where that instance starts and ends now.
 *
 * - A series and a start: the override when it has one, found by `(seriesId,
 *   originalStartAt)`; otherwise the series, at the slot `start` has in it (its length from
 *   `start`, or for an all-day series as many days), as the calendar expands it. The start is not
 *   checked against the rule here; instanceOf says whether the series still has it.
 * - Any other event (a one-off, or a row, as a link in a note's file may name one): the event as it
 *   is now, wherever it has moved.
 *
 * An all-day event is where its dates are here, whatever zone it was written in.
 * Throws NotFoundError when the event does not exist.
 */
export function resolve(db: Db, ref: EventRefInput): Occurrence {
  const event = eventById(db, ref.eventId);
  if (event.recurrenceRule === null || ref.originalStart === undefined) {
    return { event, ...startAndEndOf(event) };
  }
  const rowId = occurrenceRowAt(db, event.id, ref.originalStart);
  if (rowId) {
    const row = eventById(db, rowId);
    return { event: row, ...startAndEndOf(row) };
  }
  const slot = slotOf(event, ref.originalStart);
  return { event, start: slot.startAt, end: slot.endAt };
}

// the times an event is shown at: a timed one's instants, an all-day one's dates in the zone the
// app runs in now (withAllDayDates)
function startAndEndOf(event: Event): { start: Date; end: Date } {
  return { start: event.startAt, end: event.endAt };
}

/**
 * The original start a link in a note's or an event's text holds, given the event it links: the
 * start as written, except that an instant given for an all-day event's occurrence is read as the
 * day it falls on here. Links to all-day occurrences were written that way before they had a form
 * of their own (`…/20260605`), and nothing rewrites a note's file, so an old link still identifies
 * its day where it was written (the same zone assumption as migration 0045). Only for a link's start:
 * a ref from anywhere else is taken as it is.
 */
export function originalStartOfLink(
  event: Pick<Event, 'allDay' | 'startDate' | 'recurrenceRule' | 'originalStartAt'>,
  start: OriginalStart,
): OriginalStart {
  if (isDayStart(start)) return start;
  const byDay =
    event.recurrenceRule !== null
      ? event.allDay
      : event.originalStartAt !== null && isDayStart(event.originalStartAt);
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
 * The ref may come from a link in a note's text, so its start is read as `originalStartOfLink` reads one,
 * and returned as `originalStart`.
 */
export function instanceOf(db: Db, ref: EventRefInput): EventInstance {
  const written = ref.originalStart;
  const at =
    written === undefined ? undefined : originalStartOfLink(eventById(db, ref.eventId), written);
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
    !sameOriginalStart(event.originalStartAt, at);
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
function seriesEndedBefore(series: Event, at: OriginalStart): boolean {
  try {
    return !hasOccurrenceFrom(seriesRule(series, series.recurrenceRule!), at);
  } catch {
    return false;
  }
}

/**
 * The original start of a series' first occurrence: its own (its start, or for an all-day series
 * its start date) when its rule makes an occurrence there, else the first the rule makes after (a
 * series made on a Wednesday that repeats on Mondays). Its own when the rule makes none, or can't
 * be expanded.
 */
export function firstOccurrenceStart(
  series: AllDayFields & Pick<Event, 'recurrenceRule' | 'startAt' | 'timeZone'>,
): OriginalStart {
  const rule = series.recurrenceRule!;
  const own = originalStartOf(series);
  if (madeByRule(rule, series, own)) return own;
  try {
    const from = originalStartToDate(own);
    const until = new Date(from.getTime() + 2 * 366 * 24 * 60 * 60 * 1000);
    return originalStartsBetween(seriesRule(series, rule), from, until)[0] ?? own;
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
function occurrenceRowAt(db: Db, seriesId: EventId, at: OriginalStart): EventId | undefined {
  return db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.seriesId, seriesId), eq(events.originalStartAt, at)))
    .get()?.id;
}

// whether the series' occurrence at `at` was cancelled
function isCancelled(db: Db, seriesId: EventId, at: OriginalStart): boolean {
  return (
    db
      .select({ seriesId: eventExceptions.seriesId })
      .from(eventExceptions)
      .where(and(eq(eventExceptions.seriesId, seriesId), eq(eventExceptions.originalStartAt, at)))
      .get() !== undefined
  );
}

// whether the rule makes an occurrence at `at`; a synced rule rrule cannot expand makes none
function madeByRule(
  rule: string,
  series: Parameters<typeof isOccurrence>[1],
  at: OriginalStart,
): boolean {
  try {
    return isOccurrence(rule, series, at);
  } catch {
    return false;
  }
}
