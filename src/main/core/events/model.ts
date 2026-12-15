import { fromDateString } from '@common/dates';
import type { AllDayDates, DateString, Event, EventDetails } from '@common/types';

// An event as the database stores it, and as core reads it. A module of its own, importing only
// types and the date helpers, so that a read of a few of an event's columns anywhere in core
// (summaries, mentions) narrows them as the event service does.

/**
 * An event's timing as a row stores it: `allDay`, the dates and the instants in columns of their
 * own. A timed event has its instants and no dates, an all-day event its dates and no instants:
 * the database's `all_day_dates` and `all_day_times` CHECKs keep them in step, and
 * `withAllDayDates` hands them on as one `Timing`.
 */
export interface StoredTiming {
  startAt: Date | null;
  endAt: Date | null;
  allDay: boolean;
  startDate: DateString | null;
  endDate: DateString | null;
}

/** An event as a row stores it (StoredTiming): its columns, without what a read adds (`EventDetails`). */
export type EventRecord = Omit<Event, keyof StoredTiming | keyof EventDetails> & StoredTiming;

/**
 * An event's row with its timing read (`withAllDayDates`): an `Event` before `withEventDetails`
 * adds its `EventDetails`. What core works on between reading a row and returning it.
 */
export type EventRow = Omit<Event, keyof EventDetails> & AllDayDates;

/**
 * An event's timing as it is read: a timed event's instants, or an all-day event's dates with the
 * instants they start and end at here (allDayTimes).
 */
export type Timing = Pick<Event, 'startAt' | 'endAt'> & AllDayDates;

/**
 * A stored event's row, whole or a few of its columns (its timing among them), with its timing as
 * one `Timing`: its dates set exactly when it is all-day, and its instants those of a timed event,
 * or an all-day event's worked out from its dates (allDayTimes). Throws for a row the CHECKs rule
 * out. Given an event already read, it gives it back as it is.
 */
export function withAllDayDates<T extends Pick<EventRecord, 'id' | keyof StoredTiming>>(
  row: T,
): Omit<T, keyof StoredTiming> & Timing {
  const { allDay, startDate, endDate, startAt, endAt, ...rest } = row;
  if (allDay) {
    if (startDate === null || endDate === null) {
      throw new Error(`All-day event without dates: ${row.id}`);
    }
    return { ...rest, ...allDayTimes(startDate, endDate), allDay, startDate, endDate };
  }
  if (startDate !== null || endDate !== null) {
    throw new Error(`Timed event with dates: ${row.id}`);
  }
  if (startAt === null || endAt === null) {
    throw new Error(`Timed event without times: ${row.id}`);
  }
  return { ...rest, startAt, endAt, allDay, startDate, endDate };
}

/**
 * An all-day event's `startAt` and `endAt` as it is read: the starts of its first day and of the
 * day after its last, in the zone the app runs in now (shared/dates.ts). They are not stored: the
 * event is its dates, which name the same days in any zone.
 */
export function allDayTimes(
  startDate: DateString,
  endDate: DateString,
): Pick<Event, 'startAt' | 'endAt'> {
  return { startAt: fromDateString(startDate), endAt: fromDateString(endDate) };
}
