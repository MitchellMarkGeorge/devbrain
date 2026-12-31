import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { AuthType, EventKind, Provider, SourceType, TaskStatus } from '@common/types';
import { calendars } from '@main/db/schema/calendars';
import { events as eventsTable } from '@main/db/schema/events';
import { externalSources, integrations } from '@main/db/schema/integrations';
import { archiveTask } from '../../archive';
import { setCalendarVisible } from '../../calendars';
import { createEvent, listEventsForCalendar } from '../../events';
import { listStartingBetween } from '../../reminders';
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

describe('listStartingBetween: meetings', () => {
  const titlesBetween = (from: Date, to: Date) =>
    listStartingBetween(db, from, to).map((item) => item.title);

  it('gives each meeting starting in the range, as an item of its event', () => {
    const standup = createEvent(scope, { title: 'Standup', startAt: at(2, 9), endAt: at(2, 10) });
    createEvent(scope, { title: 'Earlier', startAt: at(2, 8), endAt: at(2, 9, 30) });
    createEvent(scope, { title: 'Later', startAt: at(2, 11), endAt: at(2, 12) });

    const items = listStartingBetween(db, at(2, 9), at(2, 11));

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

    const items = listStartingBetween(db, at(3, 0), at(4, 12));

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

  it("leaves out a synced calendar's events, which its provider reminds of", () => {
    createEvent(scope, { title: 'Local', startAt: at(2, 9), endAt: at(2, 10) });
    const integrationId = db
      .insert(integrations)
      .values({
        provider: Provider.GOOGLE_CALENDAR,
        authType: AuthType.OAUTH,
        accountId: 'subject-1',
        accountLabel: 'ada@example.com',
        credentials: Buffer.from('ciphertext'),
      })
      .returning()
      .get().id;
    const sourceId = db
      .insert(externalSources)
      .values({ integrationId, sourceType: SourceType.EVENTS })
      .returning()
      .get().id;
    const synced = db
      .insert(calendars)
      .values({ sourceId, externalId: 'ada@example.com', name: 'Ada', isPrimary: true })
      .returning()
      .get();
    // an event of the synced calendar: made as a local one, then moved to it
    const mirrored = createEvent(scope, { title: 'Synced', startAt: at(2, 9), endAt: at(2, 10) });
    db.update(eventsTable)
      .set({ calendarId: synced.id })
      .where(eq(eventsTable.id, mirrored.id))
      .run();
    // the calendar view shows both; reminders come for the local one only
    expect(
      listEventsForCalendar(db, at(2, 0), at(3, 0))
        .map((e) => e.title)
        .sort(),
    ).toEqual(['Local', 'Synced']);

    expect(titlesBetween(at(2, 0), at(3, 0))).toEqual(['Local']);
  });

  it('leaves out the events of a hidden calendar', () => {
    const hidden = createEvent(scope, { title: 'Hidden', startAt: at(2, 9), endAt: at(2, 10) });
    setCalendarVisible(scope, hidden.calendarId, false);

    expect(titlesBetween(at(2, 0), at(3, 0))).toEqual([]);
  });
});

describe('listStartingBetween: scheduled time', () => {
  it("gives each time starting in the range, titled by its task, opening the block's sheet", () => {
    const task = createTask(scope, { title: 'Write the migration' });
    const block = createTimeBlock(scope, { taskId: task.id, startAt: at(2, 10), endAt: at(2, 11) });
    // started before the range
    createTimeBlock(scope, { taskId: task.id, startAt: at(2, 8), endAt: at(2, 10, 30) });

    const items = listStartingBetween(db, at(2, 9), at(2, 12));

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

    const items = listStartingBetween(db, at(2, 0), at(3, 0));

    expect(items.map((item) => item.title)).toEqual(['Open']);
  });
});
