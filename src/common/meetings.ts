import { DateTime } from 'luxon';
import { daysBetween, occurrenceStarts, seriesRule } from './recurrence';
import type { Event } from './types';

// Which meeting of a repeating event is meant when nothing names one
// (docs/calendar/meeting-links.md): the one a series opens on, the one a link picker links, and
// the occurrence before another, whose open tasks it offers. Terms as in docs/calendar/glossary.md;
// the step-3 names here still say "meeting" until the rename follow-up.
// Rules about meetings, built on the rule expansion in recurrence.ts; shared by the renderer and
// core (search, step 5).

const DAY = 24 * 60 * 60 * 1000;

/**
 * The meeting a series opens on when nothing names one (a search result, Recents, Favorites, a
 * mention of the series; docs/calendar/meeting-links.md, decision 5): its next, counting one in
 * progress, or its last once it has ended. Its original start, the series' own start when its rule
 * makes none rrule can expand. A cancelled occurrence is passed over; an override
 * (`overrideStarts`) counts, by its original start.
 */
export function meetingToOpen(series: Event, now: Date): Date {
  return meetingNear(series, (starts) => {
    const length = meetingLength(series);
    return (
      starts
        .within(new Date(now.getTime() - length), addYears(now, 2))
        .find((at) => at.getTime() + length > now.getTime()) ??
      starts.within(series.startAt, now).at(-1)
    );
  });
}

/**
 * The meeting a link picker links when a series is picked (docs/calendar/meeting-links.md, "Link
 * pickers"): its meeting today, or else the latest before today, or else the next. Its original
 * start, chosen as `meetingToOpen` chooses.
 */
export function meetingToLink(series: Event, now: Date): Date {
  return meetingNear(series, (starts) => {
    const today = DateTime.fromJSDate(now).startOf('day');
    const dayStart = today.toJSDate();
    const dayEnd = new Date(today.plus({ days: 1 }).toMillis() - 1);
    return (
      starts.within(dayStart, dayEnd)[0] ??
      starts.within(series.startAt, new Date(dayStart.getTime() - 1)).at(-1) ??
      starts.within(dayEnd, addYears(now, 2))[0]
    );
  });
}

/**
 * The occurrence before the one at `originalStart` (docs/calendar/meeting-links.md, decision 3):
 * the latest earlier occurrence of the series that was not cancelled, by original start, an
 * override counted. Its original start, or undefined when there is none (the first occurrence, or
 * a rule that can't be expanded). The tasks still open from it are offered to an occurrence still
 * to come ("2 still open from Jun 16 · Move here").
 */
export function occurrenceBefore(series: Event, originalStart: Date): Date | undefined {
  if (!series.recurrenceRule || originalStart <= series.startAt) return undefined;
  try {
    const rule = seriesRule(series, series.recurrenceRule, cancelledStarts(series));
    const end = new Date(originalStart.getTime() - 1);
    // the year before first, as the start of a long series is far back
    const yearBefore = DateTime.fromJSDate(originalStart).minus({ years: 1 }).toJSDate();
    const recent = occurrenceStarts(rule, maxDate(series.startAt, yearBefore), end).at(-1);
    if (recent || yearBefore <= series.startAt) return recent;
    return occurrenceStarts(rule, series.startAt, end).at(-1);
  } catch {
    return undefined;
  }
}

function maxDate(a: Date, b: Date): Date {
  return a > b ? a : b;
}

// the start `pick` chooses among the series' meeting starts, or its own start when its rule
// makes none it can expand
function meetingNear(
  series: Event,
  pick: (starts: { within: (from: Date, to: Date) => Date[] }) => Date | undefined,
): Date {
  if (!series.recurrenceRule) return series.startAt;
  try {
    const rule = seriesRule(series, series.recurrenceRule, cancelledStarts(series));
    return pick({ within: (from, to) => occurrenceStarts(rule, from, to) }) ?? series.startAt;
  } catch {
    return series.startAt;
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

// how long each meeting of a series lasts, in milliseconds
function meetingLength(series: Event): number {
  if (series.allDay && series.startDate) {
    return Math.max(1, daysBetween(series.startDate, series.endDate ?? series.startDate)) * DAY;
  }
  return series.endAt.getTime() - series.startAt.getTime();
}

function addYears(at: Date, years: number): Date {
  return DateTime.fromJSDate(at).plus({ years }).toJSDate();
}
