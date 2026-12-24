import { and, eq, gt, gte, inArray, isNull, lt, not, notInArray, sql, SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import { timeBlocks } from '@main/db/schema/time-blocks';
import { addDaysToDateString, fromDateString, periodBefore } from '@common/dates';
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
  // `+`: not a term to pick an index by. Most tasks are top-level, but with no statistics SQLite
  // takes `parent_task_id IS NULL` for a selective equality, reads every top-level task through
  // the parent index and sorts them, where the sort's own index gives the first page in order
  // (docs/performance.md, "Top-level tasks and the parent index")
  if (filter.excludeSubtasks) clauses.push(sql`+${table.parentTaskId} is null`);
  if (filter.excludeClosed) {
    clauses.push(notInArray(table.status, CLOSED));
  }
  if (filter.onlyClosed) clauses.push(inArray(table.status, CLOSED));

  // one status or any of several
  if (filter.status !== undefined) clauses.push(isOneOf(table.status, filter.status));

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

  if (filter.hasTaskNote !== undefined) {
    const noted = sql`exists (select 1 from ${notes} where ${notes.linkedTaskId} = ${table.id} and ${isNull(notes.archivedAt)})`;
    clauses.push(filter.hasTaskNote ? noted : not(noted));
  }

  if (filter.focus) clauses.push(focusClause(table, filter.focus));

  if (filter.upcoming) {
    // undated tasks fail the comparison, as with dueAfter
    clauses.push(notInArray(table.status, CLOSED), gt(table.dueDate, filter.upcoming.today));
  }

  if (filter.origin !== undefined) {
    // only a synced link makes a task external; a detached one is the user's own again
    const synced = hasLinkInState('task', table.id, LinkState.SYNCED);
    clauses.push(filter.origin === 'external' ? synced : not(synced));
  }
  return clauses;
}

const CLOSED = [TaskStatus.COMPLETED, TaskStatus.CANCELLED];

/**
 * The group of the Focus grouping a task is in (a `FocusBucket`), as SQL: null for a task in none.
 * It is the one place the groups are defined, and it reads the task's own fields only: a subtask
 * is on the Focus page when it belongs there itself, never because its parent does.
 *
 * - Cancelled: none.
 * - Completed: `completed` when it is the period's: due from `from` (the period's first day) to
 *   `until` (its last), with time scheduled within those days, or completed on `from` or later.
 * - Open and due before `today`, no earlier than the first day of the period before: `overdue`.
 * - Open and due from `today` to `until`, or with time scheduled that has not ended and starts
 *   before the day after `until`: `inProgress` or `todo`, by its status.
 */
function focusBucketOf(table: TasksTable, focus: NonNullable<TaskFilterOptions['focus']>): SQL {
  const periodStart = fromDateString(focus.from);
  const dayAfter = fromDateString(addDaysToDateString(focus.until, 1));
  const overdueFrom = periodBefore(focus.from, focus.until);
  const bucket = (name: FocusBucket) => sql`${name}`;
  // time scheduled that starts before the day after the period ends, and ends after `after`
  const scheduled = (after: Date) =>
    sql`exists (select 1 from ${timeBlocks} where ${timeBlocks.taskId} = ${table.id} and ${gt(timeBlocks.endAt, after)} and ${lt(timeBlocks.startAt, dayAfter)})`;
  return sql`(case
    when ${table.status} = ${TaskStatus.CANCELLED} then null
    when ${table.status} = ${TaskStatus.COMPLETED} then
      case when (${table.dueDate} >= ${focus.from} and ${table.dueDate} <= ${focus.until})
        or ${gte(table.completedAt, periodStart)}
        or ${scheduled(periodStart)}
      then ${bucket('completed')} end
    when ${table.dueDate} < ${focus.today} and ${table.dueDate} >= ${overdueFrom}
      then ${bucket('overdue')}
    when (${table.dueDate} >= ${focus.today} and ${table.dueDate} <= ${focus.until})
      or ${scheduled(new Date())}
      then case when ${table.status} = ${TaskStatus.IN_PROGRESS}
        then ${bucket('inProgress')} else ${bucket('todo')} end
  end)`;
}

/** The `focus` filter: the tasks of one Focus group, or without `bucket`, of any of them. */
function focusClause(table: TasksTable, focus: NonNullable<TaskFilterOptions['focus']>): SQL {
  const bucket = focusBucketOf(table, focus);
  return focus.bucket ? sql`${bucket} = ${focus.bucket}` : sql`${bucket} is not null`;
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
