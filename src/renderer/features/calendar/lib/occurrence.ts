import { DateTime } from 'luxon';
import type { EventId } from '@common/ids';
import type { DateString, Event, OriginalStart } from '@common/types';
import { addDaysToDateString, fromDateString, toDateString } from '@common/dates';
import { daysBetween } from '@common/recurrence';
import { originalStartToDate, originalStartOf } from '@common/original-starts';
import type { ipc } from '@renderer/ipc';
import { canSplit, shiftWeekdays } from './repeat';

// Which route an edit or delete of an event calls, per docs/calendar/fullcalendar-adapter.md,
// "Editing and deleting a recurring event": a one-off goes through `events.update`/`delete`; an
// occurrence of a series asks which occurrences it applies to, and each choice is one route.

export type OccurrenceScope = 'this' | 'following' | 'all';

/**
 * The event the sheet shows, and for an expanded occurrence of a series its original start (the
 * URL's `originalStart`): a day for an all-day series, an instant for a timed one.
 */
export interface EventTarget {
  event: Event;
  occurrenceStart?: OriginalStart;
}

/** The fields an edit changes, as `events.update` takes them. */
export type EventPatch = Omit<Parameters<typeof ipc.events.update.mutate>[0], 'id'>;

/** An occurrence of a series: the series, its original start in it, and the time it is shown at now. */
export interface SeriesOccurrence {
  seriesId: EventId;
  /** the original start it has in the series, which identifies it (a day, all-day), matched by core */
  originalStartAt: OriginalStart;
  /** where it is: the expanded start, or a moved override's own */
  start: Date;
  end: Date;
}

/**
 * The occurrence a target is, or null for a one-off. An expanded occurrence's series is the
 * series and its original start the clicked one (the series' first when the URL gave none),
 * shown from the start of its day for an all-day series; an occurrence row gives its series and
 * original start itself, and is shown at its own times.
 */
export function seriesOccurrenceOf({
  event,
  occurrenceStart,
}: EventTarget): SeriesOccurrence | null {
  if (event.seriesId && event.originalStartAt) {
    return {
      seriesId: event.seriesId,
      originalStartAt: event.originalStartAt,
      start: originalStartToDate(originalStartOf(event)),
      end: endTimeOf(event),
    };
  }
  if (!event.recurrenceRule) return null;
  const originalStartAt = occurrenceStart ?? originalStartOf(event);
  const start = originalStartToDate(originalStartAt);
  return { seriesId: event.id, originalStartAt, start, end: occurrenceEnd(event, start) };
}

// where an event ends here: an all-day one at the start of its end date, a timed one at `endAt`
function endTimeOf(event: Event): Date {
  return event.allDay && event.endDate ? fromDateString(event.endDate) : event.endAt;
}

/**
 * How the event sheet names the instance it shows, to read and link its note and tasks
 * (docs/calendar/occurrence-links.md): an event alone for a one-off or an override, whose start
 * core fills in, or a series and the occurrence's start. Never a series without a start.
 */
export interface SheetEventRef {
  eventId: EventId;
  originalStart?: OriginalStart;
}

/**
 * The ref of a sheet's target: `{ eventId }` for a one-off or an override, `{ eventId:
 * seriesId, originalStart }` for an expanded occurrence (the series' first when no start is named).
 */
export function eventRefOf({ event, occurrenceStart }: EventTarget): SheetEventRef {
  if (!event.recurrenceRule) return { eventId: event.id };
  return { eventId: event.id, originalStart: occurrenceStart ?? originalStartOf(event) };
}

/** Where an occurrence of `series` starting at `start` ends: as long as the series' first. */
export function occurrenceEnd(series: Event, start: Date): Date {
  if (series.allDay) {
    const days = DateTime.fromISO(series.endDate).diff(
      DateTime.fromISO(series.startDate),
      'days',
    ).days;
    return DateTime.fromJSDate(start)
      .plus({ days: Math.max(1, Math.round(days)) })
      .toJSDate();
  }
  return new Date(start.getTime() + (series.endAt.getTime() - series.startAt.getTime()));
}

export interface ScopeChoice {
  scope: OccurrenceScope;
  /** why it can't apply to this change, or undefined when it can */
  unavailable?: string;
}

/**
 * The choices an edit of an occurrence offers. "This event" stays on the series' calendar with no
 * rule of its own, so it can't change either; "This and following" can't split a rule with
 * `RDATE`, `EXRULE` or several `RRULE`s (`seriesRule` is the series' own rule).
 */
export function editScopes(patch: EventPatch, seriesRule: string | null): ScopeChoice[] {
  const ownRule = patch.calendarId !== undefined || patch.recurrenceRule !== undefined;
  return [
    {
      scope: 'this',
      unavailable: ownRule
        ? "A meeting stays on its event's calendar and repeats with it."
        : undefined,
    },
    {
      scope: 'following',
      unavailable: canSplit(seriesRule) ? undefined : 'This series can’t be split.',
    },
    { scope: 'all' },
  ];
}

/** The choices a delete of an occurrence offers. */
export function deleteScopes(seriesRule: string | null): ScopeChoice[] {
  return [
    { scope: 'this' },
    {
      scope: 'following',
      unavailable: canSplit(seriesRule) ? undefined : 'This series can’t be split.',
    },
    { scope: 'all' },
  ];
}

export type EditCall =
  | { route: 'update'; input: Parameters<typeof ipc.events.update.mutate>[0] }
  | { route: 'updateOccurrence'; input: Parameters<typeof ipc.events.updateOccurrence.mutate>[0] };

export type DeleteCall =
  | { route: 'delete'; input: Parameters<typeof ipc.events.delete.mutate>[0] }
  | { route: 'deleteOccurrence'; input: Parameters<typeof ipc.events.deleteOccurrence.mutate>[0] };

/**
 * The call an edit makes. `series` is the series itself, needed for "All events" from an
 * occurrence: core takes a series' timing as its first occurrence's, so a time change made on
 * another occurrence is moved onto the series by the same amount (the adapter spec's "All events
 * from a later occurrence"). An occurrence moved to another day by "This and following" or "All
 * events" takes the series' weekdays with it (`shiftWeekdays`), unless the patch sets the rule.
 */
export function planEdit(
  target: EventTarget,
  scope: OccurrenceScope,
  patch: EventPatch,
  series?: Event,
): EditCall {
  const occurrence = seriesOccurrenceOf(target);
  if (!occurrence) return { route: 'update', input: { id: target.event.id, ...patch } };
  if (scope !== 'this') {
    const rule = (series ?? target.event).recurrenceRule;
    const moved = daysMoved(patch, occurrence);
    if (rule && patch.recurrenceRule === undefined && shiftWeekdays(rule, moved) !== rule) {
      patch = { ...patch, recurrenceRule: shiftWeekdays(rule, moved) };
    }
  }
  if (scope !== 'all') {
    return {
      route: 'updateOccurrence',
      input: {
        seriesId: occurrence.seriesId,
        originalStartAt: occurrence.originalStartAt,
        scope,
        ...patch,
      },
    };
  }
  const seriesEvent = series ?? target.event;
  if (seriesEvent.id !== occurrence.seriesId) {
    throw new Error(
      `The series of ${target.event.id} is ${occurrence.seriesId}, not ${seriesEvent.id}`,
    );
  }
  return {
    route: 'update',
    input: { id: seriesEvent.id, ...onSeries(patch, occurrence, seriesEvent) },
  };
}

/** The call a delete makes. */
export function planDelete(target: EventTarget, scope: OccurrenceScope): DeleteCall {
  const occurrence = seriesOccurrenceOf(target);
  if (!occurrence) return { route: 'delete', input: { id: target.event.id } };
  if (scope === 'all') return { route: 'delete', input: { id: occurrence.seriesId } };
  return {
    route: 'deleteOccurrence',
    input: { seriesId: occurrence.seriesId, originalStartAt: occurrence.originalStartAt, scope },
  };
}

// how many local days a patch moves the occurrence's start: 0 for a change of time alone
function daysMoved(patch: EventPatch, occurrence: SeriesOccurrence): number {
  const from = DateTime.fromJSDate(occurrence.start).startOf('day');
  const to = patch.startDate
    ? DateTime.fromISO(patch.startDate)
    : patch.startAt
      ? DateTime.fromJSDate(patch.startAt).startOf('day')
      : from;
  return Math.round(to.diff(from, 'days').days);
}

// `base` moved as `from` was moved to `to`, by the calendar and the clock: as many days, and as
// many hours and minutes of the day. Not by the time between them: a meeting moved from Monday
// 10:00 to the Saturday before at 10:00 is 47 hours earlier when the clocks changed that Sunday,
// and the series, shifted by those 47 hours, met at 11:00.
function movedAsOnClock(base: Date, from: Date, to: Date): Date {
  const before = DateTime.fromJSDate(from);
  const after = DateTime.fromJSDate(to);
  const days = Math.round(after.startOf('day').diff(before.startOf('day'), 'days').days);
  const minutes = after.hour * 60 + after.minute - (before.hour * 60 + before.minute);
  return DateTime.fromJSDate(base)
    .plus({ days })
    .setZone('utc', { keepLocalTime: true })
    .plus({ minutes })
    .setZone('system', { keepLocalTime: true })
    .toJSDate();
}

// a patch made on one occurrence, as the same change to the series: timing moved by the amount the
// occurrence's moved, everything else as it is
function onSeries(patch: EventPatch, occurrence: SeriesOccurrence, series: Event): EventPatch {
  const { startAt, endAt, startDate, endDate, ...rest } = patch;
  const out: EventPatch = { ...rest };
  if (startAt !== undefined || endAt !== undefined) {
    out.startAt = movedAsOnClock(series.startAt, occurrence.start, startAt ?? occurrence.start);
    out.endAt = movedAsOnClock(series.endAt, occurrence.end, endAt ?? occurrence.end);
  }
  if (startDate !== undefined || endDate !== undefined) {
    const from = toDateString(occurrence.start);
    const to = toDateString(occurrence.end);
    const seriesStart = series.startDate ?? toDateString(series.startAt);
    const seriesEnd = series.endDate ?? toDateString(series.endAt);
    const shift = (date: DateString | undefined, base: DateString, onto: DateString) =>
      date === undefined ? onto : addDaysToDateString(onto, daysBetween(base, date));
    out.startDate = shift(startDate, from, seriesStart);
    out.endDate = shift(endDate, to, seriesEnd);
  }
  return out;
}
