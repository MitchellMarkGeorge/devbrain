import { z } from 'zod';
import { addDaysToDateString, toDateString } from '@common/dates';
import type { DateString } from '@common/types';

// Time zone policy: DevBrain uses the system time zone, and only that. There is no time zone
// setting. Every local-day calculation in core uses the process's own zone (Date's local
// methods), which in the app is the zone the OS reports, the same one the renderer's Dates and
// FullCalendar's default `timeZone: 'local'` use. So core and the UI always agree on what "today"
// is without passing a zone around.
//
// - A date without a time ("YYYY-MM-DD", as all-day events and day filters use) means a day in the
//   system zone. Its instant is the start of that day: local midnight, or the first moment of the
//   day where a DST change skips midnight (e.g. America/Santiago).
// - A day range runs from the start of a day to the start of the next one, so it lasts 23 or 25
//   hours across a DST change.
// - Stored dates (an all-day event's startDate/endDate, a task's or project's startDate/dueDate)
//   are what they mean. Should the system zone change (travel, or a workspace opened on a
//   computer in another zone), the dates still name the same days. An all-day event is stored as
//   its dates alone: its `startAt` and `endAt` columns are null (the `all_day_times` CHECK), and
//   the instants an `Event` carries are worked out from its dates when it is read, in the zone the
//   app runs in then (withAllDayDates and allDayTimes, events/model.ts). Range reads compare it by its
//   dates, under an index of their own.
// - An event's own `timeZone` (an IANA name) is a separate thing: the zone a series expands in, so
//   a 9:00 standup stays at 9:00 across DST. It defaults to the system zone and is validated with
//   `timeZoneSchema`.
// - The original start of an all-day event's occurrence (what identifies an occurrence of an
//   all-day series, or an all-day one-off: overrides, cancellations, links, mentions, the URL) is
//   its day, not its local midnight, so it is the same day in any zone (OriginalStart,
//   src/common/original-starts.ts; docs/calendar/occurrence-links.md, "All-day occurrences"). It
//   is stored as text, the day or a timed occurrence's instant in ISO UTC (schema/utils.ts's
//   originalStart); every other instant in the database is integer ms. Range reads compare an
//   all-day event by its dates.
//
// Tests run these helpers under several TZ values (tests/shared/dates.test.ts).

// a real date as YYYY-MM-DD (isDateString), the local day an instant falls on (toDateString),
// the start of a date's local day (fromDateString) and a date moved by whole days
// (addDaysToDateString), shared with the renderer
export { addDaysToDateString, isDateString, toDateString, fromDateString } from '@common/dates';
// The local day an instant falls on, as [startOfDay, endOfDay): the start of that day and the start
// of the next. Not always 24 hours apart: a DST change makes the day 23 or 25 hours long.
export function localDayWindow(date: Date): { startOfDay: Date; endOfDay: Date } {
  const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const endOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return { startOfDay, endOfDay };
}

// the dates of an all-day event given as instants: the day it starts, and the day after the last
// day it touches (an end at the start of a day touches only the day before). Never shorter than
// one day.
export function datesSpanning(
  startAt: Date,
  endAt: Date,
): { startDate: DateString; endDate: DateString } {
  const startDate = toDateString(startAt);
  const lastDay = new Date(Math.max(endAt.getTime() - 1, startAt.getTime()));
  return { startDate, endDate: addDaysToDateString(toDateString(lastDay), 1) };
}

// the system zone as an IANA name, which a local event is created in
export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// An IANA zone name, such as "America/Toronto" or "UTC". Intl accepts offsets ("+05:00") as zones
// too, but those have no DST rules, so they are refused.
export const timeZoneSchema = z
  .string()
  .refine((value) => /^[A-Za-z]/.test(value) && isKnownTimeZone(value), {
    message: 'Not an IANA time zone',
  });

export function isTimeZone(value: string): boolean {
  return timeZoneSchema.safeParse(value).success;
}

function isKnownTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
