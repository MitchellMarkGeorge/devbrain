import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventService } from '../../events/service';
import { createNote, getNote } from '../../notes';
import { TaskService } from '../../tasks/service';
import { InvalidInputError } from '../../shared/errors';
import { createDb, testScope } from '../utils';
import { ArchiveService } from '../../archive/service';
import { listCalendars, setCalendarVisible } from '../../calendars';
import { parseDateString } from '@common/dates';

// An event's instances and their original starts (events.originalStartAt): a one-off is named by
// the start it was made with, and keeps it when it moves; making it repeat makes that instance the
// series' first occurrence, and the links follow it.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// a Tuesday, 14:00 UTC
const START = new Date('2026-06-02T14:00:00.000Z');
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);

let db: BetterSQLite3Database;
let workspacePath: string;
let events: EventService;
let scope: ReturnType<typeof testScope>;
let tasks: TaskService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-instances-'));
  events = new EventService(db);
  scope = testScope(db, path.join(workspacePath, 'notes'));
  tasks = new TaskService(db);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

function kickoff() {
  return events.createEvent({
    title: 'Kickoff',
    startAt: START,
    endAt: after(START, HOUR),
    timeZone: 'UTC',
  });
}

describe('original starts', () => {
  it('gives a one-off its start, and a series none', () => {
    expect(kickoff().originalStartAt).toEqual(START);
    const series = events.createEvent({
      title: '1:1',
      startAt: START,
      endAt: START,
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    expect(series.originalStartAt).toBeNull();
  });

  it('identifies an all-day one-off by its first day', () => {
    const event = events.createEvent({
      title: 'Offsite',
      startAt: START,
      endAt: START,
      allDay: true,
      startDate: parseDateString('2026-06-02'),
      endDate: parseDateString('2026-06-03'),
    });
    expect(event.originalStartAt).toBe('2026-06-02');
  });

  it('keeps a moved one-off and its links where they were named', async () => {
    const event = kickoff();
    const note = await createNote(scope, { linkedEventId: event.id });
    events.updateEvent(event.id, { startAt: after(START, DAY), endAt: after(START, DAY + HOUR) });

    expect(events.getById(event.id).originalStartAt).toEqual(START);
    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: event.id,
      linkedEventOriginalStart: START,
    });
  });
});

describe('an event that gains a rule', () => {
  it("keeps the one-off's links: its instance is the series' first occurrence", async () => {
    const event = kickoff();
    const note = await createNote(scope, { linkedEventId: event.id });
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });

    const series = events.updateEvent(event.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY' });

    expect(series.originalStartAt).toBeNull();
    for (const link of [getNote(scope.db, note.id), tasks.getById(task.id)]) {
      expect(link).toMatchObject({ linkedEventId: event.id, linkedEventOriginalStart: START });
    }
  });

  it('moves the links to the first occurrence when the one-off had moved since it was made', async () => {
    const event = kickoff();
    const note = await createNote(scope, { linkedEventId: event.id });
    const moved = after(START, DAY);

    events.updateEvent(event.id, {
      startAt: moved,
      endAt: after(moved, HOUR),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });

    expect(getNote(scope.db, note.id).linkedEventOriginalStart).toEqual(moved);
  });

  it('moves them to the first occurrence the rule makes when it skips the start', async () => {
    const event = kickoff();
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });
    // made on a Tuesday, repeating on Mondays: the first occurrence is the Monday after
    events.updateEvent(event.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO' });
    expect(tasks.getById(task.id).linkedEventOriginalStart).toEqual(after(START, 6 * DAY));
  });

  it('refuses a rule on an override', () => {
    const series = events.createEvent({
      title: '1:1',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const row = events.updateOccurrence({ seriesId: series.id, originalStartAt: START }, 'this', {
      title: 'Moved',
    });
    expect(() => events.updateEvent(row.id, { recurrenceRule: 'RRULE:FREQ=DAILY' })).toThrow(
      InvalidInputError,
    );
  });
});

describe('an event that loses its rule', () => {
  it('becomes a one-off named by its start, and keeps the links to its first occurrence', async () => {
    const series = events.createEvent({
      title: '1:1',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const note = await createNote(scope, {
      linkedEventId: series.id,
      linkedEventOriginalStart: START,
    });

    const event = events.updateEvent(series.id, { recurrenceRule: null });

    expect(event.originalStartAt).toEqual(START);
    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: START,
    });
  });
});

describe('deleting an event', () => {
  it('clears the links to any of its instances', async () => {
    const series = events.createEvent({
      title: '1:1',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const note = await createNote(scope, {
      linkedEventId: series.id,
      linkedEventOriginalStart: after(START, 7 * DAY),
    });
    const event = kickoff();
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });

    events.deleteEvent(series.id);
    events.deleteEvent(event.id);

    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: null,
      linkedEventOriginalStart: null,
    });
    expect(tasks.getById(task.id)).toMatchObject({
      linkedEventId: null,
      linkedEventOriginalStart: null,
    });
  });
});

describe('listMeetings', () => {
  const week = (n: number) => after(START, n * 7 * DAY);
  // listed a week after the first Tuesday: that one to the fifth after it
  const NOW = week(1);
  beforeEach(() => {
    events = new EventService(db, undefined, () => NOW);
  });

  // a weekly 1:1 with its second meeting moved a day and renamed, and a one-off
  function setUp() {
    const series = events.createEvent({
      title: '1:1',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const moved = events.updateOccurrence(
      { seriesId: series.id, originalStartAt: week(1) },
      'this',
      { title: '1:1, review', startAt: after(week(1), DAY), endAt: after(week(1), DAY + HOUR) },
    );
    return { series, moved, oneOff: kickoff() };
  }
  const listed = async (...args: Parameters<EventService['listMeetings']>) =>
    Object.fromEntries(
      (await events.listMeetings(...args)).map(({ event, meetings }) => [event.id, meetings]),
    );

  it('lists each event of the last week and the next four with its meetings, an override as its own', async () => {
    const { series, moved, oneOff } = setUp();
    expect(await listed()).toEqual({
      [series.id]: [0, 2, 3, 4].map((n) => ({ originalStart: week(n), startAt: week(n) })),
      [moved.id]: [{ originalStart: week(1), startAt: after(week(1), DAY) }],
      [oneOff.id]: [{ originalStart: START, startAt: START }],
    });
  });

  it('leaves out the meetings with a note, and an event left with none', async () => {
    const { series, moved, oneOff } = setUp();
    const link = (n: number) => ({ linkedEventId: series.id, linkedEventOriginalStart: week(n) });
    await createNote(scope, link(0));
    await createNote(scope, link(1));
    await createNote(scope, { linkedEventId: oneOff.id });
    // one in the trash leaves its meeting free
    const trashed = await createNote(scope, link(2));
    new ArchiveService(db).archiveNote(trashed.id);

    expect(await listed({ linkedFrom: ['note'] })).toEqual({
      [series.id]: [2, 3, 4].map((n) => ({ originalStart: week(n), startAt: week(n) })),
    });
    expect(Object.keys(await listed()).sort()).toEqual([series.id, moved.id, oneOff.id].sort());
  });

  it('leaves out the events of a hidden calendar', async () => {
    setUp();
    setCalendarVisible(testScope(db), listCalendars(db)[0].id, false);
    expect(await events.listMeetings()).toEqual([]);
  });
});
