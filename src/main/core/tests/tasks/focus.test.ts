import { beforeEach, describe, expect, it } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { addDaysToDateString, fromDateString, todayString } from '@common/dates';
import { FOCUS_BUCKETS, TaskStatus, type FocusScope, type TaskTreeItem } from '@common/types';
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
// the period the tests group by unless they say otherwise: today and the six days after
const group = (bucket: FocusScope, filter = {}, until = day(6)) =>
  shape(
    tasks.listTaskTree(
      { ...filter, focus: { bucket, today, until } },
      { sortBy: 'createdAt', direction: 'asc' },
    ).items,
  );
const groups = () => Object.fromEntries(FOCUS_BUCKETS.map((bucket) => [bucket, group(bucket)]));

describe('TaskService — the Focus groups', () => {
  it('puts each open task in one group by its status and dates', () => {
    tasks.createTask({ title: 'Started', status: IN_PROGRESS });
    tasks.createTask({ title: 'Started late', status: IN_PROGRESS, dueDate: day(-3) });
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'Due today', dueDate: day(0) });
    tasks.createTask({ title: 'Due in six days', dueDate: day(6) });
    tasks.createTask({ title: 'Due in a week', dueDate: day(7) });
    tasks.createTask({ title: 'Starts in six days', startDate: day(6), dueDate: day(30) });
    tasks.createTask({ title: 'Should have started', startDate: day(-2) });
    tasks.createTask({ title: 'Starts in a week', startDate: day(7) });
    tasks.createTask({ title: 'Undated' });
    tasks.createTask({ title: 'Done late', status: TaskStatus.COMPLETED, dueDate: day(-1) });
    tasks.createTask({ title: 'Dropped', status: TaskStatus.CANCELLED, dueDate: day(0) });

    expect(groups()).toEqual({
      // a task in progress stays here when it is overdue
      inProgress: ['Started@0', 'Started late@0'],
      overdue: ['Late@0'],
      upNext: ['Due today@0', 'Due in six days@0', 'Starts in six days@0', 'Should have started@0'],
      backlog: ['Due in a week@0', 'Starts in a week@0', 'Undated@0'],
    });
  });

  it('lists every group but backlog as what is in focus', () => {
    tasks.createTask({ title: 'Started', status: IN_PROGRESS });
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'Due today', dueDate: day(0) });
    tasks.createTask({ title: 'Due in a week', dueDate: day(7) });
    tasks.createTask({ title: 'Undated' });
    tasks.createTask({ title: 'Done late', status: TaskStatus.COMPLETED, dueDate: day(-1) });

    expect(group('inFocus')).toEqual(['Started@0', 'Late@0', 'Due today@0']);
    // a longer period takes in more
    expect(group('inFocus', {}, day(13))).toEqual([
      'Started@0',
      'Late@0',
      'Due today@0',
      'Due in a week@0',
    ]);
  });

  it('counts time scheduled this week that has not ended as up next', () => {
    const blocks = new TimeBlockService(db);
    const at = (offset: number, hours: number) =>
      new Date(fromDateString(day(offset)).getTime() + hours * 3_600_000);
    const soon = tasks.createTask({ title: 'Scheduled tomorrow' });
    const later = tasks.createTask({ title: 'Scheduled next week' });
    const past = tasks.createTask({ title: 'Scheduled yesterday' });
    blocks.create({ taskId: soon.id, startAt: at(1, 9), endAt: at(1, 10) });
    blocks.create({ taskId: later.id, startAt: at(7, 9), endAt: at(7, 10) });
    blocks.create({ taskId: past.id, startAt: at(-1, 9), endAt: at(-1, 10) });

    expect(group('upNext')).toEqual(['Scheduled tomorrow@0']);
    expect(group('backlog')).toEqual(['Scheduled next week@0', 'Scheduled yesterday@0']);
  });

  it('reaches as far as the period: what is due, starts or is scheduled by its last day', () => {
    const blocks = new TimeBlockService(db);
    const at = (offset: number, hours: number) =>
      new Date(fromDateString(day(offset)).getTime() + hours * 3_600_000);
    tasks.createTask({ title: 'Due in a week', dueDate: day(7) });
    tasks.createTask({ title: 'Starts in 13 days', startDate: day(13) });
    tasks.createTask({ title: 'Due in two weeks', dueDate: day(14) });
    const scheduled = tasks.createTask({ title: 'Scheduled in 13 days' });
    blocks.create({ taskId: scheduled.id, startAt: at(13, 9), endAt: at(13, 10) });

    // two weeks: today and the 13 days after
    expect(group('upNext', {}, day(13))).toEqual([
      'Due in a week@0',
      'Starts in 13 days@0',
      'Scheduled in 13 days@0',
    ]);
    expect(group('backlog', {}, day(13))).toEqual(['Due in two weeks@0']);
    // a period that ends today: nothing after today
    expect(group('upNext', {}, day(0))).toEqual([]);
    expect(group('backlog', {}, day(0))).toHaveLength(4);
  });

  it('keeps a subtask with the work it is under, at any depth', () => {
    const parent = tasks.createTask({ title: 'Parent', status: IN_PROGRESS });
    const child = tasks.createSubtask(parent.id, { title: 'Child', dueDate: null });
    tasks.createSubtask(child.id, { title: 'Grandchild', dueDate: null });
    const due = tasks.createTask({ title: 'Due parent', dueDate: day(2) });
    tasks.createSubtask(due.id, { title: 'Undated child', dueDate: null });

    expect(groups()).toEqual({
      inProgress: ['Parent@0', 'Child@1', 'Grandchild@2'],
      overdue: [],
      upNext: ['Due parent@0', 'Undated child@1'],
      backlog: [],
    });
  });

  it('lists a subtask ahead of its parent on its own, and leaves the parent where it is', () => {
    const parent = tasks.createTask({ title: 'Parent' });
    tasks.createSubtask(parent.id, { title: 'Started child', status: IN_PROGRESS, dueDate: null });
    tasks.createSubtask(parent.id, { title: 'Waiting child', dueDate: null });

    expect(groups()).toEqual({
      inProgress: ['Started child@0'],
      overdue: [],
      upNext: [],
      backlog: ['Parent@0', 'Waiting child@1'],
    });
  });

  it('does not take a place from a parent that is closed or in the trash', () => {
    const done = tasks.createTask({
      title: 'Done',
      status: TaskStatus.COMPLETED,
      dueDate: day(-1),
    });
    tasks.createSubtask(done.id, { title: 'Left over', dueDate: null });
    const trashed = tasks.createTask({ title: 'Trashed', status: IN_PROGRESS });
    const kept = tasks.createSubtask(trashed.id, { title: 'Kept', dueDate: null });
    new ArchiveService(db).archiveTask(trashed.id);
    // archiving takes the subtask along: bring it back alone
    new ArchiveService(db).restoreTask(kept.id);

    expect(group('backlog')).toEqual(['Left over@0', 'Kept@0']);
    expect(group('inProgress')).toEqual([]);
    expect(group('overdue')).toEqual([]);
  });

  it('applies the other filters of the list with the group', () => {
    tasks.createTask({ title: 'Late', dueDate: day(-1) });
    tasks.createTask({ title: 'Late too', dueDate: day(-2) });
    expect(group('overdue', { dueOn: day(-2) })).toEqual(['Late too@0']);
    expect(
      tasks.listTasks({ focus: { bucket: 'overdue', today, until: day(6) } }).items,
    ).toHaveLength(2);
  });
});
