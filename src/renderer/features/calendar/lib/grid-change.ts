import { DateTime } from 'luxon';
import { isId, type TaskId, type TimeBlockId } from '@common/ids';
import {
  CALENDAR_DRAG_MINUTES,
  type CalendarViewChange,
  type CalendarViewEvent,
} from '@renderer/components';

// What an item moved or resized on the calendar's grid saves (CalendarView's `onEventChange`),
// and what takes it back (the undo stack, ⌘Z). Events don't move on the grid yet: their input is
// not editable.

export type GridWrite =
  /** time scheduled for a task, moved or resized */
  | { kind: 'retime'; id: TimeBlockId; startAt: Date; endAt: Date }
  /**
   * a task's chip on the day it is due, dragged onto the hours: an hour scheduled there. Its due
   * date stays as it is, as scheduling never changes it
   */
  | { kind: 'schedule'; taskId: TaskId; startAt: Date; endAt: Date }
  /** a task's chip dragged to another day: its due date, that day's local midnight */
  | { kind: 'due'; taskId: TaskId; dueDate: Date }
  /** time scheduled from a task's chip, taken back (only ever an undo) */
  | { kind: 'unschedule'; id: TimeBlockId };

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

/**
 * The write that takes `write` back: the time's old start and end, the old due day, or the time a
 * `schedule` created (`created`, its id) removed. `oldEvent` is the item as it was before the drag.
 */
export function undoOf(
  write: GridWrite,
  oldEvent: CalendarViewEvent,
  created?: TimeBlockId,
): GridWrite {
  switch (write.kind) {
    case 'retime':
      return {
        kind: 'retime',
        id: write.id,
        startAt: oldEvent.start,
        endAt: oldEvent.end ?? write.endAt,
      };
    case 'schedule':
      if (!created) throw new Error(`No time was created for ${write.taskId}`);
      return { kind: 'unschedule', id: created };
    case 'due':
      return {
        kind: 'due',
        taskId: write.taskId,
        dueDate: DateTime.fromJSDate(oldEvent.start).startOf('day').toJSDate(),
      };
    case 'unschedule':
      throw new Error('Removing time from the grid is not undone here');
  }
}

/** What the undo stack calls a change on the grid: “Changed the time for “Fix login”” */
export function gridChangeLabel(write: GridWrite, title: string): string {
  switch (write.kind) {
    case 'retime':
      return `Changed the time for “${title}”`;
    case 'schedule':
      return `Scheduled time for “${title}”`;
    case 'due':
      return `Changed the due date of “${title}”`;
    case 'unschedule':
      return `Unscheduled time for “${title}”`;
  }
}
