import { DateTime } from 'luxon';
import { fromDateString } from '@common/dates';
import type { TaskId } from '@common/ids';
import type { DateString, TaskListItem, TimeBlock } from '@common/types';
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

/** What a task to schedule is waiting on: "Was due Fri, Jun 19", "Due today", "No due date". */
export function dueDetail(
  dueDate: DateString | null,
  today: Date,
): { text: string; overdue: boolean } {
  if (!dueDate) return { text: 'No due date', overdue: false };
  const due = DateTime.fromJSDate(fromDateString(dueDate));
  const days = Math.round(due.diff(DateTime.fromJSDate(today).startOf('day'), 'days').days);
  if (days < 0) return { text: `Was due ${due.toFormat('ccc, LLL d')}`, overdue: true };
  if (days === 0) return { text: 'Due today', overdue: false };
  if (days === 1) return { text: 'Due tomorrow', overdue: false };
  return { text: `Due ${due.toFormat('ccc, LLL d')}`, overdue: false };
}

/** A task with time on the days shown: its stretch coming soonest, and how many others it has there. */
export interface ScheduledTask {
  task: TimeBlock['task'];
  /** the stretch running or coming soonest, else the last one that has passed */
  next: TimeBlock;
  /** its other stretches on the days shown */
  more: number;
}

/** The tasks with time among `blocks` (the days shown), each once, by the stretch it is listed with. */
export function scheduledTasks(blocks: readonly TimeBlock[], now: Date): ScheduledTask[] {
  const byTask = new Map<TaskId, TimeBlock[]>();
  for (const block of blocks) {
    const own = byTask.get(block.taskId);
    if (own) own.push(block);
    else byTask.set(block.taskId, [block]);
  }
  return [...byTask.values()]
    .map((own): ScheduledTask => {
      const byStart = [...own].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
      const next = byStart.find((block) => block.endAt > now) ?? byStart[byStart.length - 1];
      return { task: next.task, next, more: own.length - 1 };
    })
    .sort((a, b) => a.next.startAt.getTime() - b.next.startAt.getTime());
}

/** The day of a stretch, beside today: "Today", "Tomorrow", else "Thu" within a week, else "Thu, Jul 2". */
export function scheduledDay(start: Date, today: Date): string {
  const day = DateTime.fromJSDate(start).startOf('day');
  const days = Math.round(day.diff(DateTime.fromJSDate(today).startOf('day'), 'days').days);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return day.toFormat(Math.abs(days) < 7 ? 'ccc' : 'ccc, LLL d');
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
