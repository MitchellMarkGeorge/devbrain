import { describe, it, expect, beforeEach, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { generateId } from '@common/ids';
import {
  createEvent,
  deleteEvent,
  getEvent,
  getEventsByIds,
  listEventsForCalendar,
  updateEvent,
} from '../../events';
import { events } from '@main/db/schema/events';
import { InvalidInputError, NotFoundError } from '../../shared/errors';
import type { Change } from '../../scope';
import { createDb, testScope, noHistory } from '../utils';

// a fixed "day view" window, used across the listForCalendar range tests so
// overlap behavior at the edges is deterministic rather than tied to
// whatever Date.now() happens to be when the suite runs
const RANGE_START = new Date('2026-06-10T00:00:00.000Z');
const RANGE_END = new Date('2026-06-10T23:59:59.999Z');

function hoursAfter(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

let db: BetterSQLite3Database;
let scope: ReturnType<typeof testScope>;

beforeEach(() => {
  db = createDb();
  scope = testScope(db);
});

describe('createEvent', () => {
  it('creates an event and returns it with an assigned id', async () => {
    const startAt = new Date('2026-06-10T10:00:00.000Z');
    const endAt = new Date('2026-06-10T11:00:00.000Z');
    const event = createEvent(scope, { title: 'Standup', startAt, endAt });
    expect(event.id).toBeTruthy();
    expect(event.title).toBe('Standup');
    expect(event.startAt.getTime()).toBe(startAt.getTime());
    expect(event.endAt.getTime()).toBe(endAt.getTime());
  });

  it('defaults optional fields to null when not provided', async () => {
    const event = createEvent(scope, {
      title: 'Minimal',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    expect(event.description).toBeNull();
    expect(event.allDay).toBe(false);
    expect(event.location).toBeNull();
    expect(event.recurrenceRule).toBeNull();
    expect(event.meetingUrl).toBeNull();
    expect(event.color).toBeNull();
  });

  it('stores the provided optional fields', async () => {
    const event = createEvent(scope, {
      title: 'Full',
      description: 'Details',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
      allDay: false,
      location: 'Room 1',
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO',
      meetingUrl: 'https://example.com/meet',
      color: '#00ff00',
    });
    expect(event.description).toBe('Details');
    expect(event.allDay).toBe(false);
    expect(event.location).toBe('Room 1');
    expect(event.recurrenceRule).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO');
    expect(event.meetingUrl).toBe('https://example.com/meet');
    expect(event.color).toBe('#00ff00');
  });

  it('throws when endAt is before startAt', async () => {
    expect(() =>
      createEvent(scope, {
        title: 'Backwards',
        startAt: new Date('2026-06-10T11:00:00.000Z'),
        endAt: new Date('2026-06-10T10:00:00.000Z'),
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message: expect.stringMatching(/endAt must not be before startAt/i),
      }),
    );
  });
  it('accepts the RFC 5545 lines a series can have', () => {
    for (const recurrenceRule of [
      'RRULE:FREQ=DAILY;COUNT=5',
      'rrule:FREQ=WEEKLY;BYDAY=MO,WE',
      'RRULE:FREQ=WEEKLY;UNTIL=20261231T235959Z\nEXDATE;TZID=America/Toronto:20260615T090000',
      'RRULE:FREQ=MONTHLY\nRDATE:20260620T090000Z,20260621T090000Z\nEXRULE:FREQ=YEARLY',
      'RRULE:FREQ=WEEKLY\nEXDATE;VALUE=DATE:20260615',
    ]) {
      const event = createEvent(scope, {
        title: 'Series',
        startAt: new Date('2026-06-01T09:00:00.000Z'),
        endAt: new Date('2026-06-01T10:00:00.000Z'),
        recurrenceRule,
      });
      expect(event.recurrenceRule).toBe(recurrenceRule);
    }
  });

  it('refuses a rule FullCalendar could not expand, writing nothing', () => {
    for (const recurrenceRule of [
      '',
      'FREQ=DAILY',
      'DTSTART:20260601T090000Z\nRRULE:FREQ=DAILY',
      'RRULE:FREQ=SOMETIMES;COUNT=5',
      'RRULE:COUNT=5',
      'RRULE:FREQ=DAILY;FOO=1',
      // rrule, which FullCalendar expands with too, reads weekdays in upper case only
      'RRULE:FREQ=WEEKLY;BYDAY=mo',
      'RRULE:FREQ=WEEKLY;BYDAY=XX',
      'RRULE:FREQ=DAILY;COUNT=5;UNTIL=20261231T000000Z',
      'RRULE:FREQ=DAILY\nRRULE:FREQ=WEEKLY\nEXDATE:June 15',
      'EXDATE:20260615T090000Z',
    ]) {
      expect(
        () =>
          createEvent(scope, {
            title: 'Series',
            startAt: new Date('2026-06-01T09:00:00.000Z'),
            endAt: new Date('2026-06-01T10:00:00.000Z'),
            recurrenceRule,
          }),
        recurrenceRule,
      ).toThrow(InvalidInputError);
    }
    expect(db.select().from(events).all()).toEqual([]);
  });

  it('checks a rule given to updateEvent the same way', () => {
    const event = createEvent(scope, {
      title: 'Once',
      startAt: new Date('2026-06-01T09:00:00.000Z'),
      endAt: new Date('2026-06-01T10:00:00.000Z'),
    });
    expect(() => updateEvent(scope, event.id, { recurrenceRule: 'FREQ=DAILY' })).toThrow(
      InvalidInputError,
    );
    expect(
      updateEvent(scope, event.id, { recurrenceRule: 'RRULE:FREQ=DAILY' }).recurrenceRule,
    ).toBe('RRULE:FREQ=DAILY');
  });
});

describe('getEvent', () => {
  it('returns the event for a valid id', async () => {
    const created = createEvent(scope, {
      title: 'Find me',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    const found = getEvent(db, created.id);
    expect(found.id).toBe(created.id);
    expect(found.title).toBe('Find me');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => getEvent(db, generateId('event'))).toThrow(NotFoundError);
  });
});

describe('getEventsByIds', () => {
  it('returns all events matching the provided ids', async () => {
    const a = createEvent(scope, {
      title: 'A',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    const b = createEvent(scope, {
      title: 'B',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    createEvent(scope, {
      title: 'C',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    }); // not requested

    const result = getEventsByIds(db, [a.id, b.id]);
    expect(result).toHaveLength(2);
    const ids = result.map((e) => e.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
  });

  it('returns an empty array when none of the ids match', async () => {
    const result = getEventsByIds(db, [generateId('event'), generateId('event')]);
    expect(result).toHaveLength(0);
  });
});

describe('updateEvent', () => {
  it('updates the title', async () => {
    const event = createEvent(scope, {
      title: 'Old title',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    const updated = updateEvent(scope, event.id, { title: 'New title' });
    expect(updated.title).toBe('New title');
  });

  it('persists fields that were not passed', async () => {
    const event = createEvent(scope, {
      title: 'Original',
      description: 'Keep me',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    const updated = updateEvent(scope, event.id, { title: 'Changed' });
    expect(updated.description).toBe('Keep me');
  });

  it('updates startAt and endAt together', async () => {
    const event = createEvent(scope, {
      title: 'Move me',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    const newStart = new Date('2026-06-11T14:00:00.000Z');
    const newEnd = new Date('2026-06-11T15:00:00.000Z');
    const updated = updateEvent(scope, event.id, {
      startAt: newStart,
      endAt: newEnd,
    });
    expect(updated.startAt.getTime()).toBe(newStart.getTime());
    expect(updated.endAt.getTime()).toBe(newEnd.getTime());
  });

  it('throws when moving endAt alone before the existing startAt', async () => {
    const event = createEvent(scope, {
      title: 'Event',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    expect(() =>
      updateEvent(scope, event.id, { endAt: new Date('2026-06-10T09:00:00.000Z') }),
    ).toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message: expect.stringMatching(/endAt must not be before startAt/i),
      }),
    );
  });

  it('throws when moving startAt alone past the existing endAt', async () => {
    const event = createEvent(scope, {
      title: 'Event',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    expect(() =>
      updateEvent(scope, event.id, { startAt: new Date('2026-06-10T12:00:00.000Z') }),
    ).toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message: expect.stringMatching(/endAt must not be before startAt/i),
      }),
    );
  });

  it('clears recurrenceRule when explicitly set to null', async () => {
    const event = createEvent(scope, {
      title: 'Recurring',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO',
    });
    const updated = updateEvent(scope, event.id, { recurrenceRule: null });
    expect(updated.recurrenceRule).toBeNull();
  });

  it('removes the meeting link when it is set to null', () => {
    const event = createEvent(scope, {
      title: 'Sync',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
      meetingUrl: 'https://meet.example.com/sync',
    });
    expect(updateEvent(scope, event.id, { meetingUrl: null }).meetingUrl).toBeNull();
    expect(getEvent(db, event.id).meetingUrl).toBeNull();
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => updateEvent(scope, generateId('event'), { title: 'Ghost' })).toThrow(
      NotFoundError,
    );
  });
});

describe('deleteEvent', () => {
  it('deletes an existing event', async () => {
    const event = createEvent(scope, {
      title: 'Delete me',
      startAt: new Date('2026-06-10T10:00:00.000Z'),
      endAt: new Date('2026-06-10T11:00:00.000Z'),
    });
    deleteEvent(scope, event.id);
    expect(() => getEvent(db, event.id)).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => deleteEvent(scope, generateId('event'))).toThrow(NotFoundError);
  });
});

describe('event changes', () => {
  const startAt = new Date('2026-06-10T10:00:00.000Z');
  const endAt = new Date('2026-06-10T11:00:00.000Z');

  function record() {
    const changes: Change[] = [];
    scope.changes.add((change) => changes.push(change));
    return changes;
  }

  it('sends each create, update and delete with what it wrote', async () => {
    const changes = record();

    const event = createEvent(scope, { title: 'Standup', startAt, endAt });
    const updated = updateEvent(scope, event.id, { title: 'Retro' });
    deleteEvent(scope, event.id);

    expect(changes).toEqual([
      { area: 'event', type: 'created', event },
      { area: 'event', type: 'updated', event: updated },
      { area: 'event', type: 'deleted', eventIds: [event.id] },
    ]);
    expect(updated.title).toBe('Retro');
  });

  it("deleting a series sends its occurrence rows' ids with it", async () => {
    const series = createEvent(scope, {
      title: 'Weekly',
      startAt,
      endAt,
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const [occurrence] = db
      .insert(events)
      .values({
        title: 'Weekly, moved',
        startAt: hoursAfter(startAt, 24 * 7 + 1),
        endAt: hoursAfter(endAt, 24 * 7 + 1),
        seriesId: series.id,
        originalStartAt: hoursAfter(startAt, 24 * 7),
      })
      .returning()
      .all();
    const changes = record();

    deleteEvent(scope, series.id);

    expect(changes).toEqual([
      { area: 'event', type: 'deleted', eventIds: [series.id, occurrence.id] },
    ]);
  });

  it('sends nothing when the write is refused', async () => {
    const changes = record();

    expect(() => deleteEvent(scope, generateId('event'))).toThrow(NotFoundError);
    expect(() => updateEvent(scope, generateId('event'), { title: 'Nope' })).toThrow(NotFoundError);
    expect(() =>
      createEvent(scope, { title: 'Backwards', startAt: endAt, endAt: startAt }),
    ).toThrow();

    expect(changes).toEqual([]);
  });

  it('writes and sends nothing when what it wrote cannot be indexed', () => {
    const event = createEvent(scope, { title: 'Standup', startAt, endAt });
    const changes = record();
    db.run(sql`DROP TABLE search_index`);

    expect(() => createEvent(scope, { title: 'Retro', startAt, endAt })).toThrow();
    expect(() => updateEvent(scope, event.id, { title: 'Retro' })).toThrow();
    expect(() => deleteEvent(scope, event.id)).toThrow();

    expect(db.select().from(events).all()).toMatchObject([{ id: event.id, title: 'Standup' }]);
    expect(changes).toEqual([]);
  });

  it('a listener that throws fails neither the write nor the other listeners', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    scope.changes.add(() => {
      throw new Error('listener failed');
    });
    const changes = record();

    try {
      const event = createEvent(scope, { title: 'Standup', startAt, endAt });
      expect(getEvent(db, event.id)).toMatchObject({ title: 'Standup' });
    } finally {
      error.mockRestore();
    }
    expect(changes).toHaveLength(1);
  });

  it('stops sending to a listener once it unsubscribes', async () => {
    const listener = vi.fn();
    const unsubscribe = scope.changes.add(listener);

    const event = createEvent(scope, { title: 'Standup', startAt, endAt });
    unsubscribe();
    deleteEvent(scope, event.id);

    expect(listener).toHaveBeenCalledOnce();
  });
});

describe('listEventsForCalendar range', () => {
  it('includes a non-recurring event fully inside the range', async () => {
    const event = createEvent(scope, {
      title: 'Inside',
      startAt: hoursAfter(RANGE_START, 2),
      endAt: hoursAfter(RANGE_START, 3),
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result.map((e) => e.id)).toContain(event.id);
  });

  it('includes a non-recurring event that starts before the range and ends inside it', async () => {
    const event = createEvent(scope, {
      title: 'Straddles start',
      startAt: hoursAfter(RANGE_START, -6), // day before, 6pm
      endAt: hoursAfter(RANGE_START, 2),
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result.map((e) => e.id)).toContain(event.id);
  });

  it('includes a non-recurring event that starts inside the range and ends after it', async () => {
    const event = createEvent(scope, {
      title: 'Straddles end',
      startAt: hoursAfter(RANGE_START, 20),
      endAt: hoursAfter(RANGE_START, 30), // spills into the next day
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result.map((e) => e.id)).toContain(event.id);
  });

  it('includes a non-recurring event that spans the entire range', async () => {
    const event = createEvent(scope, {
      title: 'Multi-day conference',
      startAt: hoursAfter(RANGE_START, -24),
      endAt: hoursAfter(RANGE_START, 48),
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result.map((e) => e.id)).toContain(event.id);
  });

  it('excludes a non-recurring event entirely before the range', async () => {
    const event = createEvent(scope, {
      title: 'Yesterday',
      startAt: hoursAfter(RANGE_START, -5),
      endAt: hoursAfter(RANGE_START, -2),
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result.map((e) => e.id)).not.toContain(event.id);
  });

  it('excludes a non-recurring event entirely after the range', async () => {
    const event = createEvent(scope, {
      title: 'Tomorrow',
      startAt: hoursAfter(RANGE_END, 2),
      endAt: hoursAfter(RANGE_END, 3),
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result.map((e) => e.id)).not.toContain(event.id);
  });

  it('includes a recurring event whose anchor start falls before the range end', async () => {
    // e.g. a weekly standup that started long before this particular week
    const event = createEvent(scope, {
      title: 'Weekly standup',
      startAt: new Date('2025-01-06T10:00:00.000Z'),
      endAt: new Date('2025-01-06T10:30:00.000Z'),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO',
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result.map((e) => e.id)).toContain(event.id);
  });

  it('excludes a recurring event whose anchor start is after the range end', async () => {
    const event = createEvent(scope, {
      title: 'Future series',
      startAt: hoursAfter(RANGE_END, 24),
      endAt: hoursAfter(RANGE_END, 24.5),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO',
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result.map((e) => e.id)).not.toContain(event.id);
  });

  it('orders results by startAt ascending', async () => {
    const later = createEvent(scope, {
      title: 'Later',
      startAt: hoursAfter(RANGE_START, 10),
      endAt: hoursAfter(RANGE_START, 11),
    });
    const earlier = createEvent(scope, {
      title: 'Earlier',
      startAt: hoursAfter(RANGE_START, 2),
      endAt: hoursAfter(RANGE_START, 3),
    });
    const result = await listEventsForCalendar(scope, noHistory, RANGE_START, RANGE_END);
    expect(result[0].id).toBe(earlier.id);
    expect(result[1].id).toBe(later.id);
  });
});
