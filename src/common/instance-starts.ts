import { z } from 'zod';
import { dateStringSchema, fromDateString, isDateString, toDateString } from './dates';
import type { DateString, InstanceStart } from './types';

// Original starts (InstanceStart, src/common/types/events.ts): a day names an all-day event's
// instance, an instant a timed one's (docs/calendar/occurrence-links.md, "All-day occurrences").
// What compares, sorts, keys and draws them, shared by core and the renderer. A day and an instant
// never name the same instance: nothing here turns one into the other to compare them.

/** An original start as an IPC input or a URL param takes it: an instant, or a real YYYY-MM-DD day. */
export const instanceStartSchema = z.union([z.date(), dateStringSchema]);

/** Whether an original start is a day, an all-day instance's. */
export function isDay(start: InstanceStart): start is DateString {
  return typeof start === 'string';
}

/** Whether two original starts name the same instance: the same day, or the same instant. */
export function sameInstanceStart(a: InstanceStart, b: InstanceStart): boolean {
  if (isDay(a) || isDay(b)) return a === b;
  return a.getTime() === b.getTime();
}

/** A key for an original start in a Map or Set, equal exactly when `sameInstanceStart` is. */
export function instanceStartKey(start: InstanceStart): string {
  // a day has dashes and a time is digits (or a leading minus), so the two never meet
  return isDay(start) ? start : String(start.getTime());
}

/**
 * Where the instance an original start names is drawn: an instant as it is, a day from the start of
 * its day where the app runs (local midnight, or the first moment of the day where DST skips it).
 */
export function drawnStart(start: InstanceStart): Date {
  return isDay(start) ? fromDateString(start) : start;
}

/**
 * Original starts in time order, where each is drawn (`drawnStart`); a day before an instant drawn
 * at the same moment. For sorting a mix, as a series that became all-day may hold.
 */
export function compareInstanceStarts(a: InstanceStart, b: InstanceStart): number {
  const diff = drawnStart(a).getTime() - drawnStart(b).getTime();
  if (diff !== 0) return diff;
  if (isDay(a) && isDay(b)) return a < b ? -1 : a > b ? 1 : 0;
  return isDay(a) === isDay(b) ? 0 : isDay(a) ? -1 : 1;
}

/** The fields that say whether an event names its instances by day: all-day, with its dates. */
export interface AllDayFields {
  allDay: boolean;
  startDate: string | null;
}

/** Whether an event's instances are named by day: an all-day event's are. */
export function namesByDay(event: AllDayFields): boolean {
  return event.allDay && event.startDate !== null;
}

/**
 * The original start of `event`'s occurrence drawn at `at` (FullCalendar's start of an occurrence it
 * expanded from a series, a clicked or dragged one): for an all-day event the day it is drawn on,
 * else `at`.
 */
export function instanceStartAt(event: AllDayFields, at: Date): InstanceStart {
  return namesByDay(event) ? toDateString(at) : at;
}

/**
 * An event's own start as an original start: its start date for an all-day event, else its
 * `startAt`. A one-off is named by this when it is made.
 */
export function ownInstanceStart(event: AllDayFields & { startAt: Date }): InstanceStart {
  return namesByDay(event) ? event.startDate! : event.startAt;
}

/** An original start as text, for a message or a log: the day, or the instant in ISO form. */
export function instanceStartText(start: InstanceStart): string {
  return isDay(start) ? start : start.toISOString();
}

/** Whether a value is an original start: a Date, or a real YYYY-MM-DD day. */
export function isInstanceStart(value: unknown): value is InstanceStart {
  return value instanceof Date || (typeof value === 'string' && isDateString(value));
}
