import { fromDateString, toDateString } from './dates';
import type { DateString } from './types/shared';

// How an all-day occurrence is named (docs/calendar/occurrence-links.md, "All-day occurrences").
//
// An instance is named by its event and its original start (EventRef). A timed one's is a real
// instant. An all-day one's is a day, and a day has no instant of its own: its local midnight
// depends on the zone the app runs in, so a name stored as a local midnight would name another day,
// or none, once the zone changes. So an all-day instance is named by **UTC midnight of its date**
// (2026-06-05 is 2026-06-05T00:00:00Z) everywhere it is stored or sent: the database, IPC, the URL's
// `originalStart` and a note's link (`…/20260605T000000Z`). It is a name, not a time: it is drawn
// and formatted at the local midnight of its date (`allDayStart`), never as it is.
//
// The rule lives here. `src/common/recurrence.ts` expands an all-day series into these names, core
// stores and compares them, and the renderer turns one into local midnight only where it draws or
// formats it.
//
// Names written before (a note's link, which nothing rewrites) are local midnights of the zone they
// were written in. `allDayNameOf` reads one as the date it falls on in the zone the app runs in now,
// the same assumption the migration that converted the stored ones made.

/** What says whether an event names its instances by day: an all-day event with its dates. */
export interface AllDayTiming {
  allDay: boolean;
  startDate: string | null;
}

/** Whether an event's instances are named by day (all-day, with its dates): see the top of this file. */
export function namesByDay(event: AllDayTiming): boolean {
  return event.allDay && event.startDate !== null;
}

/** The name of the all-day instance on `date`: UTC midnight of that date. */
export function allDayName(date: DateString): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/** Whether `at` is the name of an all-day instance: exactly UTC midnight. */
export function isAllDayName(at: Date): boolean {
  return at.getTime() % DAY === 0;
}

/**
 * The date an all-day name stands for (its UTC date). Anything else, such as a local midnight
 * written before names were UTC, is the local day it falls on.
 */
export function allDayDateOf(at: Date): DateString {
  if (!isAllDayName(at)) return toDateString(at);
  return at.toISOString().slice(0, 10);
}

/**
 * `at` as an all-day name: itself when it is one; the name of its date when it is the start of a
 * local day (a link written before, or a drawn all-day start); anything else unchanged, so it names
 * nothing (a timed start is not an all-day occurrence). Idempotent.
 */
export function allDayNameOf(at: Date): Date {
  if (isAllDayName(at)) return at;
  const date = toDateString(at);
  return fromDateString(date).getTime() === at.getTime() ? allDayName(date) : at;
}

/** Where the all-day instance named `name` is drawn: the start of its date's local day. */
export function allDayStart(name: Date): Date {
  return fromDateString(allDayDateOf(name));
}

/**
 * The name of `event`'s instance at `at`, as it is stored and compared: for an all-day event
 * `allDayNameOf(at)`, so a drawn start or a link written before reads as its day; else `at`.
 */
export function instanceName(event: AllDayTiming, at: Date): Date {
  return namesByDay(event) ? allDayNameOf(at) : at;
}

/** Where `event`'s instance named `name` is drawn: for an all-day event `allDayStart`; else `name`. */
export function instanceStart(event: AllDayTiming, name: Date): Date {
  return namesByDay(event) ? allDayStart(name) : name;
}

/** The name of an event's own start: its start date's for an all-day event, else `startAt`. */
export function startName(event: AllDayTiming & { startAt: Date }): Date {
  return namesByDay(event) ? allDayName(event.startDate!) : event.startAt;
}

/**
 * Where an event's own start is drawn: its start date's local midnight for an all-day event (not
 * the stored `startAt`, written in the zone the app ran in then), else `startAt`.
 */
export function drawnStart(event: AllDayTiming & { startAt: Date }): Date {
  return namesByDay(event) ? fromDateString(event.startDate!) : event.startAt;
}

/** Where an event's own end is drawn: its end date's local midnight for an all-day event, else `endAt`. */
export function drawnEnd(event: AllDayTiming & { endAt: Date; endDate: string | null }): Date {
  return namesByDay(event) && event.endDate !== null ? fromDateString(event.endDate) : event.endAt;
}

/**
 * Where an instance named `name` is drawn when its event isn't known yet (a link's pill before its
 * instance has loaded): as an all-day one's when `name` is one (UTC midnight), else as it is. Only
 * for a placeholder: a timed start at exactly UTC midnight is taken for a day.
 */
export function placeholderStart(name: Date): Date {
  return isAllDayName(name) ? allDayStart(name) : name;
}

/**
 * Whether `given` names the same instance as the stored name `stored`: equal, or `stored` an
 * all-day name and `given` the same day written as a local midnight.
 */
export function sameInstanceName(stored: Date, given: Date): boolean {
  if (stored.getTime() === given.getTime()) return true;
  return isAllDayName(stored) && allDayNameOf(given).getTime() === stored.getTime();
}

const DAY = 24 * 60 * 60 * 1000;
