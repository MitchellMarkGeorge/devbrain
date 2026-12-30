import { InvalidInputError } from '../shared/errors';
import { DateString, OriginalStart } from '@common/types';
import { isDayStart } from '@common/original-starts';
import { UpdateEventOptions } from './types';
import { allDayTimes, type StoredTiming, type Timing } from './model';
import { daysBetween, shiftByLocalTime } from './recurrence';
import {
  addDaysToDateString,
  datesSpanning,
  fromDateString,
  isDateString,
  isTimeZone,
  localTimeZone,
  toDateString,
} from '../shared/dates';

// An event's timing: read from what a caller gives, as the columns that store it, and moved with
// its series. An all-day event is its dates alone (see model.ts, and shared/dates.ts).

/**
 * A timing as the columns that store it, and only those: an all-day event's without its instants
 * (StoredTiming).
 */
export function timingColumns(timing: Timing): StoredTiming {
  const { allDay, startDate, endDate } = timing;
  if (allDay) return { startAt: null, endAt: null, allDay, startDate, endDate };
  return { startAt: timing.startAt, endAt: timing.endAt, allDay, startDate, endDate };
}

/**
 * Updates as the columns other than timing, and the timing worked out again from the effective
 * values when any part of it changes, so an all-day event's dates and instants stay in step.
 */
export function splitUpdates(existing: Timing, updates: UpdateEventOptions) {
  const { startAt, endAt, allDay, startDate, endDate, ...rest } = updates;
  const timingChanged = [startAt, endAt, allDay, startDate, endDate].some((v) => v !== undefined);
  return {
    rest,
    timing: timingChanged
      ? timing({
          startAt: startAt ?? existing.startAt,
          endAt: endAt ?? existing.endAt,
          allDay: allDay ?? existing.allDay,
          // dates given now win; otherwise kept only while the instants are unchanged
          startDate:
            startDate ?? (startAt === undefined ? (existing.startDate ?? undefined) : undefined),
          endDate: endDate ?? (endAt === undefined ? (existing.endDate ?? undefined) : undefined),
        })
      : undefined,
  };
}

// The timing a series' occurrence at `at` (its original start) has before any edit, which an
// occurrence edit starts from. Timed: the series' length from `at`. All-day: the day `at` is, for
// as many days as the series lasts, with its instants the starts of those days here. (A start of
// the other kind, which identifies no occurrence of the series, is taken at the time it is shown
// at.)
export function slotOf(series: Timing, at: OriginalStart): Timing {
  if (series.allDay) {
    const startDate = isDayStart(at) ? at : toDateString(at);
    const endDate = addDaysToDateString(startDate, daysBetween(series.startDate, series.endDate));
    return {
      startAt: fromDateString(startDate),
      endAt: fromDateString(endDate),
      allDay: true,
      startDate,
      endDate,
    };
  }
  const length = series.endAt.getTime() - series.startAt.getTime();
  const instant = isDayStart(at) ? fromDateString(at) : at;
  return {
    startAt: instant,
    endAt: new Date(instant.getTime() + length),
    allDay: false,
    startDate: null,
    endDate: null,
  };
}

// an override's timing with the series' length from its own start (in days, all-day), as the
// columns to write; its own when one of the two is all-day and the other isn't
export function lengthFrom(row: Timing, series: Timing): Partial<Timing> {
  if (row.allDay !== series.allDay) return {};
  if (row.allDay && series.allDay) {
    const endDate = addDaysToDateString(
      row.startDate,
      daysBetween(series.startDate, series.endDate),
    );
    return { endDate };
  }
  return {
    endAt: new Date(row.startAt.getTime() + series.endAt.getTime() - series.startAt.getTime()),
  };
}

/** A series' timing and zone, what movedStarts compares. */
export type SeriesTimes = Timing & { timeZone: string | null };

/**
 * How a series' change moves its occurrences, from the series as it was (`before`) to as it is
 * now (`after`), or null when its start, all-day dates and zone are as they were: its occurrences
 * move as its start did, in local time (shiftOf). Shared with sync's writes, for a synced series whose
 * time changed.
 */
export function movedStarts(
  before: SeriesTimes,
  after: SeriesTimes,
): ((at: OriginalStart) => OriginalStart) | null {
  const fromZone = before.timeZone ?? localTimeZone();
  const toZone = after.timeZone ?? localTimeZone();
  if (
    before.startAt.getTime() === after.startAt.getTime() &&
    before.allDay === after.allDay &&
    before.startDate === after.startDate &&
    fromZone === toZone
  ) {
    return null;
  }
  return shiftOf(before, after, fromZone, toZone);
}

// How a "following" edit moves the original starts of later overrides and cancellations, given
// that it moved the occurrence from `from` to `to`. Between all-day timings: by whole days, from
// one day to another. Otherwise: by the change in local time from `fromZone` (the old series') to
// `toZone` (the new one's), so they land on the new series' occurrences (shiftByLocalTime); a day
// is moved from the start of that day here, and lands as the day it reaches when `to` is all-day.
export function shiftOf(
  from: Timing,
  to: Timing,
  fromZone: string,
  toZone: string,
): (at: OriginalStart) => OriginalStart {
  if (from.allDay && to.allDay) {
    const days = daysBetween(from.startDate, to.startDate);
    return (at) => addDaysToDateString(isDayStart(at) ? at : toDateString(at), days);
  }
  const shift = shiftByLocalTime(startTimeOf(from), startTimeOf(to), fromZone, toZone);
  return (at) => {
    const moved = shift(isDayStart(at) ? fromDateString(at) : at);
    return to.allDay ? toDateString(moved) : moved;
  };
}

// the time a timing starts at here: an all-day one at the start of its first day (its stored `startAt`
// is that day's midnight in the zone it was written in), a timed one at `startAt`
function startTimeOf(timing: Timing): Date {
  return timing.allDay ? fromDateString(timing.startDate) : timing.startAt;
}

// an event's zone must be an IANA name: FullCalendar expands a series in it (DTSTART;TZID=…)
export function checkTimeZone(value: string): string {
  if (!isTimeZone(value)) throw new InvalidInputError(`Not an IANA time zone: ${value}`);
  return value;
}

/**
 * An event's timing, as it is read (written with timingColumns). A timed event keeps its instants
 * and has no dates. An all-day event takes the dates given, or else the local days its instants
 * fall on, and is those dates alone: its instants are the starts of those days here (allDayTimes),
 * never stored (see shared/dates.ts).
 */
export function timing(input: {
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  startDate?: DateString;
  endDate?: DateString;
}): Timing {
  if (!input.allDay) {
    if (input.endAt.getTime() < input.startAt.getTime()) {
      throw new InvalidInputError('endAt must not be before startAt');
    }
    return {
      startAt: input.startAt,
      endAt: input.endAt,
      allDay: false,
      startDate: null,
      endDate: null,
    };
  }

  const derived = datesSpanning(input.startAt, input.endAt);
  const startDate = input.startDate ?? derived.startDate;
  const endDate = input.endDate ?? derived.endDate;
  for (const value of [startDate, endDate]) {
    if (!isDateString(value)) throw new InvalidInputError(`Not a date: ${value}`);
  }
  // the end is exclusive, so an all-day event lasts at least one day
  if (endDate <= startDate) throw new InvalidInputError('endDate must be after startDate');
  return { ...allDayTimes(startDate, endDate), allDay: true, startDate, endDate };
}
