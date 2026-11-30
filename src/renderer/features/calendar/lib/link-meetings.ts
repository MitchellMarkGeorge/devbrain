import { DateTime } from 'luxon';
import type { EventId } from '@common/ids';
import { meetingToLink } from '@common/meetings';
import { occurrencesBetween } from '@common/recurrence';
import type { Event } from '@common/types';
import type { DayRange } from './range';

// What a link picker (a task's Link to ›, a note's Link) offers of the calendar and what each
// pick links (docs/calendar/meeting-links.md, "Link pickers"): choosing what a task or note is for
// is choosing a meeting, by when it is.

/**
 * What a picked event links: one instance, an `EventRef` as a note's or task's link holds it. For
 * a meeting of a series, the series and the meeting's original start, never a series alone.
 */
export interface EventLink {
  linkedEventId: EventId;
  linkedEventOriginalStart: Date;
}

/** The days a picker lists meetings over while nothing is typed: the last week and the next four. */
export function linkRange(now: Date): DayRange {
  const day = DateTime.fromJSDate(now).startOf('day');
  return { start: day.minus({ days: 7 }).toJSDate(), end: day.plus({ weeks: 4 }).toJSDate() };
}

/** One meeting a picker lists: the event it is drawn from, where it starts, and what it links. */
export interface MeetingToPick {
  /** the event and its start, unique among the meetings listed */
  key: string;
  /** the series, a meeting's row or a one-off: what the row draws (title, colour) */
  event: Event;
  /** where the meeting starts now */
  start: Date;
  link: EventLink;
}

/**
 * The meetings `events` (what `events.listForCalendar` reads for `range`) have in `range`, in time
 * order: each series expanded, a meeting with a row of its own drawn from that row at its own
 * time, and cancelled meetings left out, as the calendar draws them (`occurrencesBetween`).
 */
export function meetingsToPick(events: readonly Event[], range: DayRange): MeetingToPick[] {
  return events
    .flatMap((event) => occurrencesBetween(event, range.start, range.end))
    .map(({ event, start }) => ({
      key: `${event.id}:${start.getTime()}`,
      event,
      start,
      link: instanceLink(event, start),
    }))
    .sort(
      (a, b) =>
        a.start.getTime() - b.start.getTime() ||
        a.event.title.localeCompare(b.event.title) ||
        a.key.localeCompare(b.key),
    );
}

/**
 * The link to the instance of `event` starting at `start`: a series' meeting there by its
 * original start, a meeting's row by its series and original start, a one-off by its own.
 */
export function instanceLink(event: Event, start: Date): EventLink {
  if (event.recurrenceRule) return { linkedEventId: event.id, linkedEventOriginalStart: start };
  if (event.seriesId && event.originalStartAt) {
    return { linkedEventId: event.seriesId, linkedEventOriginalStart: event.originalStartAt };
  }
  return { linkedEventId: event.id, linkedEventOriginalStart: event.originalStartAt ?? start };
}

/**
 * The link a picked event makes when search found it, at any date: a series as one of its
 * meetings, today's, else the latest before today, else the next (`meetingToLink`); a meeting's
 * row or a one-off as itself.
 */
export function eventLinkOf(event: Event, now: Date): EventLink {
  return instanceLink(event, event.recurrenceRule ? meetingToLink(event, now) : event.startAt);
}
