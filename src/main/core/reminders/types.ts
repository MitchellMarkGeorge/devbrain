import type { EventId, TimeBlockId } from '@common/ids';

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

/**
 * Which reminder of an item is sent:
 * - `upcoming`: before it starts, the lead time ahead (or less, for an item first seen later, as
 *   when the workspace opens);
 * - `startingNow`: as it starts;
 * - `alreadyStarted`: it started while no check could run (the computer slept) and hasn't ended.
 *
 * An item that ended while no check could run gets none: it is too late to be of use.
 */
export type ReminderTiming = 'upcoming' | 'startingNow' | 'alreadyStarted';

export interface Reminder {
  item: ReminderItem;
  timing: ReminderTiming;
}

/**
 * What the checks of one open workspace remember from one to the next, so that nothing is reminded
 * of twice. A plain value, kept in memory by whoever runs the checks (main, runtime/reminders.ts)
 * and never stored: reopening the workspace can repeat a reminder of something about to start.
 */
export interface ReminderMemory {
  // when the previous check ran; the next one looks at what starts from then on
  previousCheckAt: Date;
  // each reminder sent, by its key, with its item's start, to forget it a day after that
  sentStarts: ReadonlyMap<string, number>;
}

/** What one check found: the reminders due, in the order their items start, and what to remember. */
export interface ReminderCheck {
  reminders: Reminder[];
  memory: ReminderMemory;
}
