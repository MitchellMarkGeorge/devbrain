import { z } from 'zod';
import { dateStringSchema, fromDateString, isDateString, toDateString } from './dates';
import type { DateString, OriginalStart } from './types';

// Original starts (OriginalStart, src/common/types/events.ts): what identifies an occurrence of a
// series, or a one-off. A day identifies an all-day event's occurrence, an instant a timed one's
// (docs/calendar/occurrence-links.md, "All-day occurrences"). What compares, sorts, keys and
// converts them, shared by core and the renderer. A day and an instant never identify the same
// occurrence: nothing here turns one into the other to compare them.

/** An original start as an IPC input or a URL param takes it: an instant, or a real YYYY-MM-DD day. */
export const originalStartSchema = z.union([z.date(), dateStringSchema]);

/** Whether an original start is a day: an all-day event's. */
export function isDayStart(start: OriginalStart): start is DateString {
  return typeof start === 'string';
}

/** Whether two original starts are the same: the same day, or the same instant. */
export function sameOriginalStart(a: OriginalStart, b: OriginalStart): boolean {
  if (isDayStart(a) || isDayStart(b)) return a === b;
  return a.getTime() === b.getTime();
}

/** A key for an original start in a Map or Set, equal exactly when `sameOriginalStart` is. */
export function originalStartKey(start: OriginalStart): string {
  // a day has dashes and a time is digits (or a leading minus), so the two never meet
  return isDayStart(start) ? start : String(start.getTime());
}

/**
 * The time an original start is shown at: an instant as it is, a day at the start of that day where
 * the app runs (local midnight, or the first moment of the day where DST skips it).
 */
export function originalStartToDate(start: OriginalStart): Date {
  return isDayStart(start) ? fromDateString(start) : start;
}

/**
 * Original starts in time order, by the time each is shown at (`originalStartToDate`); a day before
 * an instant at the same moment. For sorting a mix, as a series that became all-day may hold.
 */
export function compareOriginalStarts(a: OriginalStart, b: OriginalStart): number {
  const diff = originalStartToDate(a).getTime() - originalStartToDate(b).getTime();
  if (diff !== 0) return diff;
  if (isDayStart(a) && isDayStart(b)) return a < b ? -1 : a > b ? 1 : 0;
  return isDayStart(a) === isDayStart(b) ? 0 : isDayStart(a) ? -1 : 1;
}

/** The fields that say whether an event is all-day: the flag, and its start date. */
export interface AllDayFields {
  allDay: boolean;
  startDate: string | null;
}

/** Whether an event is all-day, so that its original starts are days. */
export function isAllDay(event: AllDayFields): boolean {
  return event.allDay && event.startDate !== null;
}

/**
 * The original start of an occurrence that is shown starting at `date` (FullCalendar's start of an
 * occurrence it expanded from a series, a clicked or dragged one): for an all-day event's the local
 * day of `date`, else `date` itself. The one way a time shown becomes an original start; everything
 * after takes the original start.
 */
export function originalStartFromDate(allDay: boolean, date: Date): OriginalStart {
  return allDay ? toDateString(date) : date;
}

/**
 * An event's own start as an original start: its start date for an all-day event, else its
 * `startAt`. A one-off is identified by this when it is made.
 */
export function originalStartOf(event: AllDayFields & { startAt: Date }): OriginalStart {
  return isAllDay(event) ? event.startDate! : event.startAt;
}

/**
 * An original start as text, the one form it is written in (the database's columns, the calendar's
 * `originalStart` param, a message): a day as it is, `2026-06-05`, and an instant in fixed-width
 * ISO 8601 UTC, `2026-06-16T14:30:00.000Z`, as `Date.prototype.toISOString` writes it. The text
 * says which it is: a day is 10 characters, an instant 24 with a `T`. Each sorts in time order
 * among its own kind (never compare one kind with the other). `parseOriginalStart` reads it back.
 */
export function formatOriginalStart(start: OriginalStart): string {
  return isDayStart(start) ? start : start.toISOString();
}

/**
 * The original start `formatOriginalStart` wrote: a day as a DateString, an instant as a Date.
 * Throws for any other text, as the database's CHECKs refuse it: the text must be a real day, or an
 * instant `toISOString` writes back unchanged (so no `24:00`, no second 60).
 */
export function parseOriginalStart(text: string): OriginalStart {
  if (isDateString(text)) return text;
  const at = new Date(text);
  if (!Number.isNaN(at.getTime()) && at.toISOString() === text) return at;
  throw new Error(`Not an original start: ${text}`);
}
