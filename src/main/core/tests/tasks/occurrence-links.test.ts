import { describe, it, expect, beforeEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { TaskService } from '../../tasks/service';
import { createEvent, deleteOccurrence, updateOccurrence } from '../../events';
import { InvalidInputError } from '../../shared/errors';
import type { TaskFilterOptions } from '../../tasks/types';
import { createDb, testScope } from '../utils';

// A task linked to one instance of an event (an EventRef: the event and the instance's original
// start), stored in normal form; see docs/calendar/occurrence-links.md.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const START = new Date('2026-06-02T14:00:00.000Z');
const week = (n: number) => new Date(START.getTime() + n * 7 * DAY);

let db: BetterSQLite3Database;
let tasks: TaskService;
let scope: ReturnType<typeof testScope>;

beforeEach(() => {
  db = createDb();
  tasks = new TaskService(db);
  scope = testScope(db);
});

function weekly() {
  return createEvent(scope, {
    title: '1:1',
    startAt: START,
    endAt: new Date(START.getTime() + HOUR / 2),
    timeZone: 'UTC',
    recurrenceRule: 'RRULE:FREQ=WEEKLY',
  });
}

describe('TaskService — meeting links', () => {
  it('links a task to one occurrence, and its subtasks take the same occurrence', () => {
    const series = weekly();
    const task = tasks.createTask({
      title: 'Follow up',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    expect(task).toMatchObject({ linkedEventId: series.id, linkedEventOriginalStart: week(2) });
    expect(tasks.createSubtask(task.id, { title: 'Step' })).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
  });

  it('stores an override by its series and original start', () => {
    const series = weekly();
    const row = updateOccurrence(scope, { seriesId: series.id, originalStartAt: week(1) }, 'this', {
      title: 'Moved',
    });
    expect(tasks.createTask({ title: 'T', linkedEventId: row.id })).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
  });

  it('refuses a series without a start, a start that is no occurrence, and a cancelled one', () => {
    const series = weekly();
    deleteOccurrence(scope, { seriesId: series.id, originalStartAt: week(3) }, 'this');
    const refused = [
      { linkedEventId: series.id },
      { linkedEventId: series.id, linkedEventOriginalStart: new Date(week(1).getTime() + DAY) },
      { linkedEventId: series.id, linkedEventOriginalStart: week(3) },
      { linkedEventOriginalStart: week(1) },
    ];
    for (const links of refused) {
      expect(() => tasks.createTask({ title: 'T', ...links })).toThrow(InvalidInputError);
      expect(() => tasks.createTaskTrees([{ title: 'T', ...links }])).toThrow(InvalidInputError);
    }
    // nothing was written
    expect(tasks.listTasks().items).toEqual([]);
  });

  it('allows many tasks on one occurrence', () => {
    const series = weekly();
    for (const title of ['A', 'B']) {
      tasks.createTask({ title, linkedEventId: series.id, linkedEventOriginalStart: week(1) });
    }
    expect(tasks.listTasks({ eventId: series.id, eventOriginalStart: week(1) }).items).toHaveLength(
      2,
    );
  });

  it('relinks a task to another occurrence, normalized, or refuses the series alone', () => {
    const series = weekly();
    const row = updateOccurrence(scope, { seriesId: series.id, originalStartAt: week(4) }, 'this', {
      title: 'Moved',
    });
    const task = tasks.createTask({ title: 'T' });

    expect(
      tasks.updateLinks(task.id, { linkedEventId: series.id, linkedEventOriginalStart: week(2) }),
    ).toMatchObject({ linkedEventId: series.id, linkedEventOriginalStart: week(2) });
    expect(tasks.updateLinks(task.id, { linkedEventId: row.id })).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(4),
    });
    expect(() => tasks.updateLinks(task.id, { linkedEventId: series.id })).toThrow(
      InvalidInputError,
    );
    expect(tasks.updateLinks(task.id, {})).toMatchObject({
      linkedEventId: null,
      linkedEventOriginalStart: null,
    });
  });

  it("leaves subtasks on their own occurrence when their parent's link moves, and moves each on its own", () => {
    const series = weekly();
    const parent = tasks.createTask({
      title: 'Prepare',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Agenda' });
    const subSub = tasks.createSubtask(sub.id, { title: 'Collect topics' });
    // each took its parent's link when it was made, and it is its own from then on
    const idsOn = (n: number) =>
      tasks
        .listTasks({ eventId: series.id, eventOriginalStart: week(n) })
        .items.map((task) => task.id)
        .sort();

    tasks.updateLinks(parent.id, { linkedEventId: series.id, linkedEventOriginalStart: week(2) });

    // an occurrence's task list counts each where its own link is: Move here moves them one by one
    expect(idsOn(1)).toEqual([sub.id, subSub.id].sort());
    expect(idsOn(2)).toEqual([parent.id]);

    tasks.updateLinks(sub.id, { linkedEventId: series.id, linkedEventOriginalStart: week(2) });
    expect(idsOn(1)).toEqual([subSub.id]);

    tasks.updateLinks(parent.id, { linkedEventId: null });
    expect(tasks.getById(subSub.id)).toMatchObject({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
  });

  it('keeps the occurrence on a duplicate, and on a subtree demoted under a task linked to an occurrence', () => {
    const series = weekly();
    const parent = tasks.createTask({
      title: 'Parent',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    const other = tasks.createTask({ title: 'Other' });
    expect(tasks.demoteTask(other.id, parent.id)).toMatchObject({
      linkedEventOriginalStart: week(1),
    });
    expect(tasks.duplicateTask(parent.id)).toMatchObject({ linkedEventOriginalStart: week(1) });
  });

  it('lists the tasks of an occurrence, or of every occurrence of a series', () => {
    const series = weekly();
    const row = updateOccurrence(scope, { seriesId: series.id, originalStartAt: week(3) }, 'this', {
      title: 'Moved',
    });
    const jun9 = tasks.createTask({
      title: 'A',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    const jun16 = tasks.createTask({
      title: 'B',
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    const moved = tasks.createTask({ title: 'C', linkedEventId: row.id });
    tasks.createTask({ title: 'Unlinked' });

    const ids = (filter: TaskFilterOptions) =>
      tasks
        .listTasks(filter)
        .items.map((task) => task.id)
        .sort();
    const treeIds = (filter: TaskFilterOptions) =>
      tasks
        .listTaskTree(filter)
        .items.map((task) => task.id)
        .sort();

    expect(ids({ eventId: series.id, eventOriginalStart: week(2) })).toEqual([jun16.id]);
    expect(treeIds({ eventId: series.id, eventOriginalStart: week(2) })).toEqual([jun16.id]);
    expect(ids({ eventId: series.id, eventOriginalStart: week(3) })).toEqual([moved.id]);
    expect(ids({ eventId: row.id })).toEqual([moved.id]);
    expect(ids({ eventId: series.id })).toEqual([jun9.id, jun16.id, moved.id].sort());
    expect(() => tasks.listTasks({ eventOriginalStart: week(1) })).toThrow(InvalidInputError);
  });
});
