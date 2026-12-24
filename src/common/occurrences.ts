import { DateTime } from 'luxon';
import {
  compareOriginalStarts,
  originalStartToDate,
  originalStartKey,
  originalStartOf,
} from './original-starts';
import { daysBetween, originalStartsBetween, seriesRule } from './recurrence';
import type { DayRange, Event, OriginalStart } from './types';

// Which occurrence of a repeating event is meant when nothing names one
// (docs/calendar/occurrence-links.md): the one a series opens on, the one a link picker links, and
// the occurrence before another, whose open tasks it offers. Terms as in docs/calendar/glossary.md.
// Rules about occurrences, built on the rule expansion in recurrence.ts; shared by the renderer and
// core (MentionService, for a series that mentions an item).
//
// Each returns an original start (OriginalStart: a day for an all-day series), and compares
// occurrences with a time (now, today) by the time each is shown at.

const DAY = 24 * 60 * 60 * 1000;

/**
 * The days an event's meetings are offered from, to open, link or mention
 * (docs/calendar/occurrence-links.md, "Search" and "Link pickers"): the last week and the next four,
 * around the day `now` is in. Core expands over it (a search's `withMeetings`,
 * `events.listMeetings`), so every caller is offered the same meetings.
 */
export function meetingRange(now: Date): DayRange {
  const day = DateTime.fromJSDate(now).startOf('day');
  return { start: day.minus({ days: 7 }).toJSDate(), end: day.plus({ weeks: 4 }).toJSDate() };
}

/**
 * The occurrence a series opens on when nothing names one (a search result, Recents, Favorites, a
 * mention of the series; docs/calendar/occurrence-links.md, decision 5): its next, counting one in
 * progress, or its last once it has ended. Its original start, the series' own start when its rule
 * makes none rrule can expand. A cancelled occurrence is passed over; an override
 * (`overrideStarts`) counts, by its original start.
 */
export function occurrenceToOpen(series: Event, now: Date): OriginalStart {
  return occurrenceNear(series, (starts) => {
    const length = occurrenceLength(series);
    return (
      starts
        .within(new Date(now.getTime() - length), addYears(now, 2))
        .find((start) => originalStartToDate(start).getTime() + length > now.getTime()) ??
      starts.within(seriesStart(series), now).at(-1)
    );
  });
}

/**
 * The occurrence a link picker links when a series is picked (docs/calendar/occurrence-links.md, "Link
 * pickers"): its occurrence today, or else the latest before today, or else the next. Its original
 * start, chosen as `occurrenceToOpen` chooses.
 */
export function occurrenceToLink(series: Event, now: Date): OriginalStart {
  return occurrenceNear(series, (starts) => {
    const today = DateTime.fromJSDate(now).startOf('day');
    const dayStart = today.toJSDate();
    const dayEnd = new Date(today.plus({ days: 1 }).toMillis() - 1);
    return (
      starts.within(dayStart, dayEnd)[0] ??
      starts.within(seriesStart(series), new Date(dayStart.getTime() - 1)).at(-1) ??
      starts.within(dayEnd, addYears(now, 2))[0]
    );
  });
}

/**
 * The occurrence before the one at `originalStart` (docs/calendar/occurrence-links.md, decision 3):
 * the latest earlier occurrence of the series that was not cancelled, by original start, an
 * override counted. Its original start, or undefined when there is none (the first occurrence, or
 * a rule that can't be expanded). The tasks still open from it are offered to an occurrence still
 * to come ("2 still open from Jun 16", with Move here).
 */
export function occurrenceBefore(
  series: Event,
  originalStart: OriginalStart,
): OriginalStart | undefined {
  const first = seriesStart(series);
  const at = originalStartToDate(originalStart);
  if (!series.recurrenceRule || at <= first) return undefined;
  try {
    const rule = seriesRule(series, series.recurrenceRule, cancelledStarts(series));
    const end = new Date(at.getTime() - 1);
    // the year before first, as the start of a long series is far back
    const yearBefore = DateTime.fromJSDate(at).minus({ years: 1 }).toJSDate();
    const recent = originalStartsBetween(rule, maxDate(first, yearBefore), end).at(-1);
    if (recent || yearBefore <= first) return recent;
    return originalStartsBetween(rule, first, end).at(-1);
  } catch {
    return undefined;
  }
}

function maxDate(a: Date, b: Date): Date {
  return a > b ? a : b;
}

// the time a series' first occurrence is shown at: an all-day series' start date here (its stored
// `startAt` is that date's midnight in the zone it was written in), else its start
function seriesStart(series: Event): Date {
  return originalStartToDate(originalStartOf(series));
}

// the original start `pick` chooses among those of the occurrences shown within a range, or the
// series' own when its rule makes none it can expand
function occurrenceNear(
  series: Event,
  pick: (starts: {
    within: (from: Date, to: Date) => OriginalStart[];
  }) => OriginalStart | undefined,
): OriginalStart {
  const own = originalStartOf(series);
  if (!series.recurrenceRule) return own;
  try {
    const rule = seriesRule(series, series.recurrenceRule, cancelledStarts(series));
    return pick({ within: (from, to) => originalStartsBetween(rule, from, to) }) ?? own;
  } catch {
    return own;
  }
}

/**
 * The original starts of the series' cancelled occurrences: its `exdates` but for its overrides
 * (`overrideStarts`), which it still has.
 */
export function cancelledStarts(series: Event): OriginalStart[] {
  const overrides = new Set(series.overrideStarts.map(originalStartKey));
  return series.exdates
    .filter((start) => !overrides.has(originalStartKey(start)))
    .sort(compareOriginalStarts);
}

// how long each occurrence of a series lasts, in milliseconds
function occurrenceLength(series: Event): number {
  if (series.allDay) return Math.max(1, daysBetween(series.startDate, series.endDate)) * DAY;
  return series.endAt.getTime() - series.startAt.getTime();
}

function addYears(at: Date, years: number): Date {
  return DateTime.fromJSDate(at).plus({ years }).toJSDate();
}
