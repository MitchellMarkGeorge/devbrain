import { occurrencesBetween } from '@common/recurrence';
import {
  EventKind,
  EventResponse,
  reminderLeadMinutes,
  TaskStatus,
  type Event,
} from '@common/types';
import { listCalendars } from '../calendars';
import { listEventsForCalendar } from '../events';
import type { WorkspaceScope } from '../scope';
import { getSetting } from '../settings';
import type { Db } from '../shared/db';
import { listTimeBlocksBetween } from '../time-blocks';
import { dueReminders, MINUTE_MS, withCheckAt } from './due';
import type { ReminderCheck, ReminderItem, ReminderMemory } from './types';

// what a check reads: the database, the time, and the app's reminder settings
export type ReminderRead = Pick<WorkspaceScope, 'db' | 'now' | 'app'>;

/**
 * One check of what is about to start on the workspace's calendar: the reminders due now that the
 * checks before it (`memory`) did not send, and the memory to give the next check. It writes
 * nothing; whoever calls it shows the reminders (main, each minute and on waking from sleep).
 *
 * It looks at everything starting from the previous check up to the lead time from now, rather
 * than at one minute, so a check that runs late misses nothing: each item is reminded of the lead
 * time before it starts, and again as it starts. What started while no check ran (the computer
 * slept) and hasn't ended is reminded of as started.
 *
 * While reminders are off it finds nothing, and still moves the previous check's time on, so
 * turning them on reminds of nothing past.
 */
export function checkReminders(ws: ReminderRead, memory: ReminderMemory): ReminderCheck {
  const now = ws.now();
  const { enabled, before } = getSetting(ws.app, 'settings.reminders');
  if (!enabled) return { reminders: [], memory: withCheckAt(memory, now) };
  // the end is exclusive: one millisecond more takes in an item starting exactly the lead time away
  const end = new Date(now.getTime() + reminderLeadMinutes(before) * MINUTE_MS + 1);
  return dueReminders(listStartingBetween(ws.db, memory.previousCheckAt, end), memory, now);
}

/**
 * What starts in [start, end) that a reminder can be for, in no order: the meetings on DevBrain's
 * own calendars and the time scheduled for tasks. Only what DevBrain alone knows of: a synced
 * calendar's events have their provider's reminders.
 */
export function listStartingBetween(db: Db, start: Date, end: Date): ReminderItem[] {
  return [
    ...meetingsStartingBetween(db, start, end),
    ...scheduledTimeStartingBetween(db, start, end),
  ];
}

const instanceKeyOf = (id: string, start: Date) => `${id}:${start.getTime()}`;

// The meetings on DevBrain's own calendars, counted as Home counts them: each visible calendar's
// events (a series expanded into its meetings, a cancelled one left out), without all-day events,
// out-of-office and focus time, or invitations declined. A synced calendar's events are left out:
// its provider (Google Calendar) reminds of them itself, and a second reminder is noise.
function meetingsStartingBetween(db: Db, start: Date, end: Date): ReminderItem[] {
  const localCalendarIds = listCalendars(db)
    .filter((calendar) => calendar.sourceId === null)
    .map((calendar) => calendar.id);
  if (localCalendarIds.length === 0) return [];
  return (
    listEventsForCalendar(db, start, end, { calendarIds: localCalendarIds })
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
}

function isMeeting(event: Event): boolean {
  return (
    !event.allDay && event.kind === EventKind.DEFAULT && event.response !== EventResponse.DECLINED
  );
}

// Time scheduled for tasks still to do: a completed or cancelled task's time is no longer coming
// up, and a task in the trash has none (listTimeBlocksBetween leaves its blocks out).
function scheduledTimeStartingBetween(db: Db, start: Date, end: Date): ReminderItem[] {
  return (
    listTimeBlocksBetween(db, start, end)
      // listTimeBlocksBetween also gives time that started earlier and is still going on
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
}

const isStillToDo = (status: TaskStatus) =>
  status !== TaskStatus.COMPLETED && status !== TaskStatus.CANCELLED;
