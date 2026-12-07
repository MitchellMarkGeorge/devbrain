import { z } from 'zod';
import type { DateString } from './types/shared';

// Days as YYYY-MM-DD: an all-day event's dates, a task's or project's start and due dates, and the
// days the task and project filters take. A day names the same day in any time zone; the helpers
// below turn one into an instant, or an instant into one, in the system zone, as
// main/core/shared/dates.ts describes.

// a DateString is made here and nowhere else (see its type): by the parsers below, which check
// the text, or from an instant's local day, whose text is a real day by construction

const isoDate = z.iso.date();

/** whether text is a real date as YYYY-MM-DD: a month or day out of range, such as 2026-02-30, is not one */
export function isDateString(value: string): value is DateString {
  return isoDate.safeParse(value).success;
}

/**
 * text that must be a real date as YYYY-MM-DD, as a DateString: throws when it isn't. For a day
 * written out, as tests, fixtures and stories do
 */
export function parseDateString(text: string): DateString {
  if (!isDateString(text)) throw new Error(`Not a date: ${text}`);
  return text;
}

/**
 * a real date as YYYY-MM-DD, as a DateString: for IPC inputs, imports and URL params. It takes a
 * DateString too, so the renderer sends one made by these helpers.
 */
export const dateStringSchema = z.custom<DateString>(
  (value) => typeof value === 'string' && isDateString(value),
  'Not a date written as YYYY-MM-DD',
);

/** the local day an instant falls on */
export function toDateString(at: Date): DateString {
  const pad = (value: number) => String(value).padStart(2, '0');
  // a cast, the one a day is made with: a Date's own year, month and day, padded, are a real day
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}` as DateString;
}

/** the start of a date's local day */
export function fromDateString(date: DateString): Date {
  if (!isDateString(date)) throw new Error(`Not a date: ${date}`);
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** the date `days` days after `date` (before it, for a negative count) */
export function addDaysToDateString(date: DateString, days: number): DateString {
  const at = fromDateString(date);
  at.setDate(at.getDate() + days);
  return toDateString(at);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The first day of the period just before the one from `from` to `until`, and as long: the seven
 * days before a week, the fourteen before a fortnight.
 */
export function periodBefore(from: DateString, until: DateString): DateString {
  const elapsed = fromDateString(until).getTime() - fromDateString(from).getTime();
  // rounded: a day is an hour short or long where the clocks change within the period
  const days = Math.round(elapsed / MS_PER_DAY) + 1;
  return addDaysToDateString(from, -days);
}

/** today, in the system zone */
export function todayString(now: Date = new Date()): DateString {
  return toDateString(now);
}
