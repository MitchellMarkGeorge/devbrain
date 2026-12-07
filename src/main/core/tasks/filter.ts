import { and, eq, gt, gte, inArray, isNull, lt, not, notInArray, or, sql, SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { tasks } from '@main/db/schema/tasks';
import { timeBlocks } from '@main/db/schema/time-blocks';
import { addDaysToDateString, fromDateString } from '@common/dates';
import { FocusBucket, LinkState, Task, TaskStatus } from '@common/types';
import { hasLinkInState } from '../integrations/refs';
import { isOneOf } from '../shared/filters';
import { keyset, PageOptions } from '../shared/pagination';
import type { TaskFilterOptions, TaskSortOptions } from './types';

/**
 * The tasks table, or an alias of it (`alias(tasks, 'parent')`). Drizzle types an alias's columns
 * with the alias's name, so a caller passes one as this type; the columns render with the alias.
 */
export type TasksTable = typeof tasks;

/**
 * The conditions a task must meet to be listed under `filter`, on `table`: the tasks table itself,
 * or an alias of it, so a query can test a row's parent against the same filter as the row. Always
 * leaves out archived tasks.
 */
export function taskFilterClauses(table: TasksTable, filter: TaskFilterOptions): SQL[] {
  const clauses = [isNull(table.archivedAt)];
  if (filter.excludeSubtasks) clauses.push(isNull(table.parentTaskId));
  if (filter.excludeClosed) {
    clauses.push(notInArray(table.status, CLOSED));
  }
  if (filter.onlyClosed) clauses.push(inArray(table.status, CLOSED));

  if (filter.status) clauses.push(eq(table.status, filter.status));

  // one project or any of several; null is the tasks in no project
  if (filter.projectId !== undefined) clauses.push(isOneOf(table.projectId, filter.projectId));

  if (filter.noteId !== undefined) {
    clauses.push(
      filter.noteId === null ? isNull(table.linkedNoteId) : eq(table.linkedNoteId, filter.noteId),
    );
  }

  if (filter.eventId !== undefined) {
    clauses.push(
      filter.eventId === null
        ? isNull(table.linkedEventId)
        : eq(table.linkedEventId, filter.eventId),
    );
  }
  // the service has put it as stored refs hold it (TaskService.storedFilter)
  if (filter.eventOriginalStart !== undefined) {
    clauses.push(eq(table.linkedEventOriginalStart, filter.eventOriginalStart));
  }

  // NONE is 0, so test for a value, not truthiness
  if (filter.priority !== undefined) clauses.push(isOneOf(table.priority, filter.priority));
  if (filter.dueBefore != null) clauses.push(lt(table.dueDate, filter.dueBefore));
  if (filter.dueAfter != null) clauses.push(gt(table.dueDate, filter.dueAfter));
  if (filter.noDueDate) clauses.push(isNull(table.dueDate));
  // due dates are days as YYYY-MM-DD, which compare as text in date order
  if (filter.dueOn != null) clauses.push(eq(table.dueDate, filter.dueOn));

  if (filter.notScheduledFrom != null) {
    // a stretch that has ended is no plan for the task: only time still running or coming counts
    clauses.push(
      sql`not exists (select 1 from ${timeBlocks} where ${timeBlocks.taskId} = ${table.id} and ${gt(timeBlocks.endAt, filter.notScheduledFrom)})`,
    );
  }

  if (filter.scheduled !== undefined) {
    // as the scheduled pill reads it (`scheduledSummaries`): time that has not ended yet
    const upcoming = sql`exists (select 1 from ${timeBlocks} where ${timeBlocks.taskId} = ${table.id} and ${gt(timeBlocks.endAt, new Date())})`;
    clauses.push(filter.scheduled ? upcoming : not(upcoming));
  }

  if (filter.focus) clauses.push(...focusClauses(table, filter.focus));

  if (filter.origin !== undefined) {
    // only a synced link makes a task external; a detached one is the user's own again
    const synced = hasLinkInState('task', table.id, LinkState.SYNCED);
    clauses.push(filter.origin === 'external' ? synced : not(synced));
  }
  return clauses;
}

const CLOSED = [TaskStatus.COMPLETED, TaskStatus.CANCELLED];

// how far up the Focus grouping an open task is: the highest of its own place and those of the
// open tasks it is under. `outside` is in no group: not on the Focus page
const FOCUS_RANK: Record<Exclude<FocusBucket, 'completed'> | 'outside', number> = {
  inProgress: 4,
  overdue: 3,
  todo: 2,
  outside: 1,
};

/**
 * The conditions for a group of the Focus grouping (`FocusBucket`): the task is open, and the
 * highest place among it and the open tasks above it is this group's. `inFocus` is the Focus
 * page's whole set: the tasks of In progress, To do, Overdue and Completed.
 *
 * `chain` is the task and its ancestors, walked up by parent and stopping at one that is closed or
 * in the trash (the tree stops there too, so the task is a root of its own). Each is placed by its
 * own fields: overdue when it is due before `today` and no earlier than `since` (the first day of
 * the period before); else, when it is due from `today` to `until` (the Focus period's last day)
 * or has time scheduled within the period that has not ended, in progress or to do by its status;
 * else outside. `union` ends the walk on a cycle of parents. The walk reads a few rows by primary
 * key for each task tested.
 *
 * `completed` is apart from those: the completed tasks (not the cancelled ones) that belong to the
 * period by their own fields, whatever they are under: due from `from` (the period's first day) to
 * `until`, with time scheduled within those days, or completed on `from` or later.
 */
function focusClauses(table: TasksTable, focus: NonNullable<TaskFilterOptions['focus']>): SQL[] {
  const periodEnd = focus.until;
  const periodStart = fromDateString(focus.from);
  const dayAfter = fromDateString(addDaysToDateString(periodEnd, 1));
  const completed = and(
    eq(table.status, TaskStatus.COMPLETED),
    sql`((${table.dueDate} >= ${focus.from} and ${table.dueDate} <= ${periodEnd})
      or ${gte(table.completedAt, periodStart)}
      or exists (select 1 from ${timeBlocks} where ${timeBlocks.taskId} = ${table.id} and ${gt(timeBlocks.endAt, periodStart)} and ${lt(timeBlocks.startAt, dayAfter)}))`,
  )!;
  if (focus.bucket === 'completed') return [completed];
  const started = sql`chain.status = ${TaskStatus.IN_PROGRESS}`;
  // time scheduled counts once it starts before the day after the period ends, and has not ended
  const scheduled = sql`exists (select 1 from ${timeBlocks} where ${timeBlocks.taskId} = chain.id and ${gt(timeBlocks.endAt, new Date())} and ${lt(timeBlocks.startAt, fromDateString(addDaysToDateString(periodEnd, 1)))})`;
  const rank = sql`(with recursive chain(id, parent, status, due) as (
    select ${table.id}, ${table.parentTaskId}, ${table.status}, ${table.dueDate}
    union
    select up.id, up.parent_task_id, up.status, up.due_date
      from tasks up join chain on up.id = chain.parent
      where up.archived_at is null and up.status not in (${TaskStatus.COMPLETED}, ${TaskStatus.CANCELLED})
  ) select max(case
      when chain.due < ${focus.today} and chain.due >= ${focus.since} then ${FOCUS_RANK.overdue}
      when (chain.due >= ${focus.today} and chain.due <= ${periodEnd}) or ${scheduled} then
        case when ${started} then ${FOCUS_RANK.inProgress} else ${FOCUS_RANK.todo} end
      else ${FOCUS_RANK.outside} end) from chain)`;
  const open = notInArray(table.status, CLOSED);
  if (focus.bucket === 'inFocus') {
    // the page's whole set: every group's
    return [or(and(open, sql`${rank} > ${FOCUS_RANK.outside}`), completed)!];
  }
  return [open, sql`${rank} = ${FOCUS_RANK[focus.bucket]}`];
}

/** `taskFilterClauses` as one condition */
export function taskFilter(table: TasksTable, filter: TaskFilterOptions): SQL {
  return and(...taskFilterClauses(table, filter)) as SQL;
}

function sortColumnOf(sortBy: TaskSortOptions['sortBy']): SQLiteColumn {
  switch (sortBy) {
    case 'dueDate':
      return tasks.dueDate;
    case 'priority':
      return tasks.priority;
    case 'status':
      return tasks.status;
    case 'createdAt':
      return tasks.createdAt;
    case 'updatedAt':
      return tasks.updatedAt;
  }
}

/** The keyset pager for the task list in `sort`'s order: by its column, then by id. */
export function taskPager(sort: TaskSortOptions, page: PageOptions) {
  const sortColumn = sortColumnOf(sort.sortBy);
  return keyset<Task>(
    {
      sortKey: sort.sortBy,
      sortColumn,
      idColumn: tasks.id,
      direction: sort.direction === 'asc' ? 'asc' : 'desc',
      sortValue: (row) => row[sortColumn.name as keyof Task],
      id: (row) => row.id,
      // undated rows sort last
      isSortValueNullable: sort.sortBy === 'dueDate',
    },
    page,
  );
}

/**
 * Compares two tasks in the order `taskPager` reads them in: by the sort's field in its direction,
 * an undated task after every dated one whichever the direction, then by id in the same direction.
 */
export function compareTasks(sort: TaskSortOptions): (a: Task, b: Task) => number {
  const field = sortColumnOf(sort.sortBy).name as keyof Task;
  const sign = sort.direction === 'asc' ? 1 : -1;
  // a due date is a day as YYYY-MM-DD, which compares as text in date order, as SQLite's does
  const valueOf = (task: Task): number | string | null => {
    const value = task[field] as Date | number | string | null;
    return value instanceof Date ? value.getTime() : value;
  };
  return (a, b) => {
    const x = valueOf(a);
    const y = valueOf(b);
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : 1) * sign;
    }
    // ids are ASCII, so code unit order is SQLite's binary order
    return a.id === b.id ? 0 : (a.id < b.id ? -1 : 1) * sign;
  };
}
