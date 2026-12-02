import type { EventInput } from '@fullcalendar/react';
import type { TaskId } from '@common/ids';
import type { TimeBlock } from '@common/types';
import type { CalendarViewEventProps } from '@renderer/components/calendar/CalendarView';

// Time scheduled for tasks as FullCalendar event input: each stretch is drawn on the time grid
// with its task's title and status icon and no calendar colour; the task is then left off the day
// it is due in that view (docs/calendar/fullcalendar-adapter.md).

/** What `toTimeBlockInput` puts in `extendedProps`: CalendarView's hints, and the task a click opens. */
export interface TimeBlockInputProps extends CalendarViewEventProps {
  taskId: TaskId;
}

/**
 * One stretch of time scheduled for a task, as FullCalendar input: a timed item from its start to
 * its end, titled as its task is now. Its id is its own (`tbk_…`): a task may have several, and
 * its item on the day it is due has the task's id. `selectionId` is the task's, so every stretch
 * of the task whose sheet is open is shown selected. Never editable.
 */
export function toTimeBlockInput(block: TimeBlock): EventInput {
  const props: TimeBlockInputProps = {
    kind: 'task',
    status: block.task.status,
    taskId: block.taskId,
    selectionId: block.taskId,
  };
  return {
    id: block.id,
    title: block.task.title,
    allDay: false,
    start: block.startAt,
    end: block.endAt,
    editable: false,
    extendedProps: props,
  };
}
