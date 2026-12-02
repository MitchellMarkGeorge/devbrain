import type { EventId, TimeBlockId } from '@common/ids';
import { occurrencesBetween } from '@common/recurrence';
import { EventKind, EventResponse, TaskStatus, type Event } from '@common/types';
import type { EventService } from '../events/service';
import type { TimeBlockService } from '../time-blocks/service';

/** Something on the calendar a reminder can be for: one meeting, or one stretch of scheduled time. */
export interface ReminderItem {
  // the item and its start: a moved item is reminded again at its new time
  key: string;
  kind: 'event' | 'scheduledTask';
  // what its sheet opens: the event (a series, for one of its meetings) or the time block
  id: EventId | TimeBlockId;
  title: string;
  startAt: Date;
  endAt: Date;
  // for a meeting of a series: its start in the series, which the sheet shows; null otherwise
  originalStart: Date | null;
}

/** Where reminders come from: the calendar's events, and time scheduled for tasks. */
export interface ReminderSource {
  // what starts in [from, to), in any order
  startingBetween(from: Date, to: Date): Promise<ReminderItem[]>;
}

const itemKey = (id: string, start: Date) => `${id}:${start.getTime()}`;

/**
 * The meetings on the calendar, as Home counts them: each visible calendar's events (a series
 * expanded into its meetings, a cancelled one left out), without all-day events, out-of-office and
 * focus time, or invitations declined.
 */
export function eventReminders(events: Pick<EventService, 'listForCalendar'>): ReminderSource {
  return {
    async startingBetween(from, to) {
      const rows = await events.listForCalendar(from, to);
      return rows
        .filter(isMeeting)
        .flatMap((event) => occurrencesBetween(event, from, to))
        .filter(({ start }) => start >= from && start < to)
        .map(({ event, start, end }) => ({
          key: itemKey(event.id, start),
          kind: 'event',
          id: event.id,
          title: event.title,
          startAt: start,
          endAt: end,
          originalStart: event.recurrenceRule ? start : null,
        }));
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
 * up, and a task in the trash has none (TimeBlockService leaves its blocks out).
 */
export function scheduledTaskReminders(
  blocks: Pick<TimeBlockService, 'listBetween'>,
): ReminderSource {
  return {
    async startingBetween(from, to) {
      return blocks
        .listBetween(from, to)
        .filter(
          (block) =>
            block.startAt >= from &&
            block.task.status !== TaskStatus.COMPLETED &&
            block.task.status !== TaskStatus.CANCELLED,
        )
        .map((block) => ({
          key: itemKey(block.id, block.startAt),
          kind: 'scheduledTask',
          id: block.id,
          title: block.task.title,
          startAt: block.startAt,
          endAt: block.endAt,
          originalStart: null,
        }));
    },
  };
}
