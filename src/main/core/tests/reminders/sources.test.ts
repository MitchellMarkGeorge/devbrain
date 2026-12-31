import { beforeEach, describe, expect, it } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { EventKind, TaskStatus } from '@common/types';
import { archiveTask } from '../../archive';
import { setCalendarVisible } from '../../calendars';
import { createEvent } from '../../events';
import { meetingReminderSource, scheduledTimeReminderSource } from '../../reminders/sources';
import { createTask, updateTaskStatus } from '../../tasks';
import { createTimeBlock } from '../../time-blocks';
import { createDb, testScope } from '../utils';

const at = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 11, day, hour, minute));

let db: BetterSQLite3Database;
let scope: ReturnType<typeof testScope>;

beforeEach(() => {
  db = createDb();
  scope = testScope(db);
});

describe('meetingReminderSource', () => {
  const titlesBetween = (from: Date, to: Date) =>
    meetingReminderSource(db)
      .startingBetween(from, to)
      .map((item) => item.title);

  it('gives each meeting starting in the range, as an item of its event', () => {
    const standup = createEvent(scope, { title: 'Standup', startAt: at(2, 9), endAt: at(2, 10) });
    createEvent(scope, { title: 'Earlier', startAt: at(2, 8), endAt: at(2, 9, 30) });
    createEvent(scope, { title: 'Later', startAt: at(2, 11), endAt: at(2, 12) });

    const items = meetingReminderSource(db).startingBetween(at(2, 9), at(2, 11));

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

  it("gives a series' meetings, each with its start in the series", () => {
    const series = createEvent(scope, {
      title: 'Daily',
      startAt: at(1, 9),
      endAt: at(1, 9, 15),
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=DAILY',
    });

    const items = meetingReminderSource(db).startingBetween(at(3, 0), at(4, 12));

    expect(items.map((item) => [item.id, item.startAt, item.endAt, item.originalStart])).toEqual([
      [series.id, at(3, 9), at(3, 9, 15), at(3, 9)],
      [series.id, at(4, 9), at(4, 9, 15), at(4, 9)],
    ]);
  });

  it('leaves out all-day events, focus time and out-of-office', () => {
    createEvent(scope, { title: 'Meeting', startAt: at(2, 9), endAt: at(2, 10) });
    createEvent(scope, { title: 'Holiday', startAt: at(2, 0), endAt: at(3, 0), allDay: true });
    createEvent(scope, {
      title: 'Focus',
      startAt: at(2, 9),
      endAt: at(2, 11),
      kind: EventKind.FOCUS_TIME,
    });
    createEvent(scope, {
      title: 'Away',
      startAt: at(2, 9),
      endAt: at(2, 17),
      kind: EventKind.OUT_OF_OFFICE,
    });

    expect(titlesBetween(at(1, 0), at(3, 0))).toEqual(['Meeting']);
  });

  it('leaves out the events of a hidden calendar', () => {
    const hidden = createEvent(scope, { title: 'Hidden', startAt: at(2, 9), endAt: at(2, 10) });
    setCalendarVisible(scope, hidden.calendarId, false);

    expect(titlesBetween(at(2, 0), at(3, 0))).toEqual([]);
  });
});

describe('scheduledTimeReminderSource', () => {
  it("gives each time starting in the range, titled by its task, opening the block's sheet", () => {
    const task = createTask(scope, { title: 'Write the migration' });
    const block = createTimeBlock(scope, { taskId: task.id, startAt: at(2, 10), endAt: at(2, 11) });
    // started before the range
    createTimeBlock(scope, { taskId: task.id, startAt: at(2, 8), endAt: at(2, 10, 30) });

    const items = scheduledTimeReminderSource(db).startingBetween(at(2, 9), at(2, 12));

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

  it("leaves out a completed or cancelled task's time, and a trashed task's", () => {
    const open = createTask(scope, { title: 'Open' });
    const done = createTask(scope, { title: 'Done' });
    const dropped = createTask(scope, { title: 'Dropped' });
    const trashed = createTask(scope, { title: 'Trashed' });
    for (const task of [open, done, dropped, trashed]) {
      createTimeBlock(scope, { taskId: task.id, startAt: at(2, 10), endAt: at(2, 11) });
    }
    updateTaskStatus(scope, done.id, TaskStatus.COMPLETED);
    updateTaskStatus(scope, dropped.id, TaskStatus.CANCELLED);
    archiveTask(scope, trashed.id);

    const items = scheduledTimeReminderSource(db).startingBetween(at(2, 0), at(3, 0));

    expect(items.map((item) => item.title)).toEqual(['Open']);
  });
});
