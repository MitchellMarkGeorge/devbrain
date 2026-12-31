import type { ReminderItem } from './sources';

/**
 * Which reminder of an item is sent:
 * - `upcoming`: before it starts, `leadMinutes` ahead (or less, for an item first seen later, as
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

// The reminders one check found due, in the order their items start; never empty. Sent on the
// workspace's changes for the app to show; it changes no rows.
export type ReminderChange = { type: 'due'; reminders: Reminder[] };
