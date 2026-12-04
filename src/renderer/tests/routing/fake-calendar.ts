import type { CalendarId, EventId } from '@common/ids';
import { isOccurrenceStart, seriesRule } from '@common/recurrence';
import { instanceName, instanceStart, namesByDay } from '@common/all-day';
import { toDateString } from '@common/dates';
import {
  EventKind,
  EventStatus,
  LinkState,
  type Calendar,
  type Event,
  type EventInstance,
} from '@common/types';

// The calendars and events a fake main's workspace holds, answering the calendar routes the
// calendar page calls as core does where the page can tell (visibility, the range, the calendar
// asked for), and recording the writes, which change the store simply (an occurrence edit makes a
// row; a delete removes the event).

const CREATED = new Date(2026, 5, 1, 9);

export function fakeCalendar(id: string, name: string, extra: Partial<Calendar> = {}): Calendar {
  return {
    id: id as CalendarId,
    sourceId: null,
    externalId: null,
    name,
    color: '#2b7fff',
    timeZone: null,
    isPrimary: false,
    selected: true,
    visible: true,
    historyLoadedFrom: null,
    createdAt: CREATED,
    updatedAt: CREATED,
    ...extra,
  };
}

/** A timed event as core returns it, on `calendarId`, an hour from `startAt`. */
export function fakeEvent(
  id: string,
  title: string,
  startAt: Date,
  extra: Partial<Event> = {},
): Event {
  return {
    id: id as EventId,
    calendarId: 'cal_work' as CalendarId,
    title,
    description: null,
    startAt,
    endAt: new Date(startAt.getTime() + 60 * 60_000),
    allDay: false,
    startDate: null,
    endDate: null,
    timeZone: null,
    location: null,
    recurrenceRule: null,
    seriesId: null,
    originalStartAt: null,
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
    ...extra,
  };
}

export class FakeCalendar {
  constructor(
    public calendars: Calendar[] = [],
    public events: Event[] = [],
  ) {}

  find(id: unknown): Event | undefined {
    return this.events.find((event) => event.id === id);
  }

  /**
   * core's getInstance for a found event: a series' meeting at `start` is its row when it has one,
   * else the series there, cancelled when its exdates hold the start, and no longer in the series
   * when the series' rule doesn't make it; a former series named by another start than its own
   * is no longer in the series either; anything else is itself, cancelled when sync removed it
   */
  instance(event: Event, given?: Date): EventInstance {
    const removed = (found: Event) => found.external?.state === LinkState.REMOVED;
    // a series that stopped repeating, named by a start other than the one it kept
    const formerSeries =
      !event.recurrenceRule &&
      given !== undefined &&
      event.seriesId === null &&
      event.originalStartAt !== null &&
      event.originalStartAt.getTime() !== given.getTime();
    if (formerSeries) {
      return { event, start: event.startAt, end: event.endAt, cancelled: true, notInSeries: true };
    }
    if (!event.recurrenceRule || given === undefined) {
      return { event, start: event.startAt, end: event.endAt, cancelled: removed(event) };
    }
    // an all-day occurrence by its day's name, drawn at its local midnight, as core reads it
    const start = instanceName(event, given);
    const row = this.events.find(
      (found) =>
        found.seriesId === event.id && found.originalStartAt?.getTime() === start.getTime(),
    );
    if (row) return { event: row, start: row.startAt, end: row.endAt, cancelled: removed(row) };
    const length = event.endAt.getTime() - event.startAt.getTime();
    const passedOver = (event.exdates ?? []).some((at) => at.getTime() === start.getTime());
    const notInSeries =
      !passedOver && !isOccurrenceStart(seriesRule(event, event.recurrenceRule), start);
    const drawn = instanceStart(event, start);
    return {
      event,
      start: drawn,
      end: new Date(drawn.getTime() + length),
      cancelled: removed(event) || passedOver || notInSeries,
      ...(notInSeries && { notInSeries: true }),
    };
  }

  /** core's listForCalendar: the visible calendars' events that may occur in the range */
  listForCalendar(start: Date, end: Date, calendarIds?: string[]): Event[] {
    const visible = new Set(this.calendars.filter((c) => c.visible).map((c) => c.id));
    return this.events.filter(
      (event) =>
        visible.has(event.calendarId) &&
        (!calendarIds || calendarIds.includes(event.calendarId)) &&
        event.startAt < end &&
        (event.recurrenceRule !== null || event.endAt > start),
    );
  }

  setVisible(id: unknown, visible: boolean): Calendar {
    const calendar = this.calendars.find((c) => c.id === id);
    if (!calendar) throw new Error(`${String(id)} not found`);
    calendar.visible = visible;
    return calendar;
  }

  create(fields: Partial<Event> & { title: string; startAt: Date; endAt: Date }): Event {
    const event = fakeEvent(`evt_new${this.events.length + 1}`, fields.title, fields.startAt, {
      calendarId: this.calendars[0]?.id,
      ...fields,
    });
    this.events.push(event);
    return event;
  }

  update(id: unknown, fields: Partial<Event>): Event {
    const event = this.find(id);
    if (!event) throw new Error(`${String(id)} not found`);
    return Object.assign(event, fields, { updatedAt: new Date() });
  }

  /** "this": the occurrence's own row, made from the series; "following": a new series */
  updateOccurrence(
    seriesId: unknown,
    originalStartAt: Date,
    scope: 'this' | 'following',
    fields: Partial<Event>,
  ): Event {
    const series = this.find(seriesId);
    if (!series) throw new Error(`${String(seriesId)} not found`);
    const length = series.endAt.getTime() - series.startAt.getTime();
    // an all-day occurrence is named by its day's name and drawn on its day, as core does
    const drawn = instanceStart(series, originalStartAt);
    const allDay = namesByDay(series);
    const base = {
      ...series,
      startAt: drawn,
      endAt: new Date(drawn.getTime() + length),
      ...(allDay && {
        startDate: toDateString(drawn),
        endDate: toDateString(new Date(drawn.getTime() + length)),
      }),
    };
    const row: Event =
      scope === 'this'
        ? {
            ...base,
            id: `${series.id}_${originalStartAt.getTime()}` as EventId,
            recurrenceRule: null,
            seriesId: series.id,
            originalStartAt,
            exdates: [],
            ...fields,
          }
        : { ...base, id: `${series.id}_from${originalStartAt.getTime()}` as EventId, ...fields };
    series.exdates = [...(series.exdates ?? []), originalStartAt];
    if (scope === 'this') {
      series.overrideStarts = [...(series.overrideStarts ?? []), originalStartAt];
    }
    this.events.push(row);
    return row;
  }

  delete(id: unknown): void {
    this.events = this.events.filter((event) => event.id !== id && event.seriesId !== id);
  }

  deleteOccurrence(seriesId: unknown, originalStartAt: Date): void {
    const series = this.find(seriesId);
    if (!series) throw new Error(`${String(seriesId)} not found`);
    series.exdates = [...(series.exdates ?? []), originalStartAt];
  }
}
