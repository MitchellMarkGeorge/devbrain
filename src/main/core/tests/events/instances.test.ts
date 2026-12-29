import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createEvent,
  deleteEvent,
  getEvent,
  listMeetings,
  updateEvent,
  updateOccurrence,
} from '../../events';
import { NoteService } from '../../notes/service';
import { TaskService } from '../../tasks/service';
import { InvalidInputError } from '../../shared/errors';
import { createDb, testScope, noHistory } from '../utils';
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
let scope: ReturnType<typeof testScope>;
let notes: NoteService;
let tasks: TaskService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-instances-'));
  scope = testScope(db);
  notes = new NoteService(db, workspacePath);
  tasks = new TaskService(db);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

function kickoff() {
  return createEvent(scope, {
    title: 'Kickoff',
    startAt: START,
    endAt: after(START, HOUR),
    timeZone: 'UTC',
  });
}

describe('original starts', () => {
  it('gives a one-off its start, and a series none', () => {
    expect(kickoff().originalStartAt).toEqual(START);
    const series = createEvent(scope, {
      title: '1:1',
      startAt: START,
      endAt: START,
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    expect(series.originalStartAt).toBeNull();
  });

  it('identifies an all-day one-off by its first day', () => {
    const event = createEvent(scope, {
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
    const note = await notes.createNote({ linkedEventId: event.id });
    updateEvent(scope, event.id, { startAt: after(START, DAY), endAt: after(START, DAY + HOUR) });

    expect(getEvent(db, event.id).originalStartAt).toEqual(START);
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: event.id,
      linkedEventOriginalStart: START,
    });
  });
});

describe('an event that gains a rule', () => {
  it("keeps the one-off's links: its instance is the series' first occurrence", async () => {
    const event = kickoff();
    const note = await notes.createNote({ linkedEventId: event.id });
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });

    const series = updateEvent(scope, event.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY' });

    expect(series.originalStartAt).toBeNull();
    for (const link of [notes.getById(note.id), tasks.getById(task.id)]) {
      expect(link).toMatchObject({ linkedEventId: event.id, linkedEventOriginalStart: START });
    }
  });

  it('moves the links to the first occurrence when the one-off had moved since it was made', async () => {
    const event = kickoff();
    const note = await notes.createNote({ linkedEventId: event.id });
    const moved = after(START, DAY);

    updateEvent(scope, event.id, {
      startAt: moved,
      endAt: after(moved, HOUR),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });

    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(moved);
  });

  it('moves them to the first occurrence the rule makes when it skips the start', async () => {
    const event = kickoff();
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });
    // made on a Tuesday, repeating on Mondays: the first occurrence is the Monday after
    updateEvent(scope, event.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO' });
    expect(tasks.getById(task.id).linkedEventOriginalStart).toEqual(after(START, 6 * DAY));
  });

  it('refuses a rule on an override', () => {
    const series = createEvent(scope, {
      title: '1:1',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const row = updateOccurrence(scope, { seriesId: series.id, originalStartAt: START }, 'this', {
      title: 'Moved',
    });
    expect(() => updateEvent(scope, row.id, { recurrenceRule: 'RRULE:FREQ=DAILY' })).toThrow(
      InvalidInputError,
    );
  });
});

describe('an event that loses its rule', () => {
  it('becomes a one-off named by its start, and keeps the links to its first occurrence', async () => {
    const series = createEvent(scope, {
      title: '1:1',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const note = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: START,
    });

    const event = updateEvent(scope, series.id, { recurrenceRule: null });

    expect(event.originalStartAt).toEqual(START);
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: START,
    });
  });
});

describe('deleting an event', () => {
  it('clears the links to any of its instances', async () => {
    const series = createEvent(scope, {
      title: '1:1',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const note = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: after(START, 7 * DAY),
    });
    const event = kickoff();
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });

    deleteEvent(scope, series.id);
    deleteEvent(scope, event.id);

    expect(notes.getById(note.id)).toMatchObject({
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

  // a weekly 1:1 with its second meeting moved a day and renamed, and a one-off
  function setUp() {
    const series = createEvent(scope, {
      title: '1:1',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const moved = updateOccurrence(
      scope,
      { seriesId: series.id, originalStartAt: week(1) },
      'this',
      { title: '1:1, review', startAt: after(week(1), DAY), endAt: after(week(1), DAY + HOUR) },
    );
    return { series, moved, oneOff: kickoff() };
  }
  const listed = async (exclude?: Parameters<typeof listMeetings>[2]) =>
    Object.fromEntries(
      (await listMeetings(scope, noHistory, exclude, NOW)).map(({ event, meetings }) => [
        event.id,
        meetings,
      ]),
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
    await notes.createNote(link(0));
    await notes.createNote(link(1));
    await notes.createNote({ linkedEventId: oneOff.id });
    // one in the trash leaves its meeting free
    const trashed = await notes.createNote(link(2));
    new ArchiveService(db).archiveNote(trashed.id);

    expect(await listed({ linkedFrom: ['note'] })).toEqual({
      [series.id]: [2, 3, 4].map((n) => ({ originalStart: week(n), startAt: week(n) })),
    });
    expect(Object.keys(await listed()).sort()).toEqual([series.id, moved.id, oneOff.id].sort());
  });

  it('leaves out the events of a hidden calendar', async () => {
    setUp();
    setCalendarVisible(testScope(db), listCalendars(db)[0].id, false);
    expect(await listed()).toEqual({});
  });
});
