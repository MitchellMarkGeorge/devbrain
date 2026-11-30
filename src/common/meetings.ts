import { DateTime } from 'luxon';
import { daysBetween, occurrenceStarts, seriesRule } from './recurrence';
import type { Event } from './types';

// Which meeting of a repeating event is meant when nothing names one
// (docs/calendar/meeting-links.md): the one a series opens on, and the one a link picker links.
// Rules about meetings, built on the rule expansion in recurrence.ts; shared by the renderer and
// core (search, step 5).

const DAY = 24 * 60 * 60 * 1000;

/**
 * The meeting a series opens on when nothing names one (a search result, Recents, Favorites, a
 * mention of the series; docs/calendar/meeting-links.md, decision 5): its next, counting one in
 * progress, or its last once it has ended. Its original start, the series' own start when its rule
 * makes none rrule can expand. Starts in `exdates` (cancelled meetings, and those with a row of
 * their own) are passed over.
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

// the start `pick` chooses among the series' meeting starts, or its own start when its rule
// makes none it can expand
function meetingNear(
  series: Event,
  pick: (starts: { within: (from: Date, to: Date) => Date[] }) => Date | undefined,
): Date {
  if (!series.recurrenceRule) return series.startAt;
  try {
    const rule = seriesRule(series, series.recurrenceRule, series.exdates ?? []);
    return pick({ within: (from, to) => occurrenceStarts(rule, from, to) }) ?? series.startAt;
  } catch {
    return series.startAt;
  }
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
