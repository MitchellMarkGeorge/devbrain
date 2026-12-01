import type { CalendarId, EventId } from '../ids';
import type { ExternalRef } from './integrations';
import type { Model } from './shared';

// string values, as they are stored in the events table's text columns

export enum EventStatus {
  CONFIRMED = 'confirmed',
  TENTATIVE = 'tentative',
}

// what kind of time an event is, which the calendar draws differently
export enum EventKind {
  DEFAULT = 'default',
  FOCUS_TIME = 'focus_time',
  OUT_OF_OFFICE = 'out_of_office',
}

// the calendar's own answer to an invitation
export enum EventResponse {
  NEEDS_ACTION = 'needs_action',
  ACCEPTED = 'accepted',
  TENTATIVE = 'tentative',
  DECLINED = 'declined',
}

/**
 * What an override can change of its series, each followed from the series until a "This event"
 * edit changes it: its text and attributes, its `start` (moved from its place in the series) and
 * its `length` (longer or shorter than the series', or all-day when the series isn't, or the other
 * way round). Its calendar always follows its series'.
 */
export type OverridableField =
  | 'title'
  | 'description'
  | 'timeZone'
  | 'location'
  | 'status'
  | 'response'
  | 'kind'
  | 'meetingUrl'
  | 'color'
  | 'start'
  | 'length';

/**
 * An event, shaped so the calendar view can hand it to FullCalendar with little translation:
 *
 * - A timed event is the instants startAt and endAt.
 * - An all-day event is the dates startDate and endDate (YYYY-MM-DD, end exclusive), which are what
 *   FullCalendar takes for one. Its startAt and endAt are those dates at local midnight, kept so
 *   the range queries work for both kinds.
 * - A recurring series is one row: its first occurrence, recurrenceRule and timeZone. FullCalendar's
 *   rrule input is a DTSTART in timeZone followed by the rule, and its exdate input is exdates.
 * - A moved or edited occurrence of a series is its own row, with seriesId and originalStartAt.
 */
export interface Event extends Model<EventId> {
  calendarId: CalendarId;
  title: string;
  description: string | null;
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  // set exactly when allDay is
  startDate: string | null;
  endDate: string | null;
  // IANA zone the event is in, e.g. "America/New_York"; a series expands in it
  timeZone: string | null;
  location: string | null;
  // RFC 5545 lines (RRULE, EXRULE, RDATE, EXDATE) joined with \n, as the source wrote them; no
  // DTSTART, which is startAt in timeZone
  recurrenceRule: string | null;
  // on a moved or edited occurrence: its series, and the start it had in the series
  seriesId: EventId | null;
  // the start an instance is named by (EventRef), which moving it never changes: an occurrence's
  // start in its series, or a one-off's start when it was made. Null on a series
  originalStartAt: Date | null;
  status: EventStatus;
  response: EventResponse | null;
  kind: EventKind;
  meetingUrl: string | null;
  // the event's own colour; null means its calendar's
  color: string | null;
  // on a local override: what it changed of its series, which an "All events" edit leaves as it is;
  // it follows the series for the rest. Null on anything else: a series, a one-off, or a synced
  // override, which its provider sends whole
  overriddenFields?: OverridableField[] | null;
  // on an event read by its id to be drawn (`events.get`): its calendar's colour, so what draws one event
  // away from the calendar (a note's strip) needs no calendar read. Null for a calendar with
  // none. `color` stays the event's own, so the two can be told apart.
  calendarColor?: string | null;
  // set on every read
  // on a series: the starts of the occurrences it no longer has, cancelled or replaced by their
  // own row; empty for anything else
  exdates?: Date[];
  // on a series: the original starts of its overrides (occurrences moved or edited, with a row of
  // their own) still on the calendar: occurrences it still has though `exdates` lists them (see
  // docs/calendar/glossary.md). Empty for anything else. Set on every read, as `exdates` is
  overrideStarts?: Date[];
  // the link to the provider item it mirrors, or null for a local event
  external?: ExternalRef | null;
}

/**
 * The instance of an event a note or a task is for (see docs/calendar/occurrence-links.md): an event
 * and the instance's original start, the start it was scheduled at, which moving it never changes.
 *
 * - An occurrence of a series: the series, and the start its rule gives the occurrence. One that has
 *   its own row (edited or moved) is still named by its series and that start.
 * - A one-off: the event, and the start it was made with (`Event.originalStartAt`).
 *
 * Two refs to one instance are equal. A link never names a whole series.
 */
export interface EventRef {
  eventId: EventId;
  originalStart: Date;
}

/**
 * What an `EventRef` names, as it is now (`events.getInstance`): the event to show (an occurrence's
 * row when it has one, else the series or the one-off, with its calendar's colour) and where the
 * instance starts and ends. `cancelled`: it is no longer on the calendar but kept for what links
 * to it (see `EventSummary.cancelled`).
 */
export interface EventInstance {
  event: Event;
  start: Date;
  end: Date;
  // not on the calendar any more, but kept for what links to it (instanceOf in core/events/refs.ts)
  cancelled: boolean;
  // with `cancelled`: a local series' start its rule no longer makes, as its time or its rule
  // changed. Nobody cancelled it, so it is shown as no longer in the series
  notInSeries?: boolean;
}
