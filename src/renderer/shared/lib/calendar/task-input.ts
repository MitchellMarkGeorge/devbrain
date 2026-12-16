import type { EventInput } from '@fullcalendar/react';
import type { TaskListItem } from '@common/types';
import type { CalendarViewEventProps } from '@renderer/components/calendar/CalendarView';
import { isSynced } from '@renderer/components/types';

// Tasks as FullCalendar event input: a task with a due date is drawn on that day, as an all-day
// item with its status icon and no calendar colour (docs/calendar/fullcalendar-adapter.md).

/**
/**
 * A task due on a day, as FullCalendar input: an all-day item on its due date (a day, as
 * YYYY-MM-DD, which FullCalendar reads as that local day), its id the task's (`tsk_…`, which is how
 * a click tells it from an event). Where the grid moves items, it is dragged to another day (its
 * due date) or onto the hours (time scheduled there); a synced task's due date is its provider's,
 * so it only goes onto the hours. It is a day, never resized.
 */
export function toTaskInput(
  task: Pick<TaskListItem, 'id' | 'title' | 'status'> & {
    dueDate: string;
    external?: TaskListItem['external'];
  },
): EventInput {
  const props: CalendarViewEventProps = {
    kind: 'task',
    status: task.status,
    dropOn: isSynced(task) ? 'times' : 'both',
  };
  return {
    id: task.id,
    title: task.title,
    allDay: true,
    start: task.dueDate,
    durationEditable: false,
    extendedProps: props,
  };
}

/** The tasks as FullCalendar input, one for each that has a due date. */
export function toTaskInputs(tasks: readonly TaskListItem[]): EventInput[] {
  return tasks
    .filter((task): task is TaskListItem & { dueDate: string } => task.dueDate !== null)
    .map(toTaskInput);
}
