import type { AllDayDates, DateString, Event } from '@common/types';

// An event as the database stores it, and as core reads it. A module of its own, importing only
// types, so that a read of a few of an event's columns anywhere in core (summaries, mentions)
// narrows them as the event service does.

/**
 * An event as a row stores it: `allDay` and the dates in columns of their own, which the database's
 * `all_day_dates` CHECK keeps in step and `withAllDayDates` hands on as one `AllDayDates`.
 */
export type EventRecord = Omit<Event, keyof AllDayDates> & {
  allDay: boolean;
  startDate: DateString | null;
  endDate: DateString | null;
};

/**
 * A stored event's row, whole or a few of its columns, with its all-day state and dates as one
 * `AllDayDates`: the dates set exactly when it is all-day. Throws for a row whose dates disagree
 * with `allDay`, which the CHECK rules out.
 */
export function withAllDayDates<T extends Pick<EventRecord, 'id' | keyof AllDayDates>>(
  row: T,
): Omit<T, keyof AllDayDates> & AllDayDates {
  const { allDay, startDate, endDate, ...rest } = row;
  if (allDay) {
    if (startDate === null || endDate === null) {
      throw new Error(`All-day event without dates: ${row.id}`);
    }
    return { ...rest, allDay, startDate, endDate };
  }
  if (startDate !== null || endDate !== null) {
    throw new Error(`Timed event with dates: ${row.id}`);
  }
  return { ...rest, allDay, startDate, endDate };
}
