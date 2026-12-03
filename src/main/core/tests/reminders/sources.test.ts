import { beforeEach, describe, expect, it } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { EventKind, TaskStatus } from '@common/types';
import { ArchiveService } from '../../archive/service';
import { CalendarService } from '../../calendars/service';
import { EventService } from '../../events/service';
import { meetingReminderSource, scheduledTimeReminderSource } from '../../reminders/sources';
import { TaskService } from '../../tasks/service';
import { TimeBlockService } from '../../time-blocks/service';
import { createDb } from '../utils';

const at = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 11, day, hour, minute));

let db: BetterSQLite3Database;
let events: EventService;

beforeEach(() => {
  db = createDb();
  events = new EventService(db);
});

describe('meetingReminderSource', () => {
  const titlesBetween = async (from: Date, to: Date) =>
    (await meetingReminderSource(events).startingBetween(from, to)).map((item) => item.title);

  it('gives each meeting starting in the range, as an item of its event', async () => {
    const standup = events.createEvent({ title: 'Standup', startAt: at(2, 9), endAt: at(2, 10) });
    events.createEvent({ title: 'Earlier', startAt: at(2, 8), endAt: at(2, 9, 30) });
    events.createEvent({ title: 'Later', startAt: at(2, 11), endAt: at(2, 12) });

    const items = await meetingReminderSource(events).startingBetween(at(2, 9), at(2, 11));

    expect(items).toEqual([
      {
        instanceKey: `${standup.id}:${at(2, 9).getTime()}`,
        kind: 'event',
        id: standup.id,
        title: 'Standup',
        startAt: at(2, 9),
        endAt: at(2, 10),
        originalStart: null,
      },
    ]);
  });

  it("gives a series' meetings, each with its start in the series", async () => {
    const series = events.createEvent({
      title: 'Daily',
      startAt: at(1, 9),
      endAt: at(1, 9, 15),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=DAILY',
    });

    const items = await meetingReminderSource(events).startingBetween(at(3, 0), at(4, 12));

    expect(items.map((item) => [item.id, item.startAt, item.endAt, item.originalStart])).toEqual([
      [series.id, at(3, 9), at(3, 9, 15), at(3, 9)],
      [series.id, at(4, 9), at(4, 9, 15), at(4, 9)],
    ]);
  });

  it('leaves out all-day events, focus time and out-of-office', async () => {
    events.createEvent({ title: 'Meeting', startAt: at(2, 9), endAt: at(2, 10) });
    events.createEvent({ title: 'Holiday', startAt: at(2, 0), endAt: at(3, 0), allDay: true });
    events.createEvent({
      title: 'Focus',
      startAt: at(2, 9),
      endAt: at(2, 11),
      kind: EventKind.FOCUS_TIME,
    });
    events.createEvent({
      title: 'Away',
      startAt: at(2, 9),
      endAt: at(2, 17),
      kind: EventKind.OUT_OF_OFFICE,
    });

    expect(await titlesBetween(at(1, 0), at(3, 0))).toEqual(['Meeting']);
  });

  it('leaves out the events of a hidden calendar', async () => {
    const hidden = events.createEvent({ title: 'Hidden', startAt: at(2, 9), endAt: at(2, 10) });
    new CalendarService(db).setVisible(hidden.calendarId, false);

    expect(await titlesBetween(at(2, 0), at(3, 0))).toEqual([]);
  });
});

describe('scheduledTimeReminderSource', () => {
  let tasks: TaskService;
  let blocks: TimeBlockService;

  beforeEach(() => {
    tasks = new TaskService(db);
    blocks = new TimeBlockService(db);
  });

  it("gives each time starting in the range, titled by its task, opening the block's sheet", async () => {
    const task = tasks.createTask({ title: 'Write the migration' });
    const block = blocks.create({ taskId: task.id, startAt: at(2, 10), endAt: at(2, 11) });
    // started before the range
    blocks.create({ taskId: task.id, startAt: at(2, 8), endAt: at(2, 10, 30) });

    const items = await scheduledTimeReminderSource(blocks).startingBetween(at(2, 9), at(2, 12));

    expect(items).toEqual([
      {
        instanceKey: `${block.id}:${at(2, 10).getTime()}`,
        kind: 'scheduledTask',
        id: block.id,
        title: 'Write the migration',
        startAt: at(2, 10),
        endAt: at(2, 11),
        originalStart: null,
      },
    ]);
  });

  it("leaves out a completed or cancelled task's time, and a trashed task's", async () => {
    const open = tasks.createTask({ title: 'Open' });
    const done = tasks.createTask({ title: 'Done' });
    const dropped = tasks.createTask({ title: 'Dropped' });
    const trashed = tasks.createTask({ title: 'Trashed' });
    for (const task of [open, done, dropped, trashed]) {
      blocks.create({ taskId: task.id, startAt: at(2, 10), endAt: at(2, 11) });
    }
    tasks.updateStatus(done.id, TaskStatus.COMPLETED);
    tasks.updateStatus(dropped.id, TaskStatus.CANCELLED);
    new ArchiveService(db).archiveTask(trashed.id);

    const items = await scheduledTimeReminderSource(blocks).startingBetween(at(2, 0), at(3, 0));

    expect(items.map((item) => item.title)).toEqual(['Open']);
  });
});
