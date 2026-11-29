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
  originalStartAt: Date | null;
  status: EventStatus;
  response: EventResponse | null;
  kind: EventKind;
  meetingUrl: string | null;
  // the event's own colour; null means its calendar's
  color: string | null;
  // on an event read by its id to be drawn (`events.get`): its calendar's colour, so what draws one event
  // away from the calendar (a note's strip) needs no calendar read. Null for a calendar with
  // none. `color` stays the event's own, so the two can be told apart.
  calendarColor?: string | null;
  // set on every read
  // on a series: the starts of the occurrences it no longer has, cancelled or replaced by their
  // own row; empty for anything else
  exdates?: Date[];
  // the link to the provider item it mirrors, or null for a local event
  external?: ExternalRef | null;
}

/**
 * What a note, a task or a mention points at: an event, or one meeting of a repeating one (see
 * docs/calendar/meeting-links.md).
 *
 * - `{ eventId }`: a one-off, a meeting's own row (`seriesId` set), or a whole series.
 * - `{ eventId, start }`: the meeting of series `eventId` whose original start is `start`, which
 *   has no row of its own.
 *
 * In normal form, which every stored ref is in, a meeting that has a row is `{ eventId: rowId }`,
 * never its series and start, so each meeting has one ref and two refs compare by equality. Note
 * and task links never name a whole series.
 */
export type EventRef = { eventId: EventId } | { eventId: EventId; start: Date };
