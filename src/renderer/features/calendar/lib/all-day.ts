import { DateTime } from 'luxon';

/** A date as the calendar's items carry it: a `Date`, an ISO string or a timestamp. */
type DateLike = Date | string | number;

/** An item the all-day row may draw: whether it is all-day, and when it starts and ends. */
export interface AllDayItem {
  start?: DateLike | number[];
  end?: DateLike | number[] | null;
  allDay?: boolean;
}

// A string is read in the system's zone, as the grid reads it: an all-day item's dates are days
// ("2026-06-05"), which `new Date` takes for midnight UTC, the evening before west of it, so the
// item counted on two days and the row was held a line too tall
const toDateTime = (value: DateLike) =>
  typeof value === 'string'
    ? DateTime.fromISO(value)
    : DateTime.fromJSDate(value instanceof Date ? value : new Date(value));

/**
 * How many lines the all-day row draws for `events` over `days` (the week's or day's dates, each
 * its midnight): the most all-day items on any one day, an event over several days counting on
 * each, and with more than `maxEvents` on a day, `maxEvents` chips and the "+N more" line. At
 * least one: the row is a line tall even while empty.
 */
export function allDayRows(
  events: readonly AllDayItem[],
  days: readonly Date[],
  maxEvents: number,
): number {
  let most = 0;
  for (const day of days) {
    const start = DateTime.fromJSDate(day).startOf('day');
    const end = start.plus({ days: 1 });
    const count = events.filter((event) => {
      if (!event.allDay || event.start == null || Array.isArray(event.start)) return false;
      const from = toDateTime(event.start);
      // an all-day event's end is exclusive; one with none is a day long
      const to =
        event.end != null && !Array.isArray(event.end)
          ? toDateTime(event.end)
          : from.plus({ days: 1 });
      return from < end && to > start;
    }).length;
    most = Math.max(most, count);
  }
  return Math.max(1, most > maxEvents ? maxEvents + 1 : most);
}

const key = (workspaceId: string) => `calendar.allDayRows.${workspaceId}`;

/**
 * The all-day row's lines when the calendar was last drawn, kept per workspace on this computer,
 * so the next first read holds the row at that height and the hours under it don't move when the
 * events arrive. Null when none is kept (or storage can't be read).
 */
export function rememberedAllDayRows(workspaceId: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(key(workspaceId)));
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Keeps the all-day row's lines for the next first read (`rememberedAllDayRows`). */
export function rememberAllDayRows(workspaceId: string, rows: number): void {
  try {
    window.localStorage.setItem(key(workspaceId), String(rows));
  } catch {
    // nothing kept: the next first read starts the row at one line, as before
  }
}
