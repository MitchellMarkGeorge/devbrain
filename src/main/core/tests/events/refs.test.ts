import { describe, it, expect, beforeEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { generateId } from '@common/ids';
import { EventService } from '../../events/service';
import { linkColumns, linkFilter, normalize, resolve, storedFormOf } from '../../events/refs';
import { InvalidInputError, NotFoundError } from '../../shared/errors';
import { createDb } from '../utils';

// Refs to events (core/events/refs.ts): a one-off, a meeting's own row, or a series and the start
// of one of its meetings.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// a Tuesday
const START = new Date('2026-06-02T14:00:00.000Z');
const week = (n: number) => new Date(START.getTime() + n * 7 * DAY);

let db: BetterSQLite3Database;
let events: EventService;

beforeEach(() => {
  db = createDb();
  events = new EventService(db);
});

function weekly() {
  return events.createEvent({
    title: '1:1',
    startAt: START,
    endAt: new Date(START.getTime() + HOUR / 2),
    timeZone: 'UTC',
    recurrenceRule: 'RRULE:FREQ=WEEKLY',
  });
}

function oneOff() {
  return events.createEvent({
    title: 'Demo',
    startAt: START,
    endAt: new Date(START.getTime() + HOUR),
  });
}

describe('normalize', () => {
  it('keeps a one-off as it is', () => {
    const event = oneOff();
    expect(normalize(db, { eventId: event.id })).toEqual({ eventId: event.id });
  });

  it('keeps an unedited meeting as its series and start', () => {
    const series = weekly();
    expect(normalize(db, { eventId: series.id, start: week(2) })).toEqual({
      eventId: series.id,
      start: week(2),
    });
  });

  it('names a meeting that has a row by the row, and the row alone as it is', () => {
    const series = weekly();
    const row = events.updateOccurrence({ seriesId: series.id, originalStartAt: week(1) }, 'this', {
      title: '1:1, moved',
      startAt: new Date(week(1).getTime() + DAY),
      endAt: new Date(week(1).getTime() + DAY + HOUR),
    });

    expect(normalize(db, { eventId: series.id, start: week(1) })).toEqual({ eventId: row.id });
    expect(normalize(db, { eventId: row.id })).toEqual({ eventId: row.id });
  });

  it('refuses a cancelled meeting', () => {
    const series = weekly();
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');
    expect(() => normalize(db, { eventId: series.id, start: week(3) })).toThrow(InvalidInputError);
  });

  it('refuses a start that is not one of the meetings', () => {
    const series = weekly();
    const off = [new Date(week(1).getTime() + DAY), new Date(week(1).getTime() + 1), week(-1)];
    for (const start of off) {
      expect(() => normalize(db, { eventId: series.id, start })).toThrow(InvalidInputError);
    }
  });

  it('refuses a series without a start, and a start on an event that does not repeat', () => {
    const series = weekly();
    const event = oneOff();
    expect(() => normalize(db, { eventId: series.id })).toThrow(InvalidInputError);
    expect(() => normalize(db, { eventId: event.id, start: START })).toThrow(InvalidInputError);
  });

  it('refuses an unknown event', () => {
    expect(() => normalize(db, { eventId: generateId('event') })).toThrow(NotFoundError);
  });

  it('runs inside a transaction', () => {
    const series = weekly();
    const ref = db.transaction((tx) => normalize(tx, { eventId: series.id, start: week(4) }));
    expect(ref).toEqual({ eventId: series.id, start: week(4) });
  });
});

describe('resolve', () => {
  it('is a one-off at its own times', () => {
    const event = oneOff();
    const shown = resolve(db, { eventId: event.id });
    expect(shown.event.id).toBe(event.id);
    expect(shown).toMatchObject({ start: event.startAt, end: event.endAt });
  });

  it("is an unedited meeting as the series' fields at that start, for the series' length", () => {
    const series = weekly();
    const shown = resolve(db, { eventId: series.id, start: week(2) });
    expect(shown.event).toMatchObject({ id: series.id, title: '1:1' });
    expect(shown).toMatchObject({ start: week(2), end: new Date(week(2).getTime() + HOUR / 2) });
  });

  it("is a meeting's row, from the row or from its series and start (not in normal form)", () => {
    const series = weekly();
    const moved = new Date(week(1).getTime() + DAY);
    const row = events.updateOccurrence({ seriesId: series.id, originalStartAt: week(1) }, 'this', {
      title: '1:1, moved',
      startAt: moved,
      endAt: new Date(moved.getTime() + HOUR),
    });

    for (const ref of [{ eventId: row.id }, { eventId: series.id, start: week(1) }]) {
      const shown = resolve(db, ref);
      expect(shown.event).toMatchObject({ id: row.id, title: '1:1, moved' });
      expect(shown).toMatchObject({ start: moved, end: new Date(moved.getTime() + HOUR) });
    }
  });

  it('is an all-day meeting for as many days as the series lasts', () => {
    const series = events.createEvent({
      title: 'Offsite',
      startAt: START,
      endAt: START,
      allDay: true,
      startDate: '2026-06-02',
      endDate: '2026-06-04',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const start = new Date(2026, 5, 9);
    const shown = resolve(db, { eventId: series.id, start });
    expect(shown).toMatchObject({ start, end: new Date(2026, 5, 11) });
  });

  it('shows a cancelled meeting or one the rule does not make at its date all the same', () => {
    const series = weekly();
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');
    expect(resolve(db, { eventId: series.id, start: week(3) }).start).toEqual(week(3));
  });

  it('throws NotFoundError for an unknown event', () => {
    expect(() => resolve(db, { eventId: generateId('event') })).toThrow(NotFoundError);
  });
});

describe('the link columns', () => {
  it('stores a ref normalized, and no link for a null id', () => {
    const series = weekly();
    expect(linkColumns(db, series.id, week(1))).toEqual({
      linkedEventId: series.id,
      linkedEventStart: week(1),
    });
    expect(linkColumns(db, null, undefined)).toEqual({
      linkedEventId: null,
      linkedEventStart: null,
    });
  });

  it('refuses a start without an id', () => {
    expect(() => linkColumns(db, null, START)).toThrow(InvalidInputError);
    expect(() => linkColumns(db, undefined, START)).toThrow(InvalidInputError);
    expect(() => linkFilter(db, undefined, START)).toThrow(InvalidInputError);
  });

  it("filters a meeting with a row as the row, and leaves a series' id alone matching any start", () => {
    const series = weekly();
    const row = events.updateOccurrence({ seriesId: series.id, originalStartAt: week(1) }, 'this', {
      title: 'Moved',
    });
    expect(storedFormOf(db, { eventId: series.id, start: week(1) })).toEqual({
      linkedEventId: row.id,
      linkedEventStart: null,
    });
    expect(linkFilter(db, series.id, week(1))).toEqual({
      linkedEventId: row.id,
      linkedEventStart: null,
    });
    expect(linkFilter(db, series.id, undefined)).toEqual({ linkedEventId: series.id });
    expect(linkFilter(db, null, undefined)).toEqual({ linkedEventId: null });
    expect(linkFilter(db, undefined, undefined)).toBeUndefined();
  });
});
