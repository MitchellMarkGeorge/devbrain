import { beforeEach, describe, expect, it } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { addDaysToDateString, fromDateString, todayString } from '@common/dates';
import {
  type DateString,
  FOCUS_BUCKETS,
  type FocusBucket,
  TaskStatus,
  type TaskTreeItem,
} from '@common/types';
import { eq } from 'drizzle-orm';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { TaskService } from '../../tasks/service';
import { TimeBlockService } from '../../time-blocks/service';
import { createDb } from '../utils';

// The Focus grouping's groups (FocusBucket): `tasks.tree` with `focus` set.

let db: BetterSQLite3Database;
let tasks: TaskService;

beforeEach(() => {
  db = createDb();
  tasks = new TaskService(db);
});

const today = todayString();
const day = (offset: number) => addDaysToDateString(today, offset);
const IN_PROGRESS = TaskStatus.IN_PROGRESS;

const shape = (items: TaskTreeItem[]) => items.map((item) => `${item.title}@${item.depth}`);
// the period the tests group by unless they say otherwise: today and the six days after. Overdue
// reaches back over the period before it, as long: the seven days before today
const group = (bucket?: FocusBucket, filter = {}, until = day(6), from = today) =>
  shape(
    tasks.listTaskTree(
      { ...filter, focus: { bucket, today, from, until } },
      { sortBy: 'createdAt', direction: 'asc' },
    ).items,
  );
// the open tasks no group holds: not on the Focus page
const outside = (until = day(6)) => {
  const sort = { sortBy: 'createdAt', direction: 'asc' } as const;
  const focus = { today, from: today, until };
  const placed = new Set(tasks.listTaskTree({ focus }, sort).items.map((item) => item.id));
  return shape(
    tasks.listTaskTree({ excludeClosed: true }, sort).items.filter((item) => !placed.has(item.id)),
  );
};
// where every open task is: in one of the open groups, or outside them (Completed has its own
// tests)
const groups = () => ({
  ...Object.fromEntries(
    FOCUS_BUCKETS.filter((bucket) => bucket !== 'completed').map((bucket) => [
      bucket,
      group(bucket),
    ]),
  ),
  outside: outside(),
});

describe('TaskService — the Focus groups', () => {
  it('puts each open task in one group by its status and dates', () => {
    tasks.createTask({ title: 'Started', status: IN_PROGRESS });
    tasks.createTask({ title: 'Started, due soon', status: IN_PROGRESS, dueDate: day(2) });
    tasks.createTask({ title: 'Started late', status: IN_PROGRESS, dueDate: day(-3) });
    tasks.createTask({ title: 'Started, due next month', status: IN_PROGRESS, dueDate: day(30) });
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'A week late', dueDate: day(-7) });
    tasks.createTask({ title: 'Long late', dueDate: day(-8) });
    tasks.createTask({ title: 'Due today', dueDate: day(0) });
    tasks.createTask({ title: 'Due in six days', dueDate: day(6) });
    tasks.createTask({ title: 'Due in a week', dueDate: day(7) });
    tasks.createTask({ title: 'Starts in two days', startDate: day(2) });
    tasks.createTask({ title: 'Undated' });
    tasks.createTask({ title: 'Done late', status: TaskStatus.COMPLETED, dueDate: day(-1) });
    tasks.createTask({ title: 'Dropped', status: TaskStatus.CANCELLED, dueDate: day(0) });

    expect(groups()).toEqual({
      // due in the period, by status
      inProgress: ['Started, due soon@0'],
      todo: ['Due today@0', 'Due in six days@0'],
      // due in the period before, started or not
      overdue: ['Started late@0', 'Late@0', 'A week late@0'],
      // with no due date, whatever its status (a start date is not one); due after the period;
      // or late by more than a period
      outside: [
        'Started@0',
        'Started, due next month@0',
        'Long late@0',
        'Due in a week@0',
        'Starts in two days@0',
        'Undated@0',
      ],
    });
  });

  it('counts the open tasks of the period, as the sidebar shows them', () => {
    tasks.createTask({ title: 'Started, due soon', status: IN_PROGRESS, dueDate: day(2) });
    const parent = tasks.createTask({ title: 'Due today', dueDate: day(0) });
    tasks.createSubtask(parent.id, { title: 'Its subtask' });
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'Long late', dueDate: day(-8) });
    tasks.createTask({ title: 'Undated' });
    tasks.createTask({ title: 'Done', status: TaskStatus.COMPLETED, dueDate: day(1) });
    tasks.createTask({ title: 'Dropped', status: TaskStatus.CANCELLED, dueDate: day(0) });

    const focus = { today, from: today, until: day(6) };
    // the subtask takes its parent's due date, and counts like any other task
    expect(tasks.countTasks({ focus, excludeClosed: true })).toBe(4);
    // with the completed one
    expect(tasks.countTasks({ focus })).toBe(5);
    expect(tasks.countTasks({ focus: { ...focus, bucket: 'overdue' } })).toBe(1);
    expect(tasks.countTasks()).toBe(8);
  });

  it('lists every group’s tasks as the page’s set', () => {
    tasks.createTask({ title: 'Started', status: IN_PROGRESS });
    tasks.createTask({ title: 'Started, due soon', status: IN_PROGRESS, dueDate: day(2) });
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'Due today', dueDate: day(0) });
    tasks.createTask({ title: 'Due in a week', dueDate: day(7) });
    tasks.createTask({ title: 'Undated' });
    tasks.createTask({ title: 'Long late', dueDate: day(-8) });
    tasks.createTask({ title: 'Done late', status: TaskStatus.COMPLETED, dueDate: day(-1) });
    tasks.createTask({ title: 'Dropped', status: TaskStatus.CANCELLED, dueDate: day(0) });

    // In progress, To do, Overdue and Completed; not what is outside them, nor a cancelled task
    expect(group()).toEqual(['Started, due soon@0', 'Late@0', 'Due today@0', 'Done late@0']);
    // the page's own filters narrow that set
    expect(group(undefined, { excludeClosed: true })).toEqual([
      'Started, due soon@0',
      'Late@0',
      'Due today@0',
    ]);
    // a longer period takes in more
    expect(group(undefined, {}, day(13))).toEqual([
      'Started, due soon@0',
      'Late@0',
      'Due today@0',
      'Due in a week@0',
      'Long late@0',
      'Done late@0',
    ]);
  });

  it('counts time scheduled in the period that has not ended as in it', () => {
    const blocks = new TimeBlockService(db);
    const at = (offset: number, hours: number) =>
      new Date(fromDateString(day(offset)).getTime() + hours * 3_600_000);
    const soon = tasks.createTask({ title: 'Scheduled tomorrow', dueDate: day(30) });
    const working = tasks.createTask({ title: 'Started, scheduled tomorrow', status: IN_PROGRESS });
    const old = tasks.createTask({ title: 'Long late, scheduled tomorrow', dueDate: day(-30) });
    const later = tasks.createTask({ title: 'Scheduled next week' });
    const past = tasks.createTask({ title: 'Scheduled yesterday' });
    const late = tasks.createTask({ title: 'Late, scheduled tomorrow', dueDate: day(-1) });
    blocks.create({ taskId: soon.id, startAt: at(1, 9), endAt: at(1, 10) });
    blocks.create({ taskId: working.id, startAt: at(1, 9), endAt: at(1, 10) });
    blocks.create({ taskId: old.id, startAt: at(1, 9), endAt: at(1, 10) });
    blocks.create({ taskId: later.id, startAt: at(7, 9), endAt: at(7, 10) });
    blocks.create({ taskId: past.id, startAt: at(-1, 9), endAt: at(-1, 10) });
    blocks.create({ taskId: late.id, startAt: at(1, 9), endAt: at(1, 10) });

    // time in the period counts whatever the due date, and for a task with none
    expect(group('todo')).toEqual(['Scheduled tomorrow@0', 'Long late, scheduled tomorrow@0']);
    expect(group('inProgress')).toEqual(['Started, scheduled tomorrow@0']);
    // time after the period, or that has ended, does not
    expect(outside()).toEqual(['Scheduled next week@0', 'Scheduled yesterday@0']);
    // a task that slipped from the period before is overdue even with time scheduled
    expect(group('overdue')).toEqual(['Late, scheduled tomorrow@0']);
  });

  it('reaches as far as the period, and back as far as the one before', () => {
    const blocks = new TimeBlockService(db);
    const at = (offset: number, hours: number) =>
      new Date(fromDateString(day(offset)).getTime() + hours * 3_600_000);
    tasks.createTask({ title: 'Ten days late', dueDate: day(-10) });
    tasks.createTask({ title: 'Due in a week', dueDate: day(7) });
    tasks.createTask({ title: 'Due in two weeks', dueDate: day(14) });
    const scheduled = tasks.createTask({ title: 'Scheduled in 13 days' });
    blocks.create({ taskId: scheduled.id, startAt: at(13, 9), endAt: at(13, 10) });

    // two weeks: today and the 13 days after, and the 14 days before
    expect(group('todo', {}, day(13))).toEqual(['Due in a week@0', 'Scheduled in 13 days@0']);
    expect(group('overdue', {}, day(13))).toEqual(['Ten days late@0']);
    expect(outside(day(13))).toEqual(['Due in two weeks@0']);
    // a week: ten days late is before the week before
    expect(group('overdue')).toEqual([]);
    // a period that ends today: nothing after today
    expect(group('todo', {}, day(0))).toEqual([]);
    expect(outside(day(0))).toHaveLength(4);
  });

  it('places a subtask by its own dates and status, whatever its parent is in', () => {
    const parent = tasks.createTask({ title: 'Parent', status: IN_PROGRESS, dueDate: day(1) });
    tasks.createSubtask(parent.id, { title: 'Undated step', dueDate: null });
    tasks.createSubtask(parent.id, { title: 'Due step', dueDate: day(1) });
    tasks.createSubtask(parent.id, { title: 'Started step', status: IN_PROGRESS, dueDate: day(2) });
    tasks.createSubtask(parent.id, { title: 'Late step', dueDate: day(-2) });
    const far = tasks.createTask({ title: 'Far parent', dueDate: day(30) });
    tasks.createSubtask(far.id, { title: 'Due child', dueDate: day(1) });

    expect(groups()).toEqual({
      // under its parent where both are in the group
      inProgress: ['Parent@0', 'Started step@1'],
      // on its own where its parent is in another group, or in none
      todo: ['Due step@0', 'Due child@0'],
      overdue: ['Late step@0'],
      // a subtask with no date of its own is not on the page, though its parent is (`outside`
      // reads it from the whole tree, where it is under its parent)
      outside: ['Undated step@1', 'Far parent@0'],
    });
    // the page's whole set nests what it holds
    expect(group()).toEqual([
      'Parent@0',
      'Due step@1',
      'Started step@1',
      'Late step@1',
      'Due child@0',
    ]);
  });

  it('holds as completed what was due or scheduled in the period, or done in it', () => {
    const blocks = new TimeBlockService(db);
    const done = (title: string, dueDate: DateString | null = null) =>
      tasks.createTask({ title, status: TaskStatus.COMPLETED, dueDate });
    // completed on an earlier day
    const earlier = (title: string, daysAgo: number, dueDate: DateString | null = null) => {
      const task = done(title, dueDate);
      db.update(tasksTable)
        .set({ completedAt: fromDateString(day(-daysAgo)) })
        .where(eq(tasksTable.id, task.id))
        .run();
      return task;
    };
    done('Done today');
    done('Done today, long late', day(-30));
    earlier('Done early, due in the period', 3, day(4));
    earlier('Done last week', 3);
    earlier('Done last week, due then', 3, day(-3));
    const worked = earlier('Done last week, worked on today', 3);
    const start = fromDateString(today);
    blocks.create({
      taskId: worked.id,
      startAt: new Date(start.getTime() + 60_000),
      endAt: new Date(start.getTime() + 120_000),
    });
    tasks.createTask({ title: 'Dropped', status: TaskStatus.CANCELLED, dueDate: day(0) });
    tasks.createTask({ title: 'Open', dueDate: day(0) });
    const parent = tasks.createTask({ title: 'Parent', status: IN_PROGRESS, dueDate: day(1) });
    tasks.createSubtask(parent.id, { title: 'Done step', status: TaskStatus.COMPLETED });

    // a completed subtask is listed on its own: its parent is not completed
    expect(group('completed')).toEqual([
      'Done today@0',
      'Done today, long late@0',
      'Done early, due in the period@0',
      'Done last week, worked on today@0',
      'Done step@0',
    ]);
    // a period that began earlier (this week) holds what was done or due since its first day
    expect(group('completed', {}, day(3), day(-3))).toEqual([
      'Done today@0',
      'Done today, long late@0',
      'Done early, due in the period@0',
      'Done last week@0',
      'Done last week, due then@0',
      'Done last week, worked on today@0',
      'Done step@0',
    ]);
    // no completed task is in an open group
    expect(Object.values(groups()).flat().sort()).toEqual(['Open@0', 'Parent@0']);
  });

  it('pages a group like any other list', () => {
    tasks.createTask({ title: 'Due today', dueDate: day(0) });
    tasks.createTask({ title: 'Due in a week', dueDate: day(7) });
    const sort = { sortBy: 'createdAt', direction: 'asc' } as const;
    const focus = { bucket: 'todo', today, from: today, until: day(40) } as const;

    const first = tasks.listTaskTree({ focus }, sort, { limit: 1 });
    expect(shape(first.items)).toEqual(['Due today@0']);
    expect(
      shape(tasks.listTaskTree({ focus }, sort, { limit: 1, cursor: first.nextCursor! }).items),
    ).toEqual(['Due in a week@0']);
  });

  it('applies the other filters of the list with the group', () => {
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'Late too', dueDate: day(-2) });
    expect(group('overdue', { dueOn: day(-2) })).toEqual(['Late too@0']);
    expect(
      tasks.listTasks({
        focus: { bucket: 'overdue', today, from: today, until: day(6) },
      }).items,
    ).toHaveLength(2);
  });
});
