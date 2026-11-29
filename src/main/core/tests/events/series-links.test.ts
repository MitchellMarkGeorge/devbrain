import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { EventId, NoteId, TaskId } from '@common/ids';
import { EventService } from '../../events/service';
import { NoteService } from '../../notes/service';
import { TaskService } from '../../tasks/service';
import { assignSeriesLinks } from '../../events/series-links';
import { notes as notesTable } from '@main/db/schema/notes';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { createDb } from '../utils';

// assignSeriesLinks: when an event gains a rule, a note or task linked to it as a whole is given
// the meeting nearest when the link was made.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// a Tuesday, 14:00 UTC
const START = new Date('2026-06-02T14:00:00.000Z');
const week = (n: number) => new Date(START.getTime() + n * 7 * DAY);
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);

let db: BetterSQLite3Database;
let workspacePath: string;
let events: EventService;
let notes: NoteService;
let tasks: TaskService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-series-links-'));
  events = new EventService(db);
  notes = new NoteService(db, workspacePath);
  tasks = new TaskService(db);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

function weekly(rule = 'RRULE:FREQ=WEEKLY') {
  return events.createEvent({
    title: '1:1',
    startAt: START,
    endAt: after(START, HOUR / 2),
    timeZone: 'UTC',
    recurrenceRule: rule,
  });
}

// a note linked to the whole series, as a one-off's is when it gains a rule, made at `createdAt`
async function noteOnSeries(seriesId: EventId, createdAt: Date): Promise<NoteId> {
  const note = await notes.createNote({ title: 'Old note' });
  db.update(notesTable)
    .set({ linkedEventId: seriesId, createdAt, updatedAt: createdAt })
    .where(eq(notesTable.id, note.id))
    .run();
  return note.id;
}

function taskOnSeries(seriesId: EventId, createdAt: Date): TaskId {
  const task = tasks.createTask({ title: 'Old task' });
  db.update(tasksTable)
    .set({ linkedEventId: seriesId, createdAt, updatedAt: createdAt })
    .where(eq(tasksTable.id, task.id))
    .run();
  return task.id;
}

const noteRow = (id: NoteId) => db.select().from(notesTable).where(eq(notesTable.id, id)).get()!;
const taskRow = (id: TaskId) => db.select().from(tasksTable).where(eq(tasksTable.id, id)).get()!;

describe('assignSeriesLinks', () => {
  it('gives each link the meeting nearest when it was made, keeping its updatedAt', async () => {
    const series = weekly();
    // two days after the second meeting: nearer it than the third
    const noteId = await noteOnSeries(series.id, after(week(1), 2 * DAY));
    // an hour before the fourth
    const taskId = taskOnSeries(series.id, after(week(3), -HOUR));

    expect(assignSeriesLinks(db, [series.id])).toEqual({ noteIds: [noteId], taskIds: [taskId] });

    expect(noteRow(noteId)).toMatchObject({
      linkedEventId: series.id,
      linkedEventStart: week(1),
      updatedAt: after(week(1), 2 * DAY),
    });
    expect(taskRow(taskId)).toMatchObject({
      linkedEventId: series.id,
      linkedEventStart: week(3),
      updatedAt: after(week(3), -HOUR),
    });
  });

  it('is idempotent: a second run changes nothing', async () => {
    const series = weekly();
    const noteId = await noteOnSeries(series.id, week(2));
    taskOnSeries(series.id, week(2));
    assignSeriesLinks(db, [series.id]);
    const before = { note: noteRow(noteId), tasks: db.select().from(tasksTable).all() };

    expect(assignSeriesLinks(db, [series.id])).toEqual({ noteIds: [], taskIds: [] });
    expect({ note: noteRow(noteId), tasks: db.select().from(tasksTable).all() }).toEqual(before);
  });

  it('names a meeting that has a row by the row, and skips a cancelled one', async () => {
    const series = weekly();
    const row = events.updateOccurrence({ seriesId: series.id, originalStartAt: week(1) }, 'this', {
      title: 'Moved',
    });
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: week(4) }, 'this');
    const onRow = taskOnSeries(series.id, after(week(1), HOUR));
    // nearest the cancelled fifth meeting, a little after it: the sixth is nearer than the fourth
    const nearCancelled = taskOnSeries(series.id, after(week(4), DAY));

    assignSeriesLinks(db, [series.id]);

    expect(taskRow(onRow)).toMatchObject({ linkedEventId: row.id, linkedEventStart: null });
    expect(taskRow(nearCancelled)).toMatchObject({
      linkedEventId: series.id,
      linkedEventStart: week(5),
    });
  });

  it('gives a note the nearest meeting that has no note yet', async () => {
    const series = weekly();
    await notes.createNote({ linkedEventId: series.id, linkedEventStart: week(2) });
    const noteId = await noteOnSeries(series.id, after(week(2), DAY));

    assignSeriesLinks(db, [series.id]);

    // the third meeting, six days off, rather than the second, eight days off
    expect(noteRow(noteId).linkedEventStart).toEqual(week(3));
  });

  it('takes the earlier of two meetings equally near', () => {
    const series = weekly();
    const taskId = taskOnSeries(series.id, after(week(1), 3.5 * DAY));
    assignSeriesLinks(db, [series.id]);
    expect(taskRow(taskId).linkedEventStart).toEqual(week(1));
  });

  it('finds a meeting far from when the link was made', () => {
    const series = weekly('RRULE:FREQ=YEARLY');
    const before = taskOnSeries(series.id, new Date('2020-01-01T00:00:00Z'));
    const later = taskOnSeries(series.id, new Date('2031-07-01T00:00:00Z'));
    assignSeriesLinks(db, [series.id]);
    expect(taskRow(before).linkedEventStart).toEqual(START);
    expect(taskRow(later).linkedEventStart).toEqual(new Date('2031-06-02T14:00:00Z'));
  });

  it('leaves a link to a series with no meeting left as it is', () => {
    const series = weekly('RRULE:FREQ=WEEKLY;COUNT=1');
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: START }, 'this');
    const taskId = taskOnSeries(series.id, START);
    expect(assignSeriesLinks(db, [series.id]).taskIds).toEqual([]);
    expect(taskRow(taskId)).toMatchObject({ linkedEventId: series.id, linkedEventStart: null });
  });

  it('touches only links to a series, and only the series asked for', async () => {
    const one = weekly();
    const other = weekly();
    const oneOff = events.createEvent({ title: 'Demo', startAt: START, endAt: START });
    const onOneOff = tasks.createTask({ title: 'T', linkedEventId: oneOff.id });
    const onOther = taskOnSeries(other.id, week(1));
    const onOne = taskOnSeries(one.id, week(1));

    expect(assignSeriesLinks(db, [one.id])).toEqual({ noteIds: [], taskIds: [onOne] });
    expect(taskRow(onOther).linkedEventStart).toBeNull();
    expect(taskRow(onOneOff.id)).toMatchObject({
      linkedEventId: oneOff.id,
      linkedEventStart: null,
    });
  });

  it('includes links of notes and tasks in the trash', () => {
    const series = weekly();
    const taskId = taskOnSeries(series.id, week(1));
    db.update(tasksTable)
      .set({ archivedAt: week(2) })
      .where(eq(tasksTable.id, taskId))
      .run();
    assignSeriesLinks(db, [series.id]);
    expect(taskRow(taskId).linkedEventStart).toEqual(week(1));
  });
});

describe('an event that gains a rule', () => {
  it("moves the one-off's note and tasks onto its nearest meeting, with the update", async () => {
    const event = events.createEvent({
      title: 'Kickoff',
      startAt: START,
      endAt: after(START, HOUR),
      timeZone: 'UTC',
    });
    const note = await notes.createNote({ linkedEventId: event.id });
    const task = tasks.createTask({ title: 'Prep', linkedEventId: event.id });
    db.update(notesTable)
      .set({ createdAt: after(START, -DAY) })
      .run();
    db.update(tasksTable)
      .set({ createdAt: after(week(2), HOUR) })
      .run();

    events.updateEvent(event.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY' });

    // the note, made the day before, goes to the first meeting
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: event.id,
      linkedEventStart: START,
    });
    expect(tasks.getById(task.id)).toMatchObject({ linkedEventStart: week(2) });
  });

  it('leaves the links of an update without a rule alone', async () => {
    const event = events.createEvent({ title: 'Kickoff', startAt: START, endAt: START });
    const note = await notes.createNote({ linkedEventId: event.id });
    events.updateEvent(event.id, { title: 'Renamed' });
    expect(notes.getById(note.id).linkedEventStart).toBeNull();
  });
});
