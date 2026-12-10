import { DateTime } from 'luxon';
import { fromDateString } from '@common/dates';
import type { TaskListItem } from '@common/types';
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
export interface ToScheduleGroup {
  title: 'Overdue' | 'Today' | 'This week' | 'Later' | 'No date';
  tasks: { task: TaskListItem; due: string }[];
}

/**
 * The tasks to schedule by when they're due: Overdue, Today, This week (the next six days), Later
 * (due after that, while a later week is shown) and No date, each in the order given, and each
 * with its due date as its row shows it ("Jun 18", "Today", "Thu", "Jul 2", or nothing). Groups
 * with no tasks are left out.
 */
export function toScheduleGroups(tasks: readonly TaskListItem[], today: Date): ToScheduleGroup[] {
  const start = DateTime.fromJSDate(today).startOf('day');
  const groups: ToScheduleGroup[] = [
    { title: 'Overdue', tasks: [] },
    { title: 'Today', tasks: [] },
    { title: 'This week', tasks: [] },
    { title: 'Later', tasks: [] },
    { title: 'No date', tasks: [] },
  ];
  const [overdue, dueToday, week, later, none] = groups;
  for (const task of tasks) {
    if (!task.dueDate) {
      none.tasks.push({ task, due: '' });
      continue;
    }
    const due = DateTime.fromJSDate(fromDateString(task.dueDate));
    const days = Math.round(due.diff(start, 'days').days);
    if (days < 0) overdue.tasks.push({ task, due: due.toFormat('LLL d') });
    else if (days === 0) dueToday.tasks.push({ task, due: 'Today' });
    else if (days < DUE_WITHIN_DAYS) week.tasks.push({ task, due: due.toFormat('ccc') });
    else later.tasks.push({ task, due: due.toFormat('LLL d') });
  }
  return groups.filter((group) => group.tasks.length > 0);
}

/** The tasks whose title (or provider key, "ENG-131") has `query` in it, any case. */
export function matchingTasks(tasks: readonly TaskListItem[], query: string): TaskListItem[] {
  const words = query.trim().toLowerCase();
  if (!words) return [...tasks];
  return tasks.filter(
    (task) =>
      task.title.toLowerCase().includes(words) ||
      (task.external?.key?.toLowerCase().includes(words) ?? false),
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
