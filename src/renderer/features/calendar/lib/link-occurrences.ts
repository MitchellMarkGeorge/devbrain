import { DateTime } from 'luxon';
import type { EventId } from '@common/ids';
import { occurrenceToLink } from '@common/occurrences';
import { occurrencesBetween } from '@common/recurrence';
import type { Event } from '@common/types';
import type { DayRange } from './range';

// What a link picker (a task's Link to ›, a note's Link) offers of the calendar and what each
// pick links (docs/calendar/occurrence-links.md, "Link pickers"): choosing what a task or note is for
// is choosing an occurrence, by when it is. Terms as in docs/calendar/glossary.md.

/**
 * What a picked event links: one instance, an `EventRef` as a note's or task's link holds it. For
 * an occurrence, the series and the occurrence's original start, never a series alone.
 */
export interface EventLink {
  linkedEventId: EventId;
  linkedEventOriginalStart: Date;
}

/**
 * The days a picker lists occurrences over while nothing is typed: the last week and the next
 * four.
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

/**
 * The instances `events` (what `events.listForCalendar` reads for `range`) have in `range`, in time
 * order: each series expanded into its occurrences, an override drawn from its own row at its own
 * time, and cancelled occurrences left out, as the calendar draws them (`occurrencesBetween`).
 */
export function occurrencesToPick(events: readonly Event[], range: DayRange): OccurrenceToPick[] {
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
 * The link to the instance of `event` starting at `start`: a series' occurrence there by its
 * original start, an override by its series and original start, a one-off by its own.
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
 * occurrences, today's, else the latest before today, else the next (`occurrenceToLink`); an
 * override or a one-off as itself.
 */
export function eventLinkOf(event: Event, now: Date): EventLink {
  return instanceLink(event, event.recurrenceRule ? occurrenceToLink(event, now) : event.startAt);
}
