import { DateTime } from 'luxon';
import type { EventId } from '@common/ids';
import { occurrenceToLink } from '@common/occurrences';
import type { DayRange, Event, EventMeetings, Meeting, OriginalStart } from '@common/types';
import { originalStartKey, originalStartOf, originalStartToDate } from '@common/original-starts';

// What a link picker (a task's Link to ›, a note's Link) and the editor's "@" menu offer of the
// calendar and what each pick links (docs/calendar/occurrence-links.md, "Link pickers" and
// "Mentions"): choosing what a task or note is for is choosing an occurrence, by when it is. Core
// expands the series (`search.search` with `meetingsBetween`, `events.listMeetings`); these pick
// which of the meetings to show. Terms as in docs/calendar/glossary.md. In `shared`, as the
// editor's host and ⌘K use it as well as the calendar feature.

/**
 * What a picked event links: one instance, an `EventRef` as a note's or task's link holds it. For
 * an occurrence, the series and the occurrence's original start, never a series alone.
 */
export interface EventLink {
  linkedEventId: EventId;
  linkedEventOriginalStart: OriginalStart;
}

/**
 * The days a series' meetings are offered from, by the link pickers, the "@" menu and ⌘K: the last
 * week and the next four.
 */
export function linkRange(now: Date): DayRange {
  const day = DateTime.fromJSDate(now).startOf('day');
  return { start: day.minus({ days: 7 }).toJSDate(), end: day.plus({ weeks: 4 }).toJSDate() };
}

/** One instance a picker lists: the event it is drawn from, where it starts, and what it links. */
export interface OccurrenceToPick {
  /** the event and its start, unique among those listed */
  key: string;
  /** the series, an override or a one-off: what the row draws (title, colour) */
  event: Event;
  /** where it starts now */
  start: Date;
  link: EventLink;
}

/** The meetings core lists (`events.listMeetings`) as a picker's rows, in time order. */
export function occurrencesToPick(listed: readonly EventMeetings[]): OccurrenceToPick[] {
  return listed
    .flatMap(({ event, meetings }) => meetings.map((meeting) => occurrenceToPick(event, meeting)))
    .sort(
      (a, b) =>
        a.start.getTime() - b.start.getTime() ||
        a.event.title.localeCompare(b.event.title) ||
        a.key.localeCompare(b.key),
    );
}

/** One of an event's meetings as a picker's row. */
export function occurrenceToPick(event: Event, meeting: Meeting): OccurrenceToPick {
  return {
    key: `${event.id}:${originalStartKey(meeting.originalStart)}`,
    event,
    start: meeting.startAt,
    link: instanceLink(event, meeting.originalStart),
  };
}

/**
 * The link to the occurrence of `event` with `originalStart`: a series' occurrence by that original
 * start (a day, for an all-day series), an override by its series and original start, a one-off
 * by its own.
 */
export function instanceLink(event: Event, originalStart: OriginalStart): EventLink {
  if (event.recurrenceRule) {
    return { linkedEventId: event.id, linkedEventOriginalStart: originalStart };
  }
  if (event.seriesId && event.originalStartAt) {
    return { linkedEventId: event.seriesId, linkedEventOriginalStart: event.originalStartAt };
  }
  return {
    linkedEventId: event.id,
    linkedEventOriginalStart: event.originalStartAt ?? originalStart,
  };
}

/** The next of a series' `meetings` (in time order), counting today's, then the one before it. */
export function meetingsAround(meetings: readonly Meeting[], now: Date): Meeting[] {
  const today = DateTime.fromJSDate(now).startOf('day').toJSDate();
  const next = meetings.find((meeting) => meeting.startAt >= today);
  const before = meetings.filter((meeting) => meeting.startAt < today).at(-1);
  return [next, before].filter((meeting) => meeting !== undefined);
}

/**
 * The meetings of a series the "@" menu offers in its place (docs/calendar/occurrence-links.md,
 * "Mentions"), of those a search over `linkRange` gives it: its next, counting today's, then the one
 * before it. When it has none in that range, the one a picker links (`occurrenceToLink`). Each with
 * its original start, which the link names, and where it starts now.
 */
export function meetingsToMention(
  series: Event,
  meetings: readonly Meeting[],
  now: Date,
): Meeting[] {
  const around = meetingsAround(meetings, now);
  if (around.length > 0) return around;
  const start = occurrenceToLink(series, now);
  return [{ originalStart: start, startAt: originalStartToDate(start) }];
}

/**
 * The link a picked event makes when search found it, at any date: a series as one of its
 * occurrences, today's, else the latest before today, else the next (`occurrenceToLink`); an
 * override or a one-off as itself.
 */
export function eventLinkOf(event: Event, now: Date): EventLink {
  return instanceLink(
    event,
    event.recurrenceRule ? occurrenceToLink(event, now) : originalStartOf(event),
  );
}
