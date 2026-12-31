import type { EventId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { events } from '@main/db/schema/events';
import { and, eq, inArray, isNull, not, or } from 'drizzle-orm';
import { meetingRange } from '@common/occurrences';
import {
  LinkState,
  type Event,
  type EventInstance,
  type EventMeetings,
  type SearchExclude,
} from '@common/types';
import { hasLinkInState } from '../integrations/refs';
import type { Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';
import { inRange, withEventDetails } from './details';
import { withMeetings } from './meetings';
import { instanceOf, type EventRefInput } from './refs';
import type { CalendarRangeOptions } from './types';

export function getEvent(db: Db, id: EventId): Event {
  const event = db.select().from(events).where(eq(events.id, id)).get();
  if (!event) throw new NotFoundError(id);
  return withEventDetails(db, [event])[0];
}

/**
 * The instance a ref names, to show it (`events.getInstance`): an override when it has one,
 * else the series at the occurrence's slot, or a one-off as it is now, and whether it is
 * cancelled (`instanceOf`). A series without a start is the series at its own start. Throws
 * NotFoundError for no such event.
 */
export function getEventInstance(db: Db, ref: EventRefInput): EventInstance {
  return instanceOf(db, ref);
}

export function getEventsByIds(db: Db, ids: EventId[]): Event[] {
  return withEventDetails(db, db.select().from(events).where(inArray(events.id, ids)).all());
}

/**
 * Every event of the visible calendars that may occur within [start, end], in one list: what the
 * calendar view hands FullCalendar for its visible range. Unpaginated, since a view's range is
 * bounded. Series come with their exdates.
 *
 * Recurring rows are returned un-expanded (their startAt/endAt, or an all-day series' dates, are
 * just the series' anchor occurrence, not every instance) and filtered loosely: a series can't
 * produce an occurrence before its own anchor start, but whether it's *still* recurring by
 * `start` depends on evaluating the rule's UNTIL/COUNT, which is left to FullCalendar's RRULE
 * expansion rather than reimplemented here. A long-ended series can be over-fetched harmlessly:
 * it expands to zero instances in range.
 *
 * Events whose provider item was cancelled or deleted (link state `removed`) are kept only for
 * the notes linked to them, and are left out of the calendar.
 *
 * So are the events of a synced calendar that is no longer selected: unticking one only flips
 * the flag, and its events stay stored until the next sync run deletes them, which may not
 * happen soon (offline, or an account that needs reconnecting). A local calendar is always read.
 *
 * It reads what the database has. Synced calendars are mirrored from EVENT_HISTORY_WINDOW_MS back,
 * so the calendar view reads through sync's readCalendarRange (core/sync/history.ts), which fetches
 * older events first when the range needs them.
 */
export function listEventsForCalendar(
  db: Db,
  start: Date,
  end: Date,
  options: CalendarRangeOptions = {},
): Event[] {
  const rows = db
    .select({ event: events })
    .from(events)
    .innerJoin(calendars, eq(calendars.id, events.calendarId))
    .where(
      and(
        inRange(start, end),
        eq(calendars.visible, true),
        // an unticked synced calendar's events stay stored until a sync run deletes them; they
        // leave the view at once
        or(eq(calendars.selected, true), isNull(calendars.sourceId)),
        options.calendarIds ? inArray(events.calendarId, options.calendarIds) : undefined,
        not(hasLinkInState('event', events.id, LinkState.REMOVED)),
      ),
    )
    .all();
  // ordered here, as an all-day event's start is worked out from its date (byStart)
  return withEventDetails(
    db,
    rows.map((row) => row.event),
  ).sort(byStart);
}

/**
 * The events `listEventsForCalendar` reads around `now` (`meetingRange`), each with its meetings
 * then: what a link picker lists while nothing is typed. An override is its own event here, whatever
 * its title, as it is drawn from its own row. `exclude.linkedFrom` leaves out the meetings any of those link to, as
 * a search does, and an event left with none. The routes read it through sync's readMeetings.
 */
export function listMeetings(
  db: Db,
  exclude: Pick<SearchExclude, 'linkedFrom'> = {},
  now: Date = new Date(),
): EventMeetings[] {
  const range = meetingRange(now);
  const listed = listEventsForCalendar(db, range.start, range.end);
  return withMeetings(db, listed, range, exclude.linkedFrom ?? []);
}

// the order listEventsForCalendar returns events in: by when each starts here (an all-day one at the
// start of its first day), then by id
function byStart(a: Event, b: Event): number {
  return a.startAt.getTime() - b.startAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
