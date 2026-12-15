import { DateTime } from 'luxon';
import type { EventInput } from '@fullcalendar/react';
import type { TaskId, TimeBlockId } from '@common/ids';
import { fromDateString } from '@common/dates';
import type { DateString, Task, TimeBlock } from '@common/types';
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

/**
 * The free hours offered, as the week draws them: each a `suggested` item (a dashed outline with
 * a "+"), which doesn't move and takes a click or ↵. Its id names its day.
 */
export function suggestedInputs(free: readonly (Stretch & { day: string })[]): EventInput[] {
  return free.map((hour) => ({
    id: suggestionId(hour.day),
    title: 'Add time',
    start: hour.start,
    end: hour.end,
    editable: false,
    interactive: true,
    extendedProps: { suggested: true },
  }));
}
export const suggestionId = (day: string) => `suggested-${day}`;

/** A stretch of time: what is taken, or an hour offered. */
export interface Stretch {
  start: Date;
  end: Date;
}

/** The hours free time is looked for in: 9 AM to 6 PM, on the quarter hour, an hour long. */
export const FREE_TIME = { from: 9, to: 18, minutes: 60, step: 15 } as const;

/**
 * The first free hour on `day` from `after` (rounded up to the quarter hour), between 9 AM and
 * 6 PM, clear of everything in `busy`; null when the day has none left. What "Add time" offers.
 */
export function freeHour(day: Date, after: Date, busy: readonly Stretch[]): Stretch | null {
  const open = DateTime.fromJSDate(day).startOf('day').set({ hour: FREE_TIME.from });
  const close = open.set({ hour: FREE_TIME.to });
  let start = DateTime.max(open, DateTime.fromJSDate(after)).startOf('minute');
  const over = start.minute % FREE_TIME.step;
  if (over) start = start.plus({ minutes: FREE_TIME.step - over });
  while (start.plus({ minutes: FREE_TIME.minutes }) <= close) {
    const end = start.plus({ minutes: FREE_TIME.minutes });
    const clash = busy.find((item) => item.start < end.toJSDate() && item.end > start.toJSDate());
    if (!clash) return { start: start.toJSDate(), end: end.toJSDate() };
    // past what's in the way, on the quarter hour
    let next = DateTime.fromJSDate(clash.end).startOf('minute');
    const late = next.minute % FREE_TIME.step;
    if (late) next = next.plus({ minutes: FREE_TIME.step - late });
    start = DateTime.max(next, start.plus({ minutes: FREE_TIME.step }));
  }
  return null;
}

/**
 * What the grid's inputs take up: every timed item but a declined event, as stretches. All-day
 * items (a day out, what's due) don't fill the hours.
 */
export function busyStretches(inputs: readonly EventInput[]): Stretch[] {
  return inputs.flatMap((input) => {
    const props = input.extendedProps as { declined?: boolean } | undefined;
    if (input.allDay || props?.declined) return [];
    if (!(input.start instanceof Date) || !(input.end instanceof Date)) return [];
    return [{ start: input.start, end: input.end }];
  });
}

/**
 * The day Schedule on a task's calendar card opens its week on, the week the calendar shows: the
 * time clicked's, else its due day's (its chip was clicked there), else the next time's.
 */
export function scheduleWeekOf(
  blocks: readonly Pick<TimeBlock, 'id' | 'startAt'>[],
  clicked: TimeBlockId | undefined,
  dueDate: DateString | null,
  coming: readonly Pick<TimeBlock, 'startAt'>[],
): Date | undefined {
  const time = clicked && blocks.find((each) => each.id === clicked);
  if (time) return time.startAt;
  if (dueDate) return fromDateString(dueDate);
  return coming[0]?.startAt;
}
