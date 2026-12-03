import { DateTime } from 'luxon';
import { isId, type TaskId, type TimeBlockId } from '@common/ids';
import { CALENDAR_DRAG_MINUTES, type CalendarViewChange } from '@renderer/components';

// What an item moved or resized on the calendar's grid saves (CalendarView's `onEventChange`).
// Events don't move on the grid yet: their input is not editable.

export type GridWrite =
  /** time scheduled for a task, moved or resized */
  | { kind: 'retime'; id: TimeBlockId; startAt: Date; endAt: Date }
  /**
   * a task's chip on the day it is due, dragged onto the hours: an hour scheduled there. Its due
   * date stays as it is, as scheduling never changes it
   */
  | { kind: 'schedule'; taskId: TaskId; startAt: Date; endAt: Date }
  /** a task's chip dragged to another day: its due date, that day's local midnight */
  | { kind: 'due'; taskId: TaskId; dueDate: Date };

/**
 * The write a change on the grid makes, or null for an item the grid doesn't save (the page then
 * puts it back). A `schedule` leaves the chip where it was too: the page puts it back, and the new
 * time is drawn once it is saved.
 */
export function gridWriteOf({ event }: Pick<CalendarViewChange, 'event'>): GridWrite | null {
  if (isId('timeBlock', event.id)) {
    // a stretch of time stays on the hours (`dropOn`), and FullCalendar always gives it an end
    if (event.allDay || !event.end) return null;
    return { kind: 'retime', id: event.id as TimeBlockId, startAt: event.start, endAt: event.end };
  }
  if (isId('task', event.id)) {
    const taskId = event.id as TaskId;
    if (!event.allDay) {
      return {
        kind: 'schedule',
        taskId,
        startAt: event.start,
        endAt: new Date(event.start.getTime() + CALENDAR_DRAG_MINUTES * 60_000),
      };
    }
    return {
      kind: 'due',
      taskId,
      dueDate: DateTime.fromJSDate(event.start).startOf('day').toJSDate(),
    };
  }
  return null;
}
