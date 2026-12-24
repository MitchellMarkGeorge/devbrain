import { CalendarId, EventId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, inArray, not, sql, eq, gt, gte, isNotNull, lte, or } from 'drizzle-orm';
import type { Db } from '../shared/db';
import { CalendarSummary, DayRange, Event, OriginalStart, LinkState } from '@common/types';
import { compareOriginalStarts } from '@common/original-starts';
import { withAllDayDates, type EventRecord } from './model';
import { hasLinkInState, withExternalRefs } from '../integrations/external-refs';
import { toDateString } from '../shared/dates';

// Event rows as the events core returns: with their calendar, external link and, for a series,
// the occurrences it no longer has, each read for a whole page in one query.

// An event row as the read model (withAllDayDates): its `calendar`, `external`, `exdates` and
// `overrideStarts`, each in one batched lookup.
// Shared with services that write an event column of their own, such as FavoritesService.
// Synchronous, so it also runs inside a transaction (`db` can be one).
export function withEventDetails(db: Db, rows: EventRecord[]): Event[] {
  const { exdates, overrideStarts } = exdatesOf(
    db,
    rows.filter((row) => row.recurrenceRule !== null).map((row) => row.id),
  );
  const calendarsById = calendarSummaries(db, [...new Set(rows.map((row) => row.calendarId))]);
  const withExternal = withExternalRefs(db, rows.map(withAllDayDates));
  return withExternal.map((row) => ({
    ...row,
    calendar: calendarsById.get(row.calendarId)!,
    exdates: exdates.get(row.id) ?? [],
    overrideStarts: overrideStarts.get(row.id) ?? [],
  }));
}

/**
 * The overrides of these series that may occur in the range, on any calendar, less those sync
 * removed, as events.
 */
export function overridesBetween(db: Db, seriesIds: EventId[], { start, end }: DayRange): Event[] {
  if (seriesIds.length === 0) return [];
  const rows = db
    .select()
    .from(events)
    .where(
      and(
        inArray(events.seriesId, seriesIds),
        inRange(start, end),
        not(hasLinkInState('event', events.id, LinkState.REMOVED)),
      ),
    )
    .all();
  return withEventDetails(db, rows);
}

// the calendars events belong to, as their events show them; every event has one (a foreign key)
function calendarSummaries(db: Db, ids: CalendarId[]): Map<CalendarId, CalendarSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: calendars.id, name: calendars.name, color: calendars.color })
    .from(calendars)
    .where(inArray(calendars.id, ids))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * What each series no longer has, as FullCalendar's exdate: its cancelled occurrences, and the
 * original starts of its overrides (moved or edited, removed or not), in time order. And apart,
 * `overrideStarts`: the original starts of its overrides still on the calendar (not removed by
 * sync), occurrences it still has though they are drawn from their own rows.
 */
function exdatesOf(
  db: Db,
  seriesIds: EventId[],
): {
  exdates: Map<EventId, OriginalStart[]>;
  overrideStarts: Map<EventId, OriginalStart[]>;
} {
  const exdates = new Map<EventId, OriginalStart[]>();
  const overrideStarts = new Map<EventId, OriginalStart[]>();
  if (seriesIds.length === 0) return { exdates, overrideStarts };
  const add = (to: Map<EventId, OriginalStart[]>, seriesId: EventId, at: OriginalStart) =>
    to.set(seriesId, [...(to.get(seriesId) ?? []), at]);

  // the cancelled occurrences
  const cancelled = db
    .select()
    .from(eventExceptions)
    .where(inArray(eventExceptions.seriesId, seriesIds))
    .all();
  // the moved or edited occurrences, by the start each replaces
  const occurrences = db
    .select({
      seriesId: events.seriesId,
      originalStartAt: events.originalStartAt,
      removed: sql<number>`${hasLinkInState('event', events.id, LinkState.REMOVED)}`.mapWith(
        Boolean,
      ),
    })
    .from(events)
    .where(inArray(events.seriesId, seriesIds))
    .all();

  for (const row of cancelled) add(exdates, row.seriesId, row.originalStartAt);
  for (const row of occurrences) {
    const start = row.originalStartAt!;
    add(exdates, row.seriesId!, start);
    if (!row.removed) add(overrideStarts, row.seriesId!, start);
  }
  // the lists arrive one after the other, so each series' starts are put in time order
  for (const starts of [...exdates.values(), ...overrideStarts.values()]) {
    starts.sort(compareOriginalStarts);
  }
  return { exdates, overrideStarts };
}

/**
 * The range filter of listForCalendar, in two parts, one per kind of event, each a range scan of
 * its own index (SQLite reads an OR of the two as the union of both scans):
 *
 * - A timed event by its instants, under `idx_events_start_at_id`.
 * - An all-day event by its dates, as the days the range covers in the zone the app runs in, under
 *   `idx_events_start_date_id`. It has no instants (shared/dates.ts): its days are the same in any
 *   zone, so it is read on the range's first and last day whatever zone it was written in.
 *
 * A non-recurring event must overlap the range; a series need only start by its end (see
 * listForCalendar).
 */
export function inRange(start: Date, end: Date) {
  // the days the range covers: from the one `start` is on to the one `end` is on
  const firstDate = toDateString(start);
  const lastDate = toDateString(end);
  return or(
    and(
      eq(events.allDay, false),
      lte(events.startAt, end),
      or(isNotNull(events.recurrenceRule), gte(events.endAt, start)),
    ),
    // the end date is exclusive
    and(
      eq(events.allDay, true),
      lte(events.startDate, lastDate),
      or(isNotNull(events.recurrenceRule), gt(events.endDate, firstDate)),
    ),
  );
}
