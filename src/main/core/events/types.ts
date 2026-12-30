import type { CalendarId, EventId, NoteId, TaskId } from '@common/ids';
import type { DateString, Event, EventKind, EventStatus, OriginalStart } from '@common/types';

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
  startDate?: DateString;
  endDate?: DateString;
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
 * occurrence FullCalendar expanded, that is its start (for an all-day series, the day it is shown
 * on); for a moved or edited override, its seriesId and originalStartAt.
 */
export interface OccurrenceRef {
  seriesId: EventId;
  originalStartAt: OriginalStart;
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
  startDate?: DateString;
  endDate?: DateString;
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

export interface CalendarRangeOptions {
  // only these calendars; every visible one when left out
  calendarIds?: CalendarId[];
}

// Fetches synced calendars' events from `from` on into the database, for a read that reaches back
// before the window sync keeps, and returns the calendars it saved events for: EventFetcher's
// fetchHistory, which the caller of a calendar read passes (Workspace.fetchHistory). It never
// rejects, and returns at once when the calendars already reach back that far.
export type FetchHistory = (from: Date, calendarIds?: CalendarId[]) => Promise<CalendarId[]>;

// What a write changed, sent on the workspace's changes once its rows are written: the IPC layer
// tells the renderer. `deleted` carries every row the delete removed: the event, and a series'
// overrides. `events_fetched` names the synced calendars whose older events a read fetched and saved
// (see listEventsForCalendar); applyEventPage indexed them as it saved them. `links_changed` names the
// notes and tasks whose event link a write moved to another event or start, or cleared, to keep it
// on its occurrence (docs/calendar/occurrence-links.md, "Keeping refs on their occurrence"), as a
// deleted task names the notes it unlinked: the ChangeTracker refetches notes and tasks for it. It
// comes after the write's other changes.
export type EventChange =
  | { type: 'created'; event: Event }
  | { type: 'updated'; event: Event }
  | { type: 'deleted'; eventIds: EventId[] }
  | { type: 'events_fetched'; calendarIds: CalendarId[] }
  | { type: 'links_changed'; noteIds: NoteId[]; taskIds: TaskId[] };
