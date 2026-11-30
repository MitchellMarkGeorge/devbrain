import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventService } from '../../events/service';
import { NoteService } from '../../notes/service';
import { TaskService } from '../../tasks/service';
import { InvalidInputError } from '../../shared/errors';
import { createDb } from '../utils';

// An event's instances and their original starts (events.originalStartAt): a one-off is named by
// the start it was made with, and keeps it when it moves; making it repeat makes that instance the
// series' first meeting, and the links follow it.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// a Tuesday, 14:00 UTC
const START = new Date('2026-06-02T14:00:00.000Z');
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);

let db: BetterSQLite3Database;
let workspacePath: string;
let events: EventService;
let notes: NoteService;
let tasks: TaskService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-instances-'));
  events = new EventService(db);
  notes = new NoteService(db, workspacePath);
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

  it("gives an all-day one-off its start's local midnight", () => {
    const event = events.createEvent({
      title: 'Offsite',
      startAt: START,
      endAt: START,
      allDay: true,
      startDate: '2026-06-02',
      endDate: '2026-06-03',
    });
    expect(event.originalStartAt).toEqual(event.startAt);
  });

  it('keeps a moved one-off and its links where they were named', async () => {
    const event = kickoff();
    const note = await notes.createNote({ linkedEventId: event.id });
    events.updateEvent(event.id, { startAt: after(START, DAY), endAt: after(START, DAY + HOUR) });

    expect(events.getById(event.id).originalStartAt).toEqual(START);
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: event.id,
      linkedEventOriginalStart: START,
    });
  });
});

describe('an event that gains a rule', () => {
  it("keeps the one-off's links: its instance is the series' first meeting", async () => {
    const event = kickoff();
    const note = await notes.createNote({ linkedEventId: event.id });
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });

    const series = events.updateEvent(event.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY' });

    expect(series.originalStartAt).toBeNull();
    for (const link of [notes.getById(note.id), tasks.getById(task.id)]) {
      expect(link).toMatchObject({ linkedEventId: event.id, linkedEventOriginalStart: START });
    }
  });

  it('moves the links to the first meeting when the one-off had moved since it was made', async () => {
    const event = kickoff();
    const note = await notes.createNote({ linkedEventId: event.id });
    const moved = after(START, DAY);

    events.updateEvent(event.id, {
      startAt: moved,
      endAt: after(moved, HOUR),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });

    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(moved);
  });

  it('moves them to the first meeting the rule makes when it skips the start', async () => {
    const event = kickoff();
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });
    // made on a Tuesday, repeating on Mondays: the first meeting is the Monday after
    events.updateEvent(event.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO' });
    expect(tasks.getById(task.id).linkedEventOriginalStart).toEqual(after(START, 6 * DAY));
  });

  it("refuses a rule on a meeting's own row", () => {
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
  it('becomes a one-off named by its start, and keeps the links to its first meeting', async () => {
    const series = events.createEvent({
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

    const event = events.updateEvent(series.id, { recurrenceRule: null });

    expect(event.originalStartAt).toEqual(START);
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: START,
    });
  });
});

describe('deleting an event', () => {
  it("clears the links to a one-off, and keeps a series' linked meetings as one-offs", async () => {
    const series = events.createEvent({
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

    events.deleteEvent(series.id);
    events.deleteEvent(event.id);

    // the meeting had no row: it gets one, named by its start
    const kept = notes.getById(note.id);
    expect(kept.linkedEventId).not.toBe(series.id);
    expect(kept.linkedEventOriginalStart).toEqual(after(START, 7 * DAY));
    expect(events.getById(kept.linkedEventId!)).toMatchObject({
      title: '1:1',
      seriesId: null,
      recurrenceRule: null,
      originalStartAt: after(START, 7 * DAY),
    });
    expect(tasks.getById(task.id)).toMatchObject({
      linkedEventId: null,
      linkedEventOriginalStart: null,
    });
  });
});
