import type { CalendarId, EventId } from '@common/ids';
import { type AllDayDates, type Calendar, type Event, EventKind, EventStatus } from '@common/types';
import { parseDateString } from '@common/dates';

const CREATED = new Date('2026-09-01T12:00:00Z');

export const WORK: Calendar = {
  id: 'cal_work' as CalendarId,
  sourceId: null,
  externalId: null,
  name: 'Work',
  color: '#22c55e',
  timeZone: null,
  isPrimary: true,
  selected: true,
  visible: true,
  historyLoadedFrom: null,
  createdAt: CREATED,
  updatedAt: CREATED,
};

/** An event's fields, its days given whole (an all-day event) or left out (a timed one) */
export type EventFields = Partial<Omit<Event, keyof AllDayDates>> &
  (Partial<Record<keyof AllDayDates, never>> | AllDayDates);

/** An event as core returns it, with the given fields over a timed one-off's defaults */
export function event(fields: EventFields & Pick<Event, 'id' | 'startAt' | 'endAt'>): Event {
  const calendarId = fields.calendarId ?? WORK.id;
  return {
    calendarId,
    // its calendar as core reads it: Work's, or a plain one for another id
    calendar:
      calendarId === WORK.id
        ? { id: WORK.id, name: WORK.name, color: WORK.color }
        : { id: calendarId, name: 'Calendar', color: null },
    title: 'Standup',
    description: null,
    allDay: false,
    startDate: null,
    endDate: null,
    timeZone: null,
    location: null,
    recurrenceRule: null,
    seriesId: null,
    originalStartAt: null,
    overrideStarts: [],
    status: EventStatus.CONFIRMED,
    response: null,
    kind: EventKind.DEFAULT,
    meetingUrl: null,
    color: null,
    exdates: [],
    external: null,
    createdAt: CREATED,
    updatedAt: CREATED,
    favoritedAt: null,
    viewedAt: null,
    ...fields,
  };
}

export const id = (value: string) => value as EventId;

/** A timed series in a zone: its first occurrence's instants and rule */
export function timedSeries(
  name: string,
  startAt: string,
  minutes: number,
  timeZone: string,
  recurrenceRule: string,
  exdates: Date[] = [],
): Event {
  const start = new Date(startAt);
  return event({
    id: id(name),
    title: name,
    startAt: start,
    endAt: new Date(start.getTime() + minutes * 60_000),
    timeZone,
    recurrenceRule,
    exdates,
  });
}

/** An all-day series from its dates, the instants at local midnight as core stores them */
export function allDaySeries(
  name: string,
  startDate: string,
  endDate: string,
  recurrenceRule: string,
  // the days it passes over: an all-day series' occurrences are identified by day
  exdates: string[] = [],
): Event {
  return event({
    id: id(name),
    title: name,
    allDay: true,
    startDate: parseDateString(startDate),
    endDate: parseDateString(endDate),
    startAt: localMidnight(startDate),
    endAt: localMidnight(endDate),
    recurrenceRule,
    exdates: exdates.map(parseDateString),
  });
}

export function localMidnight(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
}
