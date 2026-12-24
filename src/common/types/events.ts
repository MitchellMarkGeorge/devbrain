import type { CalendarId, EventId } from '../ids';
import type { ExternalRef } from './integrations';
import type { CalendarSummary, DateString, Model } from './shared';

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
 * An event, shaped so the calendar view can hand it to FullCalendar with little translation:
 *
 * - A timed event is the instants startAt and endAt.
 * - An all-day event is the dates startDate and endDate (YYYY-MM-DD, end exclusive), which are what
 *   FullCalendar takes for one. Its startAt and endAt are the starts of those days in the zone the
 *   app runs in, worked out when it is read: the database stores the dates alone.
 * - A recurring series is one row: its first occurrence, recurrenceRule and timeZone. FullCalendar's
 *   rrule input is a DTSTART in timeZone followed by the rule, and its exdate input is exdates.
 * - A moved or edited occurrence of a series is its own row, with seriesId and originalStartAt.
 */
export type Event = EventFields & EventDetails & AllDayDates;

/**
 * An all-day event's dates, or none for a timed one: `startDate` and `endDate` are set exactly when
 * `allDay` is (the database's `all_day_dates` CHECK). Test `allDay` and the compiler knows which.
 */
export type AllDayDates =
  | { allDay: true; startDate: DateString; endDate: DateString }
  | { allDay: false; startDate: null; endDate: null };

interface EventFields extends Model<EventId> {
  calendarId: CalendarId;
  title: string;
  description: string | null;
  startAt: Date;
  endAt: Date;
  // IANA zone the event is in, e.g. "America/New_York"; a series expands in it
  timeZone: string | null;
  location: string | null;
  // RFC 5545 lines (RRULE, EXRULE, RDATE, EXDATE) joined with \n, as the source wrote them; no
  // DTSTART, which is startAt in timeZone
  recurrenceRule: string | null;
  // on a moved or edited occurrence: its series, and the start it had in the series
  seriesId: EventId | null;
  // the start an instance is named by (EventRef), which moving it never changes: an occurrence's
  // start in its series, or a one-off's start when it was made. A day for an all-day event's
  // instance (an override of an all-day series, an all-day one-off), else an instant. Null on a
  // series
  originalStartAt: OriginalStart | null;
  status: EventStatus;
  response: EventResponse | null;
  kind: EventKind;
  meetingUrl: string | null;
  // the event's own colour; null means its calendar's
  color: string | null;
}

/**
 * What every read of an event adds to its row (core's `withEventDetails`): it is never stored on
 * the event itself.
 */
export interface EventDetails {
  // its calendar: what draws an event shows its calendar's name and colour from here, never by
  // finding the calendar in `calendars.list`. `color` stays the event's own, so the two can be told
  // apart.
  calendar: CalendarSummary;
  // on a series: the original starts of the occurrences it no longer has, cancelled or replaced by
  // their own row (days, for an all-day series); empty for anything else
  exdates: OriginalStart[];
  // on a series: the original starts of its overrides (occurrences moved or edited, with a row of
  // their own) still on the calendar: occurrences it still has though `exdates` lists them (see
  // docs/calendar/glossary.md). Empty for anything else
  overrideStarts: OriginalStart[];
  // the link to the provider item it mirrors, or null for a local event
  external: ExternalRef | null;
}

/**
 * An original start (docs/calendar/occurrence-links.md): what identifies an occurrence of a
 * series, with the series, or a one-off, with the event. Its type says what it is, so nothing has
 * to guess:
 *
 * - a day (`DateString`, YYYY-MM-DD) for an all-day event's occurrence: the occurrence of an
 *   all-day series on that day, or an all-day one-off's first day. A day is the same day in any
 *   time zone, as an all-day event's dates are; it is shown from the start of that day where the
 *   app runs (`originalStartToDate`, src/common/original-starts.ts);
 * - an instant (`Date`) for a timed event's: the start the rule gave the occurrence, or the
 *   one-off's start when it was made.
 *
 * A day never identifies a timed event's occurrence, nor an instant an all-day one's.
 * `src/common/original-starts.ts` compares, sorts and converts them.
 */
export type OriginalStart = Date | DateString;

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
  originalStart: OriginalStart;
}

/** Days from `start` to `end`, the midnight after the last. */
export interface DayRange {
  start: Date;
  end: Date;
}

/**
 * One occurrence of an event as a list of its meetings holds it: the original start that names it
 * (with the event, or its series, an EventRef), and when it starts now, a moved one at its new time.
 */
export interface Meeting {
  originalStart: OriginalStart;
  startAt: Date;
}

/**
 * An event with its meetings around now, in time order (`events.listMeetings`): a series'
 * occurrences less its overrides, which are events of their own here, or the one meeting an override
 * or a one-off is.
 */
export interface EventMeetings {
  event: Event;
  meetings: Meeting[];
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
  // the original start the instance was read by, as core reads a link's (a day, for an all-day
  // event's instance, even when the link was written with that day's local midnight); absent when
  // none was given
  originalStart?: OriginalStart;
  // not on the calendar any more, but kept for what links to it (instanceOf in core/events/refs.ts)
  cancelled: boolean;
  // with `cancelled`: a series' start its rule no longer makes, as its time or its rule
  // changed. Nobody cancelled it, so it is shown as no longer in the series
  notInSeries?: boolean;
}
