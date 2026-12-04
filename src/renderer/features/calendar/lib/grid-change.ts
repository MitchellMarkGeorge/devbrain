import type { EventInput } from '@fullcalendar/react';
import { DateTime } from 'luxon';
import { isId, type TaskId, type TimeBlockId } from '@common/ids';
import type { Event, OriginalStart } from '@common/types';
import { dateParam } from '@renderer/shared/lib/calendar';
import {
  CALENDAR_DRAG_MINUTES,
  type CalendarViewChange,
  type CalendarViewEvent,
} from '@renderer/components';
import { planEdit, type EditCall, type EventPatch, type OccurrenceScope } from './occurrence';

// What an item moved or resized on the calendar's grid saves (CalendarView's `onEventChange`),
// and what takes it back (the undo stack, ⌘Z): time scheduled for a task and a task's due date
// here, an event through the event sheet's edit (`useMoveEvent`) with the timing below.

export type GridWrite =
  /** time scheduled for a task, moved or resized */
  | { kind: 'retime'; id: TimeBlockId; startAt: Date; endAt: Date }
  /**
   * a task's chip on the day it is due, dragged onto the hours: an hour scheduled there. Its due
   * date stays as it is, as scheduling never changes it
   */
  | { kind: 'schedule'; taskId: TaskId; startAt: Date; endAt: Date }
  /** a task's chip dragged to another day: its due date, that day (YYYY-MM-DD) */
  | { kind: 'due'; taskId: TaskId; dueDate: string }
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
      dueDate: dateParam(event.start),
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
        dueDate: dateParam(oldEvent.start),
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

/**
 * An event's timing as drawn, as the edit that puts it there: a timed one's start and end, an
 * all-day one's dates (the end exclusive). It stays timed or all-day: the grid lets neither cross.
 */
export function eventTiming(item: Pick<CalendarViewEvent, 'start' | 'end' | 'allDay'>): EventPatch {
  if (item.allDay) {
    const end = item.end ?? DateTime.fromJSDate(item.start).plus({ days: 1 }).toJSDate();
    return { startDate: dateParam(item.start), endDate: dateParam(end) };
  }
  return { startAt: item.start, endAt: item.end ?? new Date(item.start.getTime() + 60 * 60_000) };
}

/**
 * The edit that takes an event's move back, with the same scope: the event as saved (`saved`: the
 * one-off, the occurrence's own row for "This event", the series for "All events") dragged back
 * from where it went (`movedTo`, the occurrence's new original start: a day when all-day) to its
 * timing before (`before`).
 * "All events" moves the series back by as much, and its weekdays with it.
 */
export function undoEventMove(
  saved: Event,
  scope: OccurrenceScope,
  movedTo: OriginalStart,
  before: EventPatch,
): EditCall {
  if (scope === 'all' && saved.recurrenceRule) {
    return planEdit({ event: saved, occurrenceStart: movedTo }, 'all', before, saved);
  }
  return planEdit({ event: saved }, scope, before);
}

/**
 * A change made on the grid whose save is not yet in the rows read: from the drop, through a
 * series' question ("This event" or "All events"), until the rows read after the save are drawn.
 * The grid draws its item where it was let go meanwhile (`withPendingChanges`), so rows read again
 * in that time (another change, a sync) can't put it back where it was.
 */
export interface PendingChange {
  /** the item dragged: its id, or for a series' occurrence the series' */
  id: string;
  /** for a series' occurrence, where it was drawn before the drag */
  from?: Date;
  start: Date;
  end: Date | null;
  allDay: boolean;
}

/** A change on the grid, as what is pending of it: the item, and where it was let go. */
export function pendingChangeOf({
  event,
  oldEvent,
}: Pick<CalendarViewChange, 'event' | 'oldEvent'>): PendingChange {
  const change: PendingChange = {
    id: event.id,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
  };
  if (oldEvent.props.occurrenceOf) change.from = oldEvent.start;
  return change;
}

/**
 * The grid's items with those of the pending changes drawn where they were let go, and every other
 * item as it is (the same objects, and the same array when no pending change's item is among
 * them: once its save is read, an occurrence moved has another start or a row of its own, and a
 * task's chip dragged onto the hours is off its day).
 */
export function withPendingChanges(
  items: EventInput[],
  pending: readonly PendingChange[],
): EventInput[] {
  if (pending.length === 0) return items;
  let changed = false;
  const drawn = items.map((item) => {
    const id =
      (item.extendedProps as { occurrenceOf?: string } | undefined)?.occurrenceOf ?? item.id;
    // the last change to an item is where it is
    const change = pending.filter((one) => one.id === id && isItemOf(item, one)).at(-1);
    if (!change) return item;
    changed = true;
    // an all-day item's start and end are days as text (`toEventInputs`), a timed one's instants
    const at = (date: Date) => (change.allDay ? dateParam(date) : date);
    const moved: EventInput = { ...item, allDay: change.allDay, start: at(change.start) };
    if (change.end) moved.end = at(change.end);
    else delete moved.end;
    return moved;
  });
  return changed ? drawn : items;
}

// whether the item is the change's: any with its id, or of a series the occurrence that was dragged
function isItemOf(item: EventInput, change: PendingChange): boolean {
  if (change.from === undefined) return true;
  return item.start instanceof Date
    ? item.start.getTime() === change.from.getTime()
    : item.start === dateParam(change.from);
}
