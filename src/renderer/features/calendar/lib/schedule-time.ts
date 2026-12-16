import { DateTime } from 'luxon';
import type { EventInput } from '@fullcalendar/react';
import type { TaskId } from '@common/ids';
import type { Task } from '@common/types';
import { toTaskInput } from '@renderer/shared/lib/calendar';

// What Schedule time (`ScheduleTimeDialog`) draws, as plain functions.

/**
 * What the week draws, from the calendar's inputs: the events and other tasks' time stay where
 * they are (other tasks' dimmed, `muted`), the task's own times move and resize, and the day the
 * task is due is its chip in the all-day row, which doesn't move either (its due date is changed
 * from the task).
 */
export function scheduleItems(
  inputs: readonly EventInput[],
  taskId: TaskId,
  task: Pick<Task, 'id' | 'title' | 'status' | 'dueDate' | 'external'> | undefined,
): EventInput[] {
  const items = inputs.map((input) => {
    const props = input.extendedProps as { selectionId?: string; kind?: string } | undefined;
    if (props?.selectionId === taskId) return input;
    const muted = props?.kind === 'task';
    return {
      ...input,
      editable: false,
      ...(muted && { extendedProps: { ...input.extendedProps, muted: true } }),
    };
  });
  if (!task?.dueDate) return items;
  const due = toTaskInput({ ...task, dueDate: task.dueDate });
  return [{ ...due, editable: false }, ...items];
}

/** "Today", "Tomorrow", else "Wed 24" in this month and "Jul 2" in another */
export function shortDay(date: Date, now: Date): string {
  const day = DateTime.fromJSDate(date).startOf('day');
  const today = DateTime.fromJSDate(now).startOf('day');
  const days = Math.round(day.diff(today, 'days').days);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return day.hasSame(today, 'month') ? day.toFormat('ccc d') : day.toFormat('LLL d');
}
