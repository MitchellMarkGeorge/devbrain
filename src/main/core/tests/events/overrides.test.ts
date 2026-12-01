import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { EventId } from '@common/ids';
import { EventKind, EventStatus } from '@common/types';
import { EventChange, EventService } from '../../events/service';
import { NoteService } from '../../notes/service';
import { TaskService } from '../../tasks/service';
import { eventExceptions, events } from '@main/db/schema/events';
import { calendars } from '@main/db/schema/calendars';
import { fromDateString } from '../../shared/dates';
import { instanceOf, resolve } from '../../events/refs';
import { createDb } from '../utils';

// An override keeps what was changed on it and follows its series for the rest: an "All events"
// edit reaches every override that didn't change that field, and a change to the series' time
// moves its overrides, cancellations and links with its occurrences
// (docs/calendar/occurrence-links.md, "Overrides").

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
// a weekly 1:1, Tuesdays 10:30 UTC
const START = new Date('2026-06-02T10:30:00.000Z');
const week = (n: number) => new Date(START.getTime() + n * WEEK);
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);

let db: BetterSQLite3Database;
let workspacePath: string;
let service: EventService;
let notes: NoteService;
let tasks: TaskService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-overrides-'));
  service = new EventService(db);
  notes = new NoteService(db, workspacePath);
  tasks = new TaskService(db);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

function oneOnOne(options: { timeZone?: string; startAt?: Date } = {}) {
  const startAt = options.startAt ?? START;
  return service.createEvent({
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

function edit(seriesId: EventId, at: Date, updates: Parameters<EventService['updateEvent']>[1]) {
  return service.updateOccurrence({ seriesId, originalStartAt: at }, 'this', updates);
}

function row(id: EventId) {
  return db.select().from(events).where(eq(events.id, id)).get()!;
}

function record() {
  const changes: EventChange[] = [];
  service.onChange((change) => changes.push(change));
  return changes;
}

describe('"This event" records what it changed', () => {
  it("records the fields given a value other than the series', and nothing else", () => {
    const series = oneOnOne();

    const override = edit(series.id, week(1), {
      title: 'Performance review',
      // the series' own: still followed
      location: 'Room 1',
    });

    expect(override.overriddenFields).toEqual(['title']);
    expect(row(override.id).overriddenFields).toEqual(['title']);
  });

  it('records a moved occurrence as its start, a longer one as its length, and one moved back as following', () => {
    const series = oneOnOne();
    const moved = edit(series.id, week(1), {
      startAt: after(week(1), HOUR),
      endAt: after(week(1), HOUR + HOUR / 2),
    });
    expect(moved.overriddenFields).toEqual(['start']);

    const longer = edit(series.id, week(2), { endAt: after(week(2), HOUR) });
    expect(longer.overriddenFields).toEqual(['length']);

    const both = edit(series.id, week(3), {
      startAt: after(week(3), HOUR),
      endAt: after(week(3), 3 * HOUR),
    });
    expect(both.overriddenFields).toEqual(['start', 'length']);

    // all-day when the series isn't: both
    const allDay = edit(series.id, week(4), { allDay: true });
    expect(allDay.overriddenFields).toEqual(['start', 'length']);

    const back = edit(series.id, week(1), { startAt: week(1), endAt: after(week(1), HOUR / 2) });
    expect(back.overriddenFields).toEqual([]);
  });

  it("adds to what a later edit changes, and gives back a field set to the series' value", () => {
    const series = oneOnOne();
    edit(series.id, week(1), { title: 'Review' });

    const second = edit(series.id, week(1), { location: 'Room 2', color: '#ff0000' });
    expect(second.overriddenFields).toEqual(['title', 'location', 'color']);

    const third = edit(series.id, week(1), { title: 'Mitchell / Jesse 1:1' });
    expect(third.overriddenFields).toEqual(['location', 'color']);
  });

  it('counts a missing description and an empty one alike', () => {
    const series = service.createEvent({
      title: 'Standup',
      startAt: START,
      endAt: after(START, HOUR),
      recurrenceRule: 'RRULE:FREQ=DAILY',
    });
    expect(edit(series.id, after(START, DAY), { description: '' }).overriddenFields).toEqual([]);
  });

  it('records nothing on a series or a one-off', () => {
    const series = oneOnOne();
    const oneOff = service.createEvent({ title: 'Kickoff', startAt: START, endAt: START });
    expect(service.updateEvent(series.id, { title: 'Weekly' }).overriddenFields).toBeNull();
    expect(service.updateEvent(oneOff.id, { title: 'Launch' }).overriddenFields).toBeNull();
  });
});

describe('"All events" reaches the overrides that follow the series', () => {
  it('renames the overrides that kept the title, not one that changed it', () => {
    const series = oneOnOne();
    const moved = edit(series.id, week(1), {
      startAt: after(week(1), HOUR),
      endAt: after(week(1), 2 * HOUR),
    });
    const review = edit(series.id, week(2), { title: 'Performance review' });

    service.updateEvent(series.id, { title: 'Weekly 1:1' });

    expect(service.getById(moved.id).title).toBe('Weekly 1:1');
    expect(service.getById(review.id).title).toBe('Performance review');
    // the moved one keeps its own time
    expect(service.getById(moved.id).startAt).toEqual(after(week(1), HOUR));
  });

  it.each([
    ['description', 'New agenda'],
    ['location', 'Room 9'],
    ['meetingUrl', 'https://meet.example.com/other'],
    ['color', '#00ff00'],
    ['status', EventStatus.TENTATIVE],
    ['kind', EventKind.FOCUS_TIME],
    ['timeZone', 'Europe/London'],
  ] as const)(
    'writes %s through to an override that kept it, not one that changed it',
    (field, value) => {
      const series = oneOnOne();
      const following = edit(series.id, week(1), { title: 'Own title' });
      const own = {
        description: 'Own agenda',
        location: 'Room 5',
        meetingUrl: 'https://meet.example.com/own',
        color: '#123456',
        status: EventStatus.CONFIRMED,
        kind: EventKind.OUT_OF_OFFICE,
        timeZone: 'Asia/Tokyo',
      }[field];
      // status is the series' already; another value is its own
      const changed = edit(series.id, week(2), {
        [field]: field === 'status' ? EventStatus.TENTATIVE : own,
      });
      expect(changed.overriddenFields).toEqual([field]);

      service.updateEvent(series.id, { [field]: value });

      expect(service.getById(following.id)[field]).toBe(value);
      expect(service.getById(changed.id)[field]).toBe(changed[field]);
    },
  );

  it('clears a colour on the overrides that follow the series', () => {
    const series = service.updateEvent(oneOnOne().id, { color: '#00ff00' });
    const following = edit(series.id, week(1), { title: 'Own title' });
    service.updateEvent(series.id, { color: null });
    expect(service.getById(following.id).color).toBeNull();
  });

  it("keeps every override on the series' calendar", () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Performance review' });
    // a second local calendar
    const calendarId = db.insert(calendars).values({ name: 'Work' }).returning().get().id;

    service.updateEvent(series.id, { calendarId });

    expect(service.getById(review.id).calendarId).toBe(calendarId);
  });

  it("gives the overrides that follow its timing the series' new length", () => {
    const series = oneOnOne();
    const following = edit(series.id, week(1), { title: 'Review' });
    const moved = edit(series.id, week(2), {
      startAt: after(week(2), HOUR),
      endAt: after(week(2), 2 * HOUR),
    });

    service.updateEvent(series.id, { endAt: after(START, HOUR) });

    expect(service.getById(following.id)).toMatchObject({
      originalStartAt: week(1),
      startAt: week(1),
      endAt: after(week(1), HOUR),
    });
    expect(service.getById(moved.id)).toMatchObject({
      startAt: after(week(2), HOUR),
      endAt: after(week(2), 2 * HOUR),
    });
  });

  it('sends the series, then each override it wrote', () => {
    const series = oneOnOne();
    const following = edit(series.id, week(1), { location: 'Room 2' });
    edit(series.id, week(2), { title: 'Review' });
    const changes = record();

    service.updateEvent(series.id, { title: 'Weekly 1:1' });

    expect(changes.map((change) => change.type)).toEqual(['updated', 'updated']);
    expect(changes[0]).toMatchObject({ event: { id: series.id } });
    expect(changes[1]).toMatchObject({ event: { id: following.id, title: 'Weekly 1:1' } });
  });

  it('reaches the later overrides on a "This and following" edit', () => {
    const series = oneOnOne();
    const before = edit(series.id, week(1), { location: 'Room 2' });
    const later = edit(series.id, week(3), { location: 'Room 3' });
    const moved = edit(series.id, week(4), {
      startAt: after(week(4), HOUR),
      endAt: after(week(4), 2 * HOUR),
    });

    const starting = service.updateOccurrence(
      { seriesId: series.id, originalStartAt: week(2) },
      'following',
      { title: 'Weekly 1:1', startAt: after(week(2), HOUR / 2), endAt: after(week(2), HOUR) },
    );

    expect(service.getById(before.id)).toMatchObject({ seriesId: series.id, title: series.title });
    expect(service.getById(later.id)).toMatchObject({
      seriesId: starting.id,
      title: 'Weekly 1:1',
      location: 'Room 3',
      originalStartAt: after(week(3), HOUR / 2),
      startAt: after(week(3), HOUR / 2),
      endAt: after(week(3), HOUR),
    });
    expect(service.getById(moved.id)).toMatchObject({
      title: 'Weekly 1:1',
      originalStartAt: after(week(4), HOUR / 2),
      startAt: after(week(4), HOUR),
    });
  });
});

describe("the series' time changing", () => {
  // 10:30 to 11:00
  const LATER = HOUR / 2;

  function moveSeries(seriesId: EventId) {
    return service.updateEvent(seriesId, {
      startAt: after(START, LATER),
      endAt: after(START, LATER + HOUR / 2),
    });
  }

  it("moves its overrides' original starts, and their times unless they were moved", () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Performance review' });
    const moved = edit(series.id, week(2), {
      startAt: after(week(2), DAY),
      endAt: after(week(2), DAY + HOUR),
    });

    moveSeries(series.id);

    expect(service.getById(review.id)).toMatchObject({
      originalStartAt: after(week(1), LATER),
      startAt: after(week(1), LATER),
      endAt: after(week(1), LATER + HOUR / 2),
      title: 'Performance review',
    });
    expect(service.getById(moved.id)).toMatchObject({
      originalStartAt: after(week(2), LATER),
      startAt: after(week(2), DAY),
      endAt: after(week(2), DAY + HOUR),
    });
    // drawn from their rows, not twice
    expect(service.getById(series.id)).toMatchObject({
      exdates: [after(week(1), LATER), after(week(2), LATER)],
      overrideStarts: [after(week(1), LATER), after(week(2), LATER)],
    });
  });

  it('moves its cancellations, so a cancelled occurrence stays cancelled', () => {
    const series = oneOnOne();
    service.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');

    moveSeries(series.id);

    expect(service.getById(series.id).exdates).toEqual([after(week(3), LATER)]);
    expect(
      instanceOf(db, { eventId: series.id, originalStart: after(week(3), LATER) }).cancelled,
    ).toBe(true);
  });

  it('moves the note and task links with their occurrences, and reports them', async () => {
    const series = oneOnOne();
    const review = edit(series.id, week(1), { title: 'Performance review' });
    const note = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    const task = tasks.createTask({
      title: 'Follow up',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    const changes = record();

    moveSeries(series.id);

    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(after(week(1), LATER));
    expect(tasks.getById(task.id).linkedEventOriginalStart).toEqual(after(week(2), LATER));
    // the 11:00 occurrence shows them: the note's is the override, the task's the series there
    expect(resolve(db, { eventId: series.id, originalStart: after(week(1), LATER) })).toMatchObject(
      { event: { id: review.id }, start: after(week(1), LATER) },
    );
    expect(
      instanceOf(db, { eventId: series.id, originalStart: after(week(2), LATER) }),
    ).toMatchObject({ event: { id: series.id }, start: after(week(2), LATER), cancelled: false });
    expect(changes.at(-1)).toEqual({
      type: 'links_changed',
      noteIds: [note.id],
      taskIds: [task.id],
    });
  });

  it('moves links onto starts other links still hold, in the order that frees each first', async () => {
    const series = service.createEvent({
      title: 'Standup',
      startAt: START,
      endAt: after(START, HOUR / 4),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=DAILY',
    });
    const day = (n: number) => after(START, n * DAY);
    const first = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: day(1),
    });
    const second = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: day(2),
    });

    // a day later: each note's start is the next one's before it moves
    service.updateEvent(series.id, { startAt: day(1), endAt: after(day(1), HOUR / 4) });

    expect(notes.getById(first.id).linkedEventOriginalStart).toEqual(day(2));
    expect(notes.getById(second.id).linkedEventOriginalStart).toEqual(day(3));

    // and back, earliest first
    service.updateEvent(series.id, { startAt: START, endAt: after(START, HOUR / 4) });
    expect(notes.getById(first.id).linkedEventOriginalStart).toEqual(day(1));
    expect(notes.getById(second.id).linkedEventOriginalStart).toEqual(day(2));
  });

  it('shows a mention of the old start as no longer in the series, not as cancelled', () => {
    const series = oneOnOne();
    service.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');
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
    // one that was cancelled stays cancelled, at its new start
    expect(
      instanceOf(db, { eventId: series.id, originalStart: after(week(3), LATER) }).notInSeries,
    ).toBeUndefined();
  });

  it('moves a longer meeting with the series, keeping its length', () => {
    const series = oneOnOne();
    const longer = edit(series.id, week(1), { endAt: after(week(1), 2 * HOUR) });

    moveSeries(series.id);

    expect(service.getById(longer.id)).toMatchObject({
      originalStartAt: after(week(1), LATER),
      startAt: after(week(1), LATER),
      endAt: after(week(1), LATER + 2 * HOUR),
    });
  });

  it("keeps a moved meeting's start, and gives it the series' new length", () => {
    const series = oneOnOne();
    const moved = edit(series.id, week(1), {
      startAt: after(week(1), DAY),
      endAt: after(week(1), DAY + HOUR / 2),
    });

    service.updateEvent(series.id, {
      startAt: after(START, LATER),
      endAt: after(START, LATER + HOUR),
    });

    expect(service.getById(moved.id)).toMatchObject({
      originalStartAt: after(week(1), LATER),
      startAt: after(week(1), DAY),
      endAt: after(week(1), DAY + HOUR),
    });
  });

  it('moves a longer all-day meeting by whole days, keeping its days', () => {
    const series = service.createEvent({
      title: 'Offsite',
      startAt: fromDateString('2026-06-01'),
      endAt: fromDateString('2026-06-02'),
      allDay: true,
      startDate: '2026-06-01',
      endDate: '2026-06-02',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const longer = service.updateOccurrence(
      { seriesId: series.id, originalStartAt: fromDateString('2026-06-08') },
      'this',
      { allDay: true, startDate: '2026-06-08', endDate: '2026-06-11' },
    );
    expect(longer.overriddenFields).toEqual(['length']);

    service.updateEvent(series.id, {
      allDay: true,
      startDate: '2026-06-02',
      endDate: '2026-06-03',
      startAt: fromDateString('2026-06-02'),
      endAt: fromDateString('2026-06-03'),
    });

    expect(service.getById(longer.id)).toMatchObject({
      startDate: '2026-06-09',
      endDate: '2026-06-12',
    });
  });

  it('moves nothing when only its length or its text changes', async () => {
    const series = oneOnOne();
    const note = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    service.deleteOccurrence({ seriesId: series.id, originalStartAt: week(2) }, 'this');
    const changes = record();

    service.updateEvent(series.id, { title: 'Weekly', endAt: after(START, HOUR) });

    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(week(1));
    expect(service.getById(series.id).exdates).toEqual([week(2)]);
    expect(changes.map((change) => change.type)).toEqual(['updated']);
  });

  it('moves an all-day series by whole days', async () => {
    const series = service.createEvent({
      title: 'Offsite',
      startAt: fromDateString('2026-06-01'),
      endAt: fromDateString('2026-06-02'),
      allDay: true,
      startDate: '2026-06-01',
      endDate: '2026-06-02',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const at = fromDateString('2026-06-08');
    const renamed = service.updateOccurrence({ seriesId: series.id, originalStartAt: at }, 'this', {
      title: 'Offsite, planning',
    });
    service.deleteOccurrence(
      { seriesId: series.id, originalStartAt: fromDateString('2026-06-15') },
      'this',
    );
    const task = tasks.createTask({
      title: 'Book a room',
      linkedEventId: series.id,
      linkedEventOriginalStart: fromDateString('2026-06-22'),
    });

    service.updateEvent(series.id, {
      allDay: true,
      startDate: '2026-06-02',
      endDate: '2026-06-03',
      startAt: fromDateString('2026-06-02'),
      endAt: fromDateString('2026-06-03'),
    });

    expect(service.getById(renamed.id)).toMatchObject({
      originalStartAt: fromDateString('2026-06-09'),
      startDate: '2026-06-09',
      endDate: '2026-06-10',
      title: 'Offsite, planning',
    });
    expect(service.getById(series.id).exdates).toEqual([
      fromDateString('2026-06-09'),
      fromDateString('2026-06-16'),
    ]);
    expect(tasks.getById(task.id).linkedEventOriginalStart).toEqual(fromDateString('2026-06-23'));
  });

  it('keeps each occurrence on its instant when only the zone changes, across DST', async () => {
    // Mondays 10:30 in New York, from before the US clocks change (Mar 8) to after
    const first = new Date('2026-03-02T15:30:00.000Z');
    const series = oneOnOne({ timeZone: 'America/New_York', startAt: first });
    // 10:30 EDT
    const march9 = new Date('2026-03-09T14:30:00.000Z');
    const note = await notes.createNote({
      linkedEventId: series.id,
      linkedEventOriginalStart: march9,
    });
    const review = edit(series.id, march9, { title: 'Review' });

    // the same first instant, 15:30 in London, where the clocks haven't changed yet on Mar 9
    service.updateEvent(series.id, { timeZone: 'Europe/London' });

    const london = new Date('2026-03-09T15:30:00.000Z');
    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(london);
    expect(service.getById(review.id)).toMatchObject({
      originalStartAt: london,
      startAt: london,
      timeZone: 'Europe/London',
    });
    expect(instanceOf(db, { eventId: series.id, originalStart: london }).cancelled).toBe(false);
  });

  it('leaves the cancellations table keyed by the new starts only', () => {
    const series = oneOnOne();
    service.deleteOccurrence({ seriesId: series.id, originalStartAt: week(1) }, 'this');
    service.deleteOccurrence({ seriesId: series.id, originalStartAt: week(2) }, 'this');

    // a week later: week 1's cancellation lands where week 2's was
    service.updateEvent(series.id, { startAt: week(1), endAt: after(week(1), HOUR / 2) });

    expect(
      db
        .select({ at: eventExceptions.originalStartAt })
        .from(eventExceptions)
        .all()
        .map(({ at }) => at)
        .sort((a, b) => a.getTime() - b.getTime()),
    ).toEqual([week(2), week(3)]);
  });
});
