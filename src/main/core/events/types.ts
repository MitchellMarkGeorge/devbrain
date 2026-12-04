import type { CalendarId, EventId } from '@common/ids';
import type { Event, EventKind, EventStatus, InstanceStart } from '@common/types';

/**
 * An event as `events` stores it: the read model's fields but its original start, which is two
 * columns (core/shared/instance-starts.ts), and the details a read adds (`withEventDetails`).
 */
export type StoredEvent = Omit<
  Event,
  'originalStartAt' | 'exdates' | 'overrideStarts' | 'external' | 'calendarColor'
> & {
  originalStartInstant: Date | null;
  originalStartDate: string | null;
};

export interface CreateEventOptions {
  title: string;
  description?: string;
  // the default local calendar when left out; a synced calendar is refused
  calendarId?: CalendarId;
  startAt: Date;
  endAt: Date;
  allDay?: boolean;
  // for an all-day event: its dates, which override startAt and endAt. Left out, they are the
  // local days startAt and endAt fall on, endDate being the day after the last day touched
  startDate?: string;
  endDate?: string;
  // an IANA zone; the system zone when left out
  timeZone?: string;
  location?: string;
  // RFC 5545 RRULE, EXRULE, RDATE and EXDATE lines joined with \n, with at least one RRULE and no
  // DTSTART (startAt is the series' start); anything else is refused
  recurrenceRule?: string;
  status?: EventStatus;
  kind?: EventKind;
  meetingUrl?: string;
  color?: string;
}

/**
 * One occurrence of a series: the series, and the original start the occurrence has in it. For an
 * occurrence FullCalendar expanded, that is its start (for an all-day series, the day it is drawn
 * on); for a moved or edited override, its seriesId and originalStartAt.
 */
export interface OccurrenceRef {
  seriesId: EventId;
  originalStartAt: InstanceStart;
}

// what an occurrence write applies to: the occurrence alone, or it and every later one. The whole
// series is written by its own id with updateEvent and deleteEvent.
export type OccurrenceScope = 'this' | 'following';

export interface UpdateEventOptions {
  title?: string;
  description?: string;
  calendarId?: CalendarId;
  startAt?: Date;
  endAt?: Date;
  allDay?: boolean;
  startDate?: string;
  endDate?: string;
  // an IANA zone
  timeZone?: string;
  location?: string;
  // checked as on create; null turns a recurring event back into a one-off
  recurrenceRule?: string | null;
  status?: EventStatus;
  kind?: EventKind;
  // null removes the link
  meetingUrl?: string | null;
  color?: string | null;
}
