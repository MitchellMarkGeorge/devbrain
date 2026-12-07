import { z } from 'zod';
import type { DateString } from './types/shared';

// Days as YYYY-MM-DD: an all-day event's dates, a task's or project's start and due dates, and the
// days the task and project filters take. A day names the same day in any time zone; the helpers
// below turn one into an instant, or an instant into one, in the system zone, as
// main/core/shared/dates.ts describes.

/** a real date as YYYY-MM-DD: a month or day out of range, such as 2026-02-30, is not one */
export const dateStringSchema = z.iso.date();

export function isDateString(value: string): value is DateString {
  return dateStringSchema.safeParse(value).success;
}

/** the local day an instant falls on */
export function toDateString(at: Date): DateString {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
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

/**
 * The first day of the period just before the one from `from` to `until`, and as long: the seven
 * days before a week, the fourteen before a fortnight.
 */
export function periodBefore(from: DateString, until: DateString): DateString {
  const days = Math.round(
    (fromDateString(until).getTime() - fromDateString(from).getTime()) / 864e5,
  );
  return addDaysToDateString(from, -(days + 1));
}

/** today, in the system zone */
export function todayString(now: Date = new Date()): DateString {
  return toDateString(now);
}
