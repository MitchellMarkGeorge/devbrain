import type { CalendarId, EventId } from '@common/ids';
import { isOccurrenceStart, seriesRule } from '@common/recurrence';
import {
  EventKind,
  EventStatus,
  LinkState,
  type Calendar,
  type Event,
  type EventInstance,
  type OriginalStart,
} from '@common/types';
import { fromDateString, toDateString } from '@common/dates';
import type { EventFields } from '../fixtures/calendar';
import {
  originalStartToDate,
  isDayStart,
  originalStartOf,
  sameOriginalStart,
} from '@common/original-starts';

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
  extra: EventFields = {},
): Event {
  const calendarId = extra.calendarId ?? ('cal_work' as CalendarId);
  return {
    id: id as EventId,
    calendarId,
    // its calendar's id; the store reads its name and colour as core does (FakeCalendar.read)
    calendar: { id: calendarId, name: '', color: null },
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
    ...extra,
  };
}

export class FakeCalendar {
  constructor(
    public calendars: Calendar[] = [],
    public events: Event[] = [],
  ) {}

  /** An event as core reads it: with its calendar's name and colour as they are now. */
  read(event: Event): Event {
    const calendar = this.calendars.find((c) => c.id === event.calendarId);
    if (!calendar) return event;
    return { ...event, calendar: { id: calendar.id, name: calendar.name, color: calendar.color } };
  }

  find(id: unknown): Event | undefined {
    return this.events.find((event) => event.id === id);
  }

  /**
   * core's getInstance for a found event: a series' meeting at `start` is its row when it has one,
   * else the series there, cancelled when its exdates hold the start, and no longer in the series
   * when the series' rule doesn't make it; a former series named by another start than its own
   * is no longer in the series either; anything else is itself, cancelled when sync removed it
   */
  instance(event: Event, asked?: OriginalStart): EventInstance {
    const removed = (found: Event) => found.external?.state === LinkState.REMOVED;
    // as core reads a link's start: an instant for an all-day event's instance is its local day
    const byDay = event.recurrenceRule
      ? event.allDay
      : event.originalStartAt !== null && isDayStart(event.originalStartAt);
    const start = asked !== undefined && !isDayStart(asked) && byDay ? toDateString(asked) : asked;
    const own = { start: startTimeOf(event), end: endTimeOf(event) };
    const withStart = start !== undefined ? { originalStart: start } : {};
    // a series that stopped repeating, named by a start other than the one it kept
    const formerSeries =
      !event.recurrenceRule &&
      start !== undefined &&
      event.seriesId === null &&
      event.originalStartAt !== null &&
      !sameOriginalStart(event.originalStartAt, start);
    if (formerSeries) {
      return { event, ...own, ...withStart, cancelled: true, notInSeries: true };
    }
    if (!event.recurrenceRule || start === undefined) {
      return { event, ...own, ...withStart, cancelled: removed(event) };
    }
    const row = this.events.find(
      (found) =>
        found.seriesId === event.id &&
        found.originalStartAt !== null &&
        sameOriginalStart(found.originalStartAt, start),
    );
    if (row) {
      return {
        event: row,
        start: startTimeOf(row),
        end: endTimeOf(row),
        ...withStart,
        cancelled: removed(row),
      };
    }
    const length = endTimeOf(event).getTime() - startTimeOf(event).getTime();
    const passedOver = (event.exdates ?? []).some((at) => sameOriginalStart(at, start));
    const notInSeries =
      !passedOver && !isOccurrenceStart(seriesRule(event, event.recurrenceRule), start);
    const at = originalStartToDate(start);
    return {
      event,
      start: at,
      end: new Date(at.getTime() + length),
      ...withStart,
      cancelled: removed(event) || passedOver || notInSeries,
      ...(notInSeries && { notInSeries: true }),
    };
  }

  /** core's listForCalendar: the visible calendars' events that may occur in the range */
  listForCalendar(start: Date, end: Date, calendarIds?: string[]): Event[] {
    const visible = new Set(this.calendars.filter((c) => c.visible).map((c) => c.id));
    return this.events
      .filter(
        (event) =>
          visible.has(event.calendarId) &&
          (!calendarIds || calendarIds.includes(event.calendarId)) &&
          event.startAt < end &&
          (event.recurrenceRule !== null || event.endAt > start),
      )
      .map((event) => this.read(event));
  }

  setVisible(id: unknown, visible: boolean): Calendar {
    const calendar = this.calendars.find((c) => c.id === id);
    if (!calendar) throw new Error(`${String(id)} not found`);
    calendar.visible = visible;
    return calendar;
  }

  create(fields: EventFields & { title: string; startAt: Date; endAt: Date }): Event {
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
    originalStartAt: OriginalStart,
    scope: 'this' | 'following',
    fields: EventFields,
  ): Event {
    const series = this.find(seriesId);
    if (!series) throw new Error(`${String(seriesId)} not found`);
    // shown where core shows it: an all-day one on its day here
    const length = endTimeOf(series).getTime() - startTimeOf(series).getTime();
    const start = originalStartToDate(originalStartAt);
    const end = new Date(start.getTime() + length);
    const base: Event = series.allDay
      ? {
          ...series,
          startAt: start,
          endAt: end,
          startDate: toDateString(start),
          endDate: toDateString(end),
        }
      : { ...series, startAt: start, endAt: end };
    const key = isDayStart(originalStartAt) ? originalStartAt : originalStartAt.getTime();
    const row: Event =
      scope === 'this'
        ? {
            ...base,
            id: `${series.id}_${key}` as EventId,
            recurrenceRule: null,
            seriesId: series.id,
            originalStartAt,
            exdates: [],
            ...fields,
          }
        : { ...base, id: `${series.id}_from${key}` as EventId, ...fields };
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

  deleteOccurrence(seriesId: unknown, originalStartAt: OriginalStart): void {
    const series = this.find(seriesId);
    if (!series) throw new Error(`${String(seriesId)} not found`);
    series.exdates = [...(series.exdates ?? []), originalStartAt];
  }
}

// where an event starts and ends here: an all-day one on its dates, a timed one at its instants
function startTimeOf(event: Event): Date {
  return originalStartToDate(originalStartOf(event));
}

function endTimeOf(event: Event): Date {
  return event.allDay && event.endDate ? fromDateString(event.endDate) : event.endAt;
}
