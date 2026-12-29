import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { EventId } from '@common/ids';
import {
  createEvent,
  deleteOccurrence,
  getEvent,
  updateEvent,
  updateOccurrence,
  type UpdateEventOptions,
} from '../../events';
import { NoteService } from '../../notes/service';
import { TaskService } from '../../tasks/service';
import { eventExceptions } from '@main/db/schema/events';
import { calendars } from '@main/db/schema/calendars';
import { fromDateString } from '../../shared/dates';
import { instanceOf } from '../../events/refs';
import type { Change } from '../../scope';
import { createDb, testScope } from '../utils';
import { parseDateString as day } from '@common/dates';

// A series keeps its overrides and cancellations as Google Calendar does: each whose original start
// it still has after an edit stays, the overrides taking the edit's fields over their own, and the
// others go. Its note and task links stay on their occurrences, or move with the series' start
// when theirs is gone (docs/calendar/occurrence-links.md, "Overrides follow their series").

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
// a weekly 1:1, Tuesdays 10:30 UTC
const START = new Date('2026-06-02T10:30:00.000Z');
const week = (n: number) => new Date(START.getTime() + n * WEEK);
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);

let db: BetterSQLite3Database;
let workspacePath: string;
let scope: ReturnType<typeof testScope>;
let notes: NoteService;
let tasks: TaskService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-overrides-'));
  scope = testScope(db);
  notes = new NoteService(db, workspacePath);
  tasks = new TaskService(db);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

function oneOnOne(options: { timeZone?: string; startAt?: Date } = {}) {
  const startAt = options.startAt ?? START;
  return createEvent(scope, {
    title: 'Mitchell / Jesse 1:1',
    description: 'Agenda',
    location: 'Room 1',
    startAt,
    endAt: after(startAt, HOUR / 2),
    timeZone: options.timeZone ?? 'UTC',
    recurrenceRule: 'RRULE:FREQ=WEEKLY',
    meetingUrl: 'https://meet.example.com/1on1',
  });
}

function edit(seriesId: EventId, at: Date, updates: UpdateEventOptions) {
  return updateOccurrence(scope, { seriesId, originalStartAt: at }, 'this', updates);
}

function record() {
  const changes: Change[] = [];
  scope.changes.add((change) => changes.push(change));
  return changes;
}

const exdates = (id: EventId) => getEvent(db, id).exdates;

describe('"All events" writes its fields to every override', () => {
  it('renames every override, over its own title, and leaves its other fields', () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Performance review', location: 'Room 9' });
    const plain = edit(series.id, week(2), { description: 'Its own agenda' });

    updateEvent(scope, series.id, { title: 'Weekly 1:1' });

    expect(getEvent(db, review.id)).toMatchObject({ title: 'Weekly 1:1', location: 'Room 9' });
    expect(getEvent(db, plain.id)).toMatchObject({
      title: 'Weekly 1:1',
      description: 'Its own agenda',
    });
  });

  it('clears a colour, and moves the overrides to its calendar', () => {
    const series = updateEvent(scope, oneOnOne().id, { color: '#ff0000' });
    const review = edit(series.id, week(1), { title: 'Review' });
    db.insert(calendars)
      .values({ id: 'cal_other' as never, name: 'Other' })
      .run();

    updateEvent(scope, series.id, { color: null, calendarId: 'cal_other' as never });

    expect(getEvent(db, review.id)).toMatchObject({ color: null, calendarId: 'cal_other' });
  });

  it("gives every override the series' new length from its own start", () => {
    const series = oneOnOne();
    const moved = edit(series.id, week(1), {
      startAt: after(week(1), 2 * HOUR),
      endAt: after(week(1), 2 * HOUR + HOUR / 2),
    });
    const longer = edit(series.id, week(2), { endAt: after(week(2), 2 * HOUR) });

    // half an hour to an hour
    updateEvent(scope, series.id, { endAt: after(START, HOUR) });

    expect(getEvent(db, moved.id)).toMatchObject({
      startAt: after(week(1), 2 * HOUR),
      endAt: after(week(1), 3 * HOUR),
    });
    expect(getEvent(db, longer.id)).toMatchObject({
      startAt: week(2),
      endAt: after(week(2), HOUR),
    });
  });

  it('gives an all-day override its days', () => {
    const series = createEvent(scope, {
      title: 'Offsite',
      startAt: fromDateString(day('2026-06-01')),
      endAt: fromDateString(day('2026-06-02')),
      allDay: true,
      startDate: day('2026-06-01'),
      endDate: day('2026-06-02'),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const renamed = updateOccurrence(
      scope,
      { seriesId: series.id, originalStartAt: day('2026-06-08') },
      'this',
      { title: 'Offsite, planning' },
    );

    updateEvent(scope, series.id, {
      allDay: true,
      startDate: day('2026-06-01'),
      endDate: day('2026-06-03'),
      startAt: fromDateString(day('2026-06-01')),
      endAt: fromDateString(day('2026-06-03')),
    });

    expect(getEvent(db, renamed.id)).toMatchObject({
      startDate: '2026-06-08',
      endDate: '2026-06-10',
      title: 'Offsite, planning',
    });
  });

  it('sends the series, then each override it wrote', () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Review' });
    const changes = record();

    updateEvent(scope, series.id, { location: 'Room 2' });

    expect(changes.map((change) => change.type)).toEqual(['updated', 'updated']);
    expect(changes[1]).toMatchObject({ event: { id: review.id, location: 'Room 2' } });
  });
});

describe('"All events" changing the repeat', () => {
  it('keeps the changes on the dates the new repeat still has, and drops the others', async () => {
    const series = oneOnOne();
    // weeks 1 and 3 are off weeks once it is every other week
    const off = edit(series.id, week(1), { title: 'Off-week review' });
    const on = edit(series.id, week(2), { title: 'On-week review' });
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(3) }, 'this');
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(4) }, 'this');
    const note = await notes.createNote({ linkedEventId: off.id });
    const changes = record();

    updateEvent(scope, series.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY;INTERVAL=2' });

    expect(getEvent(db, on.id).title).toBe('On-week review');
    expect(() => getEvent(db, off.id)).toThrow();
    expect(exdates(series.id)).toEqual([week(2), week(4)]);
    // the note stays on its meeting, which the series no longer has
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    expect(instanceOf(db, { eventId: series.id, originalStart: week(1) })).toMatchObject({
      cancelled: true,
      notInSeries: true,
    });
    expect(changes.map((change) => change.type)).toEqual(['deleted', 'updated', 'updated']);
    expect(changes[0]).toEqual({ area: 'event', type: 'deleted', eventIds: [off.id] });
  });

  it('keeps every change when the new repeat has all the old dates', () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Review' });
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(2) }, 'this');

    // Tuesdays and Thursdays
    updateEvent(scope, series.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH' });

    expect(getEvent(db, review.id).title).toBe('Review');
    expect(exdates(series.id)).toEqual([week(1), week(2)]);
  });

  it('drops the changes past a new end', () => {
    const series = oneOnOne();
    const early = edit(series.id, week(1), { title: 'Early' });
    const late = edit(series.id, week(5), { title: 'Late' });

    updateEvent(scope, series.id, { recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=3' });

    expect(getEvent(db, early.id).title).toBe('Early');
    expect(() => getEvent(db, late.id)).toThrow();
  });
});

describe("the series' time changing", () => {
  // 10:30 to 11:00
  const LATER = HOUR / 2;

  function moveSeries(seriesId: EventId) {
    return updateEvent(scope, seriesId, {
      startAt: after(START, LATER),
      endAt: after(START, LATER + HOUR / 2),
    });
  }

  it('drops every override and cancellation, as no old start is left', () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Performance review' });
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(2) }, 'this');
    const changes = record();

    moveSeries(series.id);

    expect(() => getEvent(db, review.id)).toThrow();
    expect(exdates(series.id)).toEqual([]);
    expect(db.select().from(eventExceptions).all()).toEqual([]);
    expect(changes[0]).toEqual({ area: 'event', type: 'deleted', eventIds: [review.id] });
    // the deleted meeting is back, at 11:00
    expect(
      instanceOf(db, { eventId: series.id, originalStart: after(week(2), LATER) }).cancelled,
    ).toBe(false);
  });

  it('moves the note and task links with their occurrences, and reports them', async () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Performance review' });
    const note = await notes.createNote({ linkedEventId: review.id });
    const task = tasks.createTask({
      title: 'Follow up',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    const changes = record();

    moveSeries(series.id);

    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(after(week(1), LATER));
    expect(tasks.getById(task.id).linkedEventOriginalStart).toEqual(after(week(2), LATER));
    expect(
      instanceOf(db, { eventId: series.id, originalStart: after(week(1), LATER) }),
    ).toMatchObject({ event: { id: series.id }, start: after(week(1), LATER), cancelled: false });
    expect(changes.at(-1)).toEqual({
      area: 'event',
      type: 'links_changed',
      noteIds: [note.id],
      taskIds: [task.id],
    });
  });

  it('shows a mention of the old start as no longer in the series, not as cancelled', () => {
    const series = oneOnOne();
    moveSeries(series.id);
    // a mention is never rewritten: it still names 10:30
    expect(instanceOf(db, { eventId: series.id, originalStart: week(2) })).toMatchObject({
      event: { id: series.id },
      cancelled: true,
      notInSeries: true,
    });
    const now = instanceOf(db, { eventId: series.id, originalStart: after(week(2), LATER) });
    expect(now.cancelled).toBe(false);
    expect(now.notInSeries).toBeUndefined();
  });

  it('keeps the meetings it still has when its start moves a week on, along the same days', async () => {
    const series = oneOnOne();
    const later = edit(series.id, week(2), { title: 'Later review' });
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(3) }, 'this');
    const onFirst = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: START,
    });
    const onLater = await notes.createNote({ linkedEventId: later.id });

    updateEvent(scope, series.id, { startAt: week(1), endAt: after(week(1), HOUR / 2) });

    expect(getEvent(db, later.id).title).toBe('Later review');
    expect(exdates(series.id)).toEqual([week(2), week(3)]);
    expect(notes.getById(onLater.id).linkedEventOriginalStart).toEqual(week(2));
    // the first meeting isn't moved onto week 1's, which was a meeting of its own
    expect(notes.getById(onFirst.id).linkedEventOriginalStart).toEqual(START);
    expect(instanceOf(db, { eventId: series.id, originalStart: START })).toMatchObject({
      cancelled: true,
      notInSeries: true,
    });
  });

  it('moves nothing when only its length or its text changes', async () => {
    const series = oneOnOne();
    const note = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(2) }, 'this');
    const changes = record();

    updateEvent(scope, series.id, { title: 'Weekly', endAt: after(START, HOUR) });

    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(week(1));
    expect(exdates(series.id)).toEqual([week(2)]);
    expect(changes.map((change) => change.type)).toEqual(['updated']);
  });

  it('keeps everything when only the zone changes and the times stay the same', () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Review' });

    updateEvent(scope, series.id, { timeZone: 'Etc/UTC' });

    expect(getEvent(db, review.id)).toMatchObject({ title: 'Review', timeZone: 'Etc/UTC' });
    expect(exdates(series.id)).toEqual([week(1)]);
  });

  it('drops the overrides whose instant the new zone moves, and moves their links, across DST', async () => {
    // Mondays 10:30 in New York, from before the US clocks change (Mar 8) to after
    const first = new Date('2026-03-02T15:30:00.000Z');
    const series = oneOnOne({ timeZone: 'America/New_York', startAt: first });
    // 10:30 EDT
    const march9 = new Date('2026-03-09T14:30:00.000Z');
    const review = edit(series.id, march9, { title: 'Review' });
    const note = await notes.createNote({ linkedEventId: review.id });

    // the same first instant, 15:30 in London, where the clocks haven't changed yet on Mar 9
    updateEvent(scope, series.id, { timeZone: 'Europe/London' });

    const london = new Date('2026-03-09T15:30:00.000Z');
    expect(() => getEvent(db, review.id)).toThrow();
    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(london);
    expect(instanceOf(db, { eventId: series.id, originalStart: london }).cancelled).toBe(false);
  });

  it('moves an all-day series by whole days', () => {
    const series = createEvent(scope, {
      title: 'Offsite',
      startAt: fromDateString(day('2026-06-01')),
      endAt: fromDateString(day('2026-06-02')),
      allDay: true,
      startDate: day('2026-06-01'),
      endDate: day('2026-06-02'),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const renamed = updateOccurrence(
      scope,
      { seriesId: series.id, originalStartAt: day('2026-06-08') },
      'this',
      { title: 'Offsite, planning' },
    );
    const task = tasks.createTask({
      title: 'Book a room',
      linkedEventId: series.id,
      linkedEventOriginalStart: day('2026-06-22'),
    });

    updateEvent(scope, series.id, {
      allDay: true,
      startDate: day('2026-06-02'),
      endDate: day('2026-06-03'),
      startAt: fromDateString(day('2026-06-02')),
      endAt: fromDateString(day('2026-06-03')),
    });

    expect(() => getEvent(db, renamed.id)).toThrow();
    expect(exdates(series.id)).toEqual([]);
    expect(tasks.getById(task.id).linkedEventOriginalStart).toBe('2026-06-23');
  });
});

describe('"This and following"', () => {
  it('takes the later changes to the new series when it keeps their times, with its fields', async () => {
    const series = oneOnOne();
    const before = edit(series.id, week(1), { title: 'Before' });
    const later = edit(series.id, week(4), { title: 'Later', location: 'Room 9' });
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(5) }, 'this');
    const note = await notes.createNote({ linkedEventId: later.id });

    const starting = updateOccurrence(
      scope,
      { seriesId: series.id, originalStartAt: week(3) },
      'following',
      { title: '1:1 (new)' },
    );

    expect(getEvent(db, before.id)).toMatchObject({ seriesId: series.id, title: 'Before' });
    expect(getEvent(db, later.id)).toMatchObject({
      seriesId: starting.id,
      originalStartAt: week(4),
      title: '1:1 (new)',
      location: 'Room 9',
    });
    expect(exdates(starting.id)).toEqual([week(4), week(5)]);
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: starting.id,
      linkedEventOriginalStart: week(4),
    });
  });

  it('drops the later changes when it moves their times, and moves the links with it', async () => {
    const series = oneOnOne();
    const before = edit(series.id, week(1), { title: 'Before' });
    const later = edit(series.id, week(4), { title: 'Later' });
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(5) }, 'this');
    const note = await notes.createNote({ linkedEventId: later.id });

    // from week 3, at 11:00
    const starting = updateOccurrence(
      scope,
      { seriesId: series.id, originalStartAt: week(3) },
      'following',
      { startAt: after(week(3), HOUR / 2), endAt: after(week(3), HOUR) },
    );

    expect(getEvent(db, before.id).seriesId).toBe(series.id);
    expect(() => getEvent(db, later.id)).toThrow();
    expect(exdates(starting.id)).toEqual([]);
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: starting.id,
      linkedEventOriginalStart: after(week(4), HOUR / 2),
    });
  });

  // every old start is still a start of the series, but of the meeting before: a change kept there
  // would sit on the wrong meeting, and the notes, which move with theirs, on another
  it('drops the later changes when it moves the meetings by a whole repeat, a week later', async () => {
    const series = oneOnOne();
    const later = edit(series.id, week(5), { title: 'With a demo' });
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(6) }, 'this');
    const onChanged = await notes.createNote({ title: 'Demo notes', linkedEventId: later.id });
    const onPlain = await notes.createNote({
      title: 'Plain notes',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(4),
    });

    // from week 3, each a week later
    const starting = updateOccurrence(
      scope,
      { seriesId: series.id, originalStartAt: week(3) },
      'following',
      { startAt: week(4), endAt: after(week(4), HOUR / 2) },
    );

    expect(() => getEvent(db, later.id)).toThrow();
    expect(exdates(starting.id)).toEqual([]);
    // each note is on the meeting it was written for, a week later, and none on a cancelled one
    for (const [note, at] of [
      [onChanged, week(6)],
      [onPlain, week(5)],
    ] as const) {
      const link = notes.getById(note.id);
      expect(link).toMatchObject({ linkedEventId: starting.id, linkedEventOriginalStart: at });
      expect(
        instanceOf(db, {
          eventId: link.linkedEventId!,
          originalStart: link.linkedEventOriginalStart!,
        }),
      ).toMatchObject({ cancelled: false, event: { id: starting.id } });
    }
  });

  it('at the first meeting, edits the series as "All events" does', async () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Review' });
    const note = await notes.createNote({ linkedEventId: review.id });

    updateOccurrence(scope, { seriesId: series.id, originalStartAt: START }, 'following', {
      startAt: after(START, HOUR / 2),
      endAt: after(START, HOUR),
    });

    expect(() => getEvent(db, review.id)).toThrow();
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: after(week(1), HOUR / 2),
    });
  });
});
