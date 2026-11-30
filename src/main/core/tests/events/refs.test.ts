import { describe, it, expect, beforeEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { generateId } from '@common/ids';
import { EventService } from '../../events/service';
import { linkColumns, linkFilter, normalize, resolve } from '../../events/refs';
import { InvalidInputError, NotFoundError } from '../../shared/errors';
import { createDb } from '../utils';

// Refs to events (core/events/refs.ts): an instance named by its event (a one-off or a series) and
// its original start.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// a Tuesday
const START = new Date('2026-06-02T14:00:00.000Z');
const week = (n: number) => new Date(START.getTime() + n * 7 * DAY);
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);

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
    endAt: after(START, HOUR / 2),
    timeZone: 'UTC',
    recurrenceRule: 'RRULE:FREQ=WEEKLY',
  });
}

function oneOff() {
  return events.createEvent({ title: 'Demo', startAt: START, endAt: after(START, HOUR) });
}

// a meeting edited on its own ("This event"), which gives it a row
function editedMeeting(seriesId: Parameters<EventService['getById']>[0], n: number) {
  return events.updateOccurrence({ seriesId, originalStartAt: week(n) }, 'this', {
    title: '1:1, moved',
    startAt: after(week(n), DAY),
    endAt: after(week(n), DAY + HOUR),
  });
}

describe('normalize', () => {
  it('names a one-off by its original start, which moving it leaves alone', () => {
    const event = oneOff();
    expect(normalize(db, { eventId: event.id })).toEqual({
      eventId: event.id,
      originalStart: START,
    });

    events.updateEvent(event.id, { startAt: after(START, DAY), endAt: after(START, DAY + HOUR) });
    expect(normalize(db, { eventId: event.id })).toEqual({
      eventId: event.id,
      originalStart: START,
    });
    expect(normalize(db, { eventId: event.id, originalStart: START })).toEqual({
      eventId: event.id,
      originalStart: START,
    });
  });

  it('keeps a meeting as its series and start', () => {
    const series = weekly();
    expect(normalize(db, { eventId: series.id, originalStart: week(2) })).toEqual({
      eventId: series.id,
      originalStart: week(2),
    });
  });

  it('names a meeting that has a row by its series and original start, however it is given', () => {
    const series = weekly();
    const row = editedMeeting(series.id, 1);
    const ref = { eventId: series.id, originalStart: week(1) };

    expect(normalize(db, { eventId: series.id, originalStart: week(1) })).toEqual(ref);
    expect(normalize(db, { eventId: row.id })).toEqual(ref);
    expect(normalize(db, { eventId: row.id, originalStart: week(1) })).toEqual(ref);
  });

  it("refuses a start that isn't the instance's, for a one-off or a row", () => {
    const event = oneOff();
    const row = editedMeeting(weekly().id, 1);
    expect(() => normalize(db, { eventId: event.id, originalStart: week(1) })).toThrow(
      InvalidInputError,
    );
    // the row's current start is not its original one
    expect(() => normalize(db, { eventId: row.id, originalStart: row.startAt })).toThrow(
      InvalidInputError,
    );
  });

  it('refuses a cancelled meeting', () => {
    const series = weekly();
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');
    expect(() => normalize(db, { eventId: series.id, originalStart: week(3) })).toThrow(
      InvalidInputError,
    );
  });

  it('refuses a start that is not one of the meetings, and a series without a start', () => {
    const series = weekly();
    for (const start of [after(week(1), DAY), after(week(1), 1), week(-1)]) {
      expect(() => normalize(db, { eventId: series.id, originalStart: start })).toThrow(
        InvalidInputError,
      );
    }
    expect(() => normalize(db, { eventId: series.id })).toThrow(InvalidInputError);
  });

  it('refuses an unknown event', () => {
    expect(() => normalize(db, { eventId: generateId('event') })).toThrow(NotFoundError);
  });

  it('runs inside a transaction', () => {
    const series = weekly();
    const ref = db.transaction((tx) =>
      normalize(tx, { eventId: series.id, originalStart: week(4) }),
    );
    expect(ref).toEqual({ eventId: series.id, originalStart: week(4) });
  });
});

describe('resolve', () => {
  it('is a one-off where it is now', () => {
    const event = oneOff();
    const moved = events.updateEvent(event.id, {
      startAt: after(START, DAY),
      endAt: after(START, DAY + HOUR),
    });
    const shown = resolve(db, { eventId: event.id, originalStart: START });
    expect(shown.event.id).toBe(event.id);
    expect(shown).toMatchObject({ start: moved.startAt, end: moved.endAt });
  });

  it("is an unedited meeting as the series' fields at that start, for the series' length", () => {
    const series = weekly();
    const shown = resolve(db, { eventId: series.id, originalStart: week(2) });
    expect(shown.event).toMatchObject({ id: series.id, title: '1:1' });
    expect(shown).toMatchObject({ start: week(2), end: after(week(2), HOUR / 2) });
  });

  it("is a meeting's row where it is now, from its series and start or from the row", () => {
    const series = weekly();
    const row = editedMeeting(series.id, 1);
    for (const ref of [{ eventId: series.id, originalStart: week(1) }, { eventId: row.id }]) {
      const shown = resolve(db, ref);
      expect(shown.event).toMatchObject({ id: row.id, title: '1:1, moved' });
      expect(shown).toMatchObject({ start: row.startAt, end: row.endAt });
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
    expect(resolve(db, { eventId: series.id, originalStart: start })).toMatchObject({
      start,
      end: new Date(2026, 5, 11),
    });
  });

  it('shows a meeting the rule no longer makes at its date all the same', () => {
    const series = weekly();
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');
    expect(resolve(db, { eventId: series.id, originalStart: week(3) }).start).toEqual(week(3));
  });

  it('throws NotFoundError for an unknown event', () => {
    expect(() => resolve(db, { eventId: generateId('event') })).toThrow(NotFoundError);
  });
});

describe('the link columns', () => {
  it('stores a ref normalized, and no link for a null id', () => {
    const series = weekly();
    const event = oneOff();
    expect(linkColumns(db, series.id, week(1))).toEqual({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    expect(linkColumns(db, event.id, undefined)).toEqual({
      linkedEventId: event.id,
      linkedEventOriginalStart: START,
    });
    expect(linkColumns(db, null, undefined)).toEqual({
      linkedEventId: null,
      linkedEventOriginalStart: null,
    });
  });

  it('refuses a start without an id', () => {
    expect(() => linkColumns(db, null, START)).toThrow(InvalidInputError);
    expect(() => linkColumns(db, undefined, START)).toThrow(InvalidInputError);
    expect(() => linkFilter(db, undefined, START)).toThrow(InvalidInputError);
  });

  it("filters a meeting's row as its meeting, and a series' id alone as every meeting", () => {
    const series = weekly();
    const row = editedMeeting(series.id, 1);
    expect(linkFilter(db, row.id, undefined)).toEqual({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    expect(linkFilter(db, series.id, week(2))).toEqual({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    expect(linkFilter(db, series.id, undefined)).toEqual({ linkedEventId: series.id });
    expect(linkFilter(db, null, undefined)).toEqual({ linkedEventId: null });
    expect(linkFilter(db, undefined, undefined)).toBeUndefined();
  });
});
