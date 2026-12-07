import { beforeEach, describe, expect, it } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { addDaysToDateString, fromDateString, todayString } from '@common/dates';
import { FOCUS_BUCKETS, TaskStatus, type FocusScope, type TaskTreeItem } from '@common/types';
import { eq } from 'drizzle-orm';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { TaskService } from '../../tasks/service';
import { ArchiveService } from '../../archive/service';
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
// the period the tests group by unless they say otherwise: today and the six days after, with the
// seven days before as the period before it
const group = (bucket: FocusScope, filter = {}, until = day(6), since = day(-7), from = today) =>
  shape(
    tasks.listTaskTree(
      { ...filter, focus: { bucket, today, from, until, since } },
      { sortBy: 'createdAt', direction: 'asc' },
    ).items,
  );
// the open tasks no group holds: not on the Focus page
const outside = (until = day(6), since = day(-7)) => {
  const sort = { sortBy: 'createdAt', direction: 'asc' } as const;
  const focus = { bucket: 'inFocus', today, from: today, until, since } as const;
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
    expect(group('inFocus')).toEqual([
      'Started, due soon@0',
      'Late@0',
      'Due today@0',
      'Done late@0',
    ]);
    // the page's own filters narrow that set
    expect(group('inFocus', { excludeClosed: true })).toEqual([
      'Started, due soon@0',
      'Late@0',
      'Due today@0',
    ]);
    // a longer period takes in more
    expect(group('inFocus', {}, day(13), day(-14))).toEqual([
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
    expect(group('todo', {}, day(13), day(-14))).toEqual([
      'Due in a week@0',
      'Scheduled in 13 days@0',
    ]);
    expect(group('overdue', {}, day(13), day(-14))).toEqual(['Ten days late@0']);
    expect(outside(day(13), day(-14))).toEqual(['Due in two weeks@0']);
    // a week: ten days late is before the week before
    expect(group('overdue')).toEqual([]);
    // a period that ends today: nothing after today
    expect(group('todo', {}, day(0))).toEqual([]);
    expect(outside(day(0))).toHaveLength(4);
  });

  it('keeps a subtask with the work it is under, at any depth', () => {
    const parent = tasks.createTask({ title: 'Parent', status: IN_PROGRESS, dueDate: day(1) });
    const child = tasks.createSubtask(parent.id, { title: 'Child', dueDate: null });
    tasks.createSubtask(child.id, { title: 'Grandchild', dueDate: day(-2) });
    const late = tasks.createTask({ title: 'Late parent', dueDate: day(-2) });
    tasks.createSubtask(late.id, { title: 'Undated child', dueDate: null });
    const due = tasks.createTask({ title: 'Due parent', dueDate: day(2) });
    tasks.createSubtask(due.id, { title: 'Its step', dueDate: null });

    expect(groups()).toEqual({
      // a late subtask of a task in progress stays under it
      inProgress: ['Parent@0', 'Child@1', 'Grandchild@2'],
      todo: ['Due parent@0', 'Its step@1'],
      overdue: ['Late parent@0', 'Undated child@1'],
      outside: [],
    });
  });

  it('lists a subtask ahead of its parent on its own, and leaves the parent where it is', () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: day(30) });
    tasks.createSubtask(parent.id, { title: 'Due child', dueDate: day(1) });
    tasks.createSubtask(parent.id, { title: 'Waiting child', dueDate: null });

    expect(groups()).toEqual({
      inProgress: [],
      todo: ['Due child@0'],
      overdue: [],
      outside: ['Parent@0', 'Waiting child@1'],
    });
  });

  it('does not take a place from a parent that is closed or in the trash', () => {
    const done = tasks.createTask({
      title: 'Done',
      status: TaskStatus.COMPLETED,
      dueDate: day(-1),
    });
    tasks.createSubtask(done.id, { title: 'Left over', dueDate: null });
    const trashed = tasks.createTask({ title: 'Trashed', status: IN_PROGRESS, dueDate: day(1) });
    const kept = tasks.createSubtask(trashed.id, { title: 'Kept', dueDate: null });
    new ArchiveService(db).archiveTask(trashed.id);
    // archiving takes the subtask along: bring it back alone
    new ArchiveService(db).restoreTask(kept.id);

    expect(outside()).toEqual(['Left over@0', 'Kept@0']);
    expect(group('inProgress')).toEqual([]);
    expect(group('overdue')).toEqual([]);
  });

  it('holds as completed what was due or scheduled in the period, or done in it', () => {
    const blocks = new TimeBlockService(db);
    const done = (title: string, dueDate: string | null = null) =>
      tasks.createTask({ title, status: TaskStatus.COMPLETED, dueDate });
    // completed on an earlier day
    const earlier = (title: string, daysAgo: number, dueDate: string | null = null) => {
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
    expect(group('completed', {}, day(3), day(-10), day(-3))).toEqual([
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

  it('reads the Focus page in one go: its four groups in order', () => {
    const parent = tasks.createTask({ title: 'Started', status: IN_PROGRESS, dueDate: day(1) });
    tasks.createSubtask(parent.id, { title: 'Its step', dueDate: null });
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'Due today', dueDate: day(0) });
    tasks.createTask({ title: 'Due in a week', dueDate: day(7) });
    tasks.createTask({ title: 'Due in a month', dueDate: day(30) });
    tasks.createTask({ title: 'Undated' });
    tasks.createTask({ title: 'Done', status: TaskStatus.COMPLETED });
    tasks.createTask({ title: 'Dropped', status: TaskStatus.CANCELLED, dueDate: day(0) });
    const sort = { sortBy: 'createdAt', direction: 'asc' } as const;

    const focus = tasks.listFocus({ today, from: today, until: day(6), since: day(-7) }, {}, sort);
    expect(focus.groups.map((g) => [g.bucket, shape(g.items), g.nextCursor])).toEqual([
      ['inProgress', ['Started@0', 'Its step@1'], null],
      ['todo', ['Due today@0'], null],
      ['overdue', ['Late@0'], null],
      ['completed', ['Done@0'], null],
    ]);
    // each group is the tree's own read of it
    for (const g of focus.groups) expect(shape(g.items)).toEqual(group(g.bucket));

    // a page is `limit` roots a group, with the cursor for the tree's next
    const period = { today, from: today, until: day(40), since: day(-41) };
    const first = tasks.listFocus(period, {}, sort, 1);
    const todo = first.groups.find((g) => g.bucket === 'todo')!;
    expect(shape(todo.items)).toEqual(['Due today@0']);
    expect(
      shape(
        tasks.listTaskTree({ focus: { bucket: 'todo', ...period } }, sort, {
          limit: 1,
          cursor: todo.nextCursor!,
        }).items,
      ),
    ).toEqual(['Due in a week@0']);
  });

  it('applies the other filters of the list with the group', () => {
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'Late too', dueDate: day(-2) });
    expect(group('overdue', { dueOn: day(-2) })).toEqual(['Late too@0']);
    expect(
      tasks.listTasks({
        focus: { bucket: 'overdue', today, from: today, until: day(6), since: day(-7) },
      }).items,
    ).toHaveLength(2);
  });
});
