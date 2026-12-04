import { DateTime } from 'luxon';
import { drawnStart, instanceStart, startName } from './all-day';
import { daysBetween, occurrenceStarts, seriesRule } from './recurrence';
import type { Event } from './types';

// Which occurrence of a repeating event is meant when nothing names one
// (docs/calendar/occurrence-links.md): the one a series opens on, the one a link picker links, and
// the occurrence before another, whose open tasks it offers. Terms as in docs/calendar/glossary.md.
// Rules about occurrences, built on the rule expansion in recurrence.ts; shared by the renderer and
// core (MentionService, for a series that mentions an item).
//
// Each returns an original start, the name of an occurrence (for an all-day series UTC midnight of
// its date, src/common/all-day.ts), and compares one with a time (now, a day) where it is drawn.

const DAY = 24 * 60 * 60 * 1000;

/**
 * The occurrence a series opens on when nothing names one (a search result, Recents, Favorites, a
 * mention of the series; docs/calendar/occurrence-links.md, decision 5): its next, counting one in
 * progress, or its last once it has ended. Its original start, the series' own start when its rule
 * makes none rrule can expand. A cancelled occurrence is passed over; an override
 * (`overrideStarts`) counts, by its original start.
 */
export function occurrenceToOpen(series: Event, now: Date): Date {
  return occurrenceNear(series, (starts) => {
    const length = occurrenceLength(series);
    return (
      starts
        .within(new Date(now.getTime() - length), addYears(now, 2))
        .find((name) => instanceStart(series, name).getTime() + length > now.getTime()) ??
      starts.within(drawnStart(series), now).at(-1)
    );
  });
}

/**
 * The occurrence a link picker links when a series is picked (docs/calendar/occurrence-links.md, "Link
 * pickers"): its occurrence today, or else the latest before today, or else the next. Its original
 * start, chosen as `occurrenceToOpen` chooses.
 */
export function occurrenceToLink(series: Event, now: Date): Date {
  return occurrenceNear(series, (starts) => {
    const today = DateTime.fromJSDate(now).startOf('day');
    const dayStart = today.toJSDate();
    const dayEnd = new Date(today.plus({ days: 1 }).toMillis() - 1);
    return (
      starts.within(dayStart, dayEnd)[0] ??
      starts.within(drawnStart(series), new Date(dayStart.getTime() - 1)).at(-1) ??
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
export function occurrenceBefore(series: Event, originalStart: Date): Date | undefined {
  if (!series.recurrenceRule || originalStart <= startName(series)) return undefined;
  try {
    const rule = seriesRule(series, series.recurrenceRule, cancelledStarts(series));
    // the range is in drawn starts, the series' own and this occurrence's
    const first = drawnStart(series);
    const at = instanceStart(series, originalStart);
    const end = new Date(at.getTime() - 1);
    // the year before first, as the start of a long series is far back
    const yearBefore = DateTime.fromJSDate(at).minus({ years: 1 }).toJSDate();
    const recent = occurrenceStarts(rule, maxDate(first, yearBefore), end).at(-1);
    if (recent || yearBefore <= first) return recent;
    return occurrenceStarts(rule, first, end).at(-1);
  } catch {
    return undefined;
  }
}

function maxDate(a: Date, b: Date): Date {
  return a > b ? a : b;
}

// the original start `pick` chooses among those of the occurrences drawn within a range, or the
// series' own when its rule makes none it can expand
function occurrenceNear(
  series: Event,
  pick: (starts: { within: (from: Date, to: Date) => Date[] }) => Date | undefined,
): Date {
  if (!series.recurrenceRule) return series.startAt;
  const own = startName(series);
  try {
    const rule = seriesRule(series, series.recurrenceRule, cancelledStarts(series));
    return pick({ within: (from, to) => occurrenceStarts(rule, from, to) }) ?? own;
  } catch {
    return own;
  }
}

/**
 * The original starts of the series' cancelled occurrences: its `exdates` but for its overrides
 * (`overrideStarts`), which it still has.
 */
export function cancelledStarts(series: Event): Date[] {
  const overrides = new Set((series.overrideStarts ?? []).map((at) => at.getTime()));
  return (series.exdates ?? []).filter((at) => !overrides.has(at.getTime()));
}

// how long each occurrence of a series lasts, in milliseconds
function occurrenceLength(series: Event): number {
  if (series.allDay && series.startDate) {
    return Math.max(1, daysBetween(series.startDate, series.endDate ?? series.startDate)) * DAY;
  }
  return series.endAt.getTime() - series.startAt.getTime();
}

function addYears(at: Date, years: number): Date {
  return DateTime.fromJSDate(at).plus({ years }).toJSDate();
}
