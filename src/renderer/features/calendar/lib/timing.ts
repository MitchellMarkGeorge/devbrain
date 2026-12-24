import { DateTime } from 'luxon';
import { toDateString } from '@common/dates';
import type { Event } from '@common/types';
import type { EventPatch } from './occurrence';

// The timing changes the sheet's pills make to the occurrence shown (its start and end, which for
// an expanded occurrence of a series are the occurrence's, not the series'), and a changed timing
// as an update's fields.

export interface ShownTiming {
  start: Date;
  /** exclusive; an all-day occurrence's is the midnight after its last day */
  end: Date;
  allDay: boolean;
}

/** The occurrence moved to `day`, keeping its times (an all-day one keeps its length in days). */
export function moveToDay(shown: ShownTiming, day: Date): ShownTiming {
  const days = Math.round(
    DateTime.fromJSDate(day)
      .startOf('day')
      .diff(DateTime.fromJSDate(shown.start).startOf('day'), 'days').days,
  );
  return {
    ...shown,
    start: DateTime.fromJSDate(shown.start).plus({ days }).toJSDate(),
    end: DateTime.fromJSDate(shown.end).plus({ days }).toJSDate(),
  };
}

/** A new start time, keeping the length. */
export function moveStart(shown: ShownTiming, start: Date): ShownTiming {
  return {
    ...shown,
    start,
    end: new Date(start.getTime() + shown.end.getTime() - shown.start.getTime()),
  };
}

/** A new end time; one at or before the start is refused (null). */
export function moveEnd(shown: ShownTiming, end: Date): ShownTiming | null {
  return end.getTime() > shown.start.getTime() ? { ...shown, end } : null;
}

export function sameTiming(a: ShownTiming, b: ShownTiming): boolean {
  return (
    a.allDay === b.allDay &&
    a.start.getTime() === b.start.getTime() &&
    a.end.getTime() === b.end.getTime()
  );
}

/** What changed from one timing to another, as an update's fields: none when they are the same. */
export function timingPatch(from: ShownTiming, to: ShownTiming): EventPatch {
  if (sameTiming(from, to)) return {};
  if (to.allDay) {
    return { allDay: true, startDate: toDateString(to.start), endDate: toDateString(to.end) };
  }
  return {
    ...(to.start.getTime() !== from.start.getTime() && { startAt: to.start }),
    ...(to.end.getTime() !== from.end.getTime() && { endAt: to.end }),
  };
}

/** The occurrence shown: a series' expanded one, or the event's own timing. */
export function shownTiming(
  event: Event,
  occurrence: { start: Date; end: Date } | null,
): ShownTiming {
  return {
    start: occurrence?.start ?? event.startAt,
    end: occurrence?.end ?? event.endAt,
    allDay: event.allDay,
  };
}

/** The time zone's short name at a moment: "EDT". */
export function zoneAbbreviation(at: Date, zone?: string | null): string {
  return DateTime.fromJSDate(at, zone ? { zone } : undefined).toFormat('ZZZZ');
}
