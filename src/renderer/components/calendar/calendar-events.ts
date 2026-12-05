// Time formatting shared by the calendar components, and the CalendarEvent shape the stories and
// screens describe events in (CalendarView's calendarEventInput maps it to FullCalendar input).
export type { CalendarEvent } from '../types';

/** The clock the times are written in: `'12'` (9:30 AM) or `'24'` (09:30), as the setting. */
export type TimeFormat = '12' | '24';

const pad = (value: number) => String(value).padStart(2, '0');

function clock(date: Date): { text: string; meridiem: 'AM' | 'PM' } {
  const h = date.getHours();
  const m = date.getMinutes();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { text: `${h12}:${pad(m)}`, meridiem: h < 12 ? 'AM' : 'PM' };
}

// "09:30"
function clock24(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "9:30 AM", or "09:30" on the 24-hour clock */
export function formatTime(date: Date, timeFormat: TimeFormat = '12'): string {
  if (timeFormat === '24') return clock24(date);
  const c = clock(date);
  return `${c.text} ${c.meridiem}`;
}

/** "9:30", or "09:30" on the 24-hour clock: the month grid's short start time */
export function formatShortTime(date: Date, timeFormat: TimeFormat = '12'): string {
  return timeFormat === '24' ? clock24(date) : clock(date).text;
}

/**
 * Whether a range ends on a later day than it starts. One that ends at the midnight closing its
 * first day ("11:00 PM – 12:00 AM") does not: it is still that day's.
 */
export function endsOnLaterDay(start: Date, end: Date): boolean {
  const nextMidnight = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  return end.getTime() > nextMidnight.getTime();
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const WEEK_MS = 7 * 24 * 3_600_000;

/**
 * "1:00 – 2:00 PM", or "11:00 AM – 12:00 PM" across noon; "13:00 – 14:00" on the 24-hour clock.
 * A range that ends on a later day names it: "11:30 PM – Sat 7:15 AM", or "… – Dec 12, 7:15 AM"
 * a week or more on, where a weekday no longer says which day.
 *
 * `part` is for the grid, which draws such a range as a part on each day: each part names the days
 * it is not on. The first (the default) names the end's, the last the start's ("Fri 11:30 PM –
 * 7:15 AM"), one in between both.
 */
export function formatTimeRange(
  start: Date,
  end: Date,
  timeFormat: TimeFormat = '12',
  part: { isStart: boolean; isEnd: boolean } = { isStart: true, isEnd: true },
): string {
  if (endsOnLaterDay(start, end)) {
    const weekdays = end.getTime() - start.getTime() < WEEK_MS;
    const named = (date: Date) =>
      `${weekdays ? WEEKDAY.format(date) : `${MONTH_DAY.format(date)},`} ${formatTime(date, timeFormat)}`;
    const from = part.isStart ? formatTime(start, timeFormat) : named(start);
    const to = part.isEnd && !part.isStart ? formatTime(end, timeFormat) : named(end);
    return `${from} – ${to}`;
  }
  if (timeFormat === '24') return `${clock24(start)} – ${clock24(end)}`;
  const a = clock(start);
  const b = clock(end);
  return a.meridiem === b.meridiem
    ? `${a.text} – ${b.text} ${b.meridiem}`
    : `${a.text} ${a.meridiem} – ${b.text} ${b.meridiem}`;
}

/**
 * An hour label for the grid's gutter: 8 → "8 AM", 12 → "12 PM", 24 → "12 AM"; "08:00" on the
 * 24-hour clock
 */
export function formatHour(hour: number, timeFormat: TimeFormat = '12'): string {
  const h = hour % 24;
  if (timeFormat === '24') return `${pad(h)}:00`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${h < 12 ? 'AM' : 'PM'}`;
}
