import { DateTime } from 'luxon';
import { fromDateString } from '@common/dates';
import { TaskPriority, type TaskListItem } from '@common/types';
import { PRIORITY_LABELS } from '@renderer/components';
import type { DayRange } from './range';

/** How far ahead a task's due date puts it among the tasks to schedule. */
const DUE_WITHIN_DAYS = 7;

/**
 * The due date before which an open task is one to schedule: a week from today, or the end of the
 * days the grid shows when that is later (planning next week lists what is due in it).
 */
export function dueBeforeToSchedule(today: Date, shown: DayRange): Date {
  const week = DateTime.fromJSDate(today).startOf('day').plus({ days: DUE_WITHIN_DAYS }).toJSDate();
  return shown.end > week ? shown.end : week;
}

/**
 * The tasks to schedule, in the order they are listed: those due (overdue first, as they are read),
 * then the ones in progress that are not among them.
 */
export function tasksToSchedule(
  due: readonly TaskListItem[],
  inProgress: readonly TaskListItem[],
): TaskListItem[] {
  const listed = new Set(due.map((task) => task.id));
  return [...due, ...inProgress.filter((task) => !listed.has(task.id))];
}

/** A group of "To schedule", by when its tasks are due. */
/** How "To schedule" groups its tasks: by when they're due, their project or their priority. */
export type ToScheduleGrouping = 'due' | 'project' | 'priority';

/** One task as "To schedule" lists it: when it's due as its row shows it, and in which colour. */
export interface ToScheduleRow {
  task: TaskListItem;
  /** "Jun 18", "Today", "Thu", "Jul 2", or '' with no due date */
  due: string;
  /** overdue in red, today in the today colour, as every due date takes its tone */
  tone?: 'overdue' | 'today';
}

export interface ToScheduleGroup {
  /** what tells the group apart: "overdue", a project's id, a priority */
  key: string;
  /** its heading: "Overdue", a project's title, "High" */
  title: string;
  /** Overdue's heading is drawn in the overdue red */
  tone?: 'overdue';
  tasks: ToScheduleRow[];
}

type DueGroup = 'Overdue' | 'Today' | 'This week' | 'Later' | 'No date';
const DUE_GROUPS: readonly DueGroup[] = ['Overdue', 'Today', 'This week', 'Later', 'No date'];

/** A task's row, and the due group it falls in. */
function rowOf(task: TaskListItem, start: DateTime): ToScheduleRow & { group: DueGroup } {
  if (!task.dueDate) return { task, due: '', group: 'No date' };
  const due = DateTime.fromJSDate(fromDateString(task.dueDate));
  const days = Math.round(due.diff(start, 'days').days);
  if (days < 0) return { task, due: due.toFormat('LLL d'), tone: 'overdue', group: 'Overdue' };
  if (days === 0) return { task, due: 'Today', tone: 'today', group: 'Today' };
  if (days < DUE_WITHIN_DAYS) return { task, due: due.toFormat('ccc'), group: 'This week' };
  return { task, due: due.toFormat('LLL d'), group: 'Later' };
}

// soonest due first, those with no date last; otherwise as given
function byDue(a: ToScheduleRow, b: ToScheduleRow): number {
  const at = a.task.dueDate ?? '9999-12-31';
  const bt = b.task.dueDate ?? '9999-12-31';
  return at < bt ? -1 : at > bt ? 1 : 0;
}

const PRIORITY_ORDER = [
  TaskPriority.HIGH,
  TaskPriority.MEDIUM,
  TaskPriority.LOW,
  TaskPriority.NONE,
] as const;

/**
 * The tasks to schedule in groups, each row with its due date as it shows it ("Jun 18", "Today",
 * "Thu", "Jul 2", or nothing) and its tone. Groups with no tasks are left out.
 *
 * - `due` (the default): Overdue, Today, This week (the next six days), Later (due after that,
 *   while a later week is shown) and No date, each in the order given.
 * - `project`: a group per project, by title, then No project; each soonest due first.
 * - `priority`: High, Medium, Low, then No priority (a synced task's); each soonest due first.
 */
export function toScheduleGroups(
  tasks: readonly TaskListItem[],
  today: Date,
  by: ToScheduleGrouping = 'due',
): ToScheduleGroup[] {
  const start = DateTime.fromJSDate(today).startOf('day');
  const rows = tasks.map((task) => rowOf(task, start));
  const strip = ({ task, due, tone }: ToScheduleRow): ToScheduleRow => ({ task, due, tone });
  if (by === 'due') {
    return DUE_GROUPS.map((title) => ({
      key: title,
      title,
      tone: title === 'Overdue' ? ('overdue' as const) : undefined,
      tasks: rows.filter((row) => row.group === title).map(strip),
    })).filter((group) => group.tasks.length > 0);
  }
  if (by === 'priority') {
    return PRIORITY_ORDER.map((priority) => ({
      key: String(priority),
      title: priority === TaskPriority.NONE ? 'No priority' : PRIORITY_LABELS[priority],
      tasks: rows
        .filter((row) => row.task.priority === priority)
        .map(strip)
        .sort(byDue),
    })).filter((group) => group.tasks.length > 0);
  }
  const projects = new Map<string, ToScheduleGroup>();
  for (const row of rows) {
    const key = row.task.project?.id ?? 'none';
    const group = projects.get(key) ?? {
      key,
      title: row.task.project?.title ?? 'No project',
      tasks: [],
    };
    group.tasks.push(strip(row));
    projects.set(key, group);
  }
  return [...projects.values()]
    .map((group) => ({ ...group, tasks: group.tasks.sort(byDue) }))
    .sort((a, b) =>
      a.key === 'none' ? 1 : b.key === 'none' ? -1 : a.title.localeCompare(b.title),
    );
}

/** `start` and `end` moved to `day`, each keeping its time of day. */
export function onDay(day: Date, start: Date, end: Date): { start: Date; end: Date } {
  const days = Math.round(
    DateTime.fromJSDate(day).startOf('day').diff(DateTime.fromJSDate(start).startOf('day'), 'days')
      .days,
  );
  const move = (date: Date) => DateTime.fromJSDate(date).plus({ days }).toJSDate();
  return { start: move(start), end: move(end) };
}
