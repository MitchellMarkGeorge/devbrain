import type { EventId, TimeBlockId } from '@common/ids';
import { occurrencesBetween } from '@common/recurrence';
import { EventKind, EventResponse, TaskStatus, type Event } from '@common/types';
import { listEventsForCalendar } from '../events';
import type { Db } from '../shared/db';
import { listTimeBlocksBetween } from '../time-blocks';

/** Something on the calendar a reminder can be for: one meeting, or one stretch of scheduled time. */
export interface ReminderItem {
  // The item's id and start together (`evt_1:1764666000000`), which tell its reminders apart from
  // another's: a moved item has a new one, so it is reminded again at its new time
  instanceKey: string;
  kind: 'event' | 'scheduledTask';
  // the id its sheet opens: the event (the series, for a meeting of one) or the time block
  id: EventId | TimeBlockId;
  title: string;
  startAt: Date;
  endAt: Date;
  // for a meeting of a series: its start in the series, which the sheet shows; null otherwise
  originalStart: Date | null;
}

/** Where reminders come from: the calendar's meetings, and time scheduled for tasks. */
export interface ReminderSource {
  // the items starting in [start, end), in any order
  startingBetween(start: Date, end: Date): ReminderItem[];
}

const instanceKeyOf = (id: string, start: Date) => `${id}:${start.getTime()}`;

/**
 * The meetings on the calendar, as Home counts them: each visible calendar's events (a series
 * expanded into its meetings, a cancelled one left out), without all-day events, out-of-office and
 * focus time, or invitations declined.
 */
export function meetingReminderSource(db: Db): ReminderSource {
  return {
    startingBetween(start, end) {
      const events = listEventsForCalendar(db, start, end);
      return (
        events
          .filter(isMeeting)
          // a series becomes each of its meetings; a one-off event is its own one
          .flatMap((event) => occurrencesBetween(event, start, end))
          // occurrencesBetween also gives meetings that started earlier and are still on
          .filter((meeting) => meeting.start >= start && meeting.start < end)
          .map(
            (meeting): ReminderItem => ({
              instanceKey: instanceKeyOf(meeting.event.id, meeting.start),
              kind: 'event',
              id: meeting.event.id,
              title: meeting.event.title,
              startAt: meeting.start,
              endAt: meeting.end,
              originalStart: meeting.event.recurrenceRule ? meeting.start : null,
            }),
          )
      );
    },
  };
}

function isMeeting(event: Event): boolean {
  return (
    !event.allDay && event.kind === EventKind.DEFAULT && event.response !== EventResponse.DECLINED
  );
}

/**
 * Time scheduled for tasks still to do: a completed or cancelled task's time is no longer coming
 * up, and a task in the trash has none (listTimeBlocksBetween leaves its blocks out).
 */
export function scheduledTimeReminderSource(db: Db): ReminderSource {
  return {
    startingBetween(start, end) {
      return (
        listTimeBlocksBetween(db, start, end)
          // listBetween also gives time that started earlier and is still going on
          .filter((block) => block.startAt >= start && isStillToDo(block.task.status))
          .map(
            (block): ReminderItem => ({
              instanceKey: instanceKeyOf(block.id, block.startAt),
              kind: 'scheduledTask',
              id: block.id,
              title: block.task.title,
              startAt: block.startAt,
              endAt: block.endAt,
              originalStart: null,
            }),
          )
      );
    },
  };
}

const isStillToDo = (status: TaskStatus) =>
  status !== TaskStatus.COMPLETED && status !== TaskStatus.CANCELLED;
