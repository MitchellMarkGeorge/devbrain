import type {
  Reminder,
  ReminderCheck,
  ReminderItem,
  ReminderMemory,
  ReminderTiming,
} from './types';

// Which reminders are due, worked out from what a check read and what the checks before it sent.
// Pure: the time and the memory come in, and the memory to keep goes out.

export const MINUTE_MS = 60 * 1000;
// How long after its start an item still counts as starting now: one minute's check to the next,
// and the moment into the minute a check runs. Later than that, the computer slept through its
// start, and it has already started.
const STARTING_NOW_WINDOW_MS = MINUTE_MS + 1000;
// How long a sent reminder is remembered after its item's start, so it is never sent again
const REMEMBER_SENT_FOR_MS = 24 * 60 * MINUTE_MS;

// An item gets at most two reminders: one before it starts, and one as it starts (or after, when
// the computer slept through its start). Which of the two a reminder is decides if it was sent.
type ReminderSlot = 'beforeStart' | 'atStart';

const slotOf = (timing: ReminderTiming): ReminderSlot =>
  timing === 'upcoming' ? 'beforeStart' : 'atStart';

const sentKey = (item: ReminderItem, slot: ReminderSlot) => `${slot}:${item.instanceKey}`;

/** The memory of checks that start at `now`: nothing sent, and nothing before `now` looked at. */
export function newReminderMemory(now: Date): ReminderMemory {
  return { previousCheckAt: now, sentStarts: new Map() };
}

/** The memory after a check at `now` that sent nothing: reminders were off. */
export function withCheckAt(memory: ReminderMemory, now: Date): ReminderMemory {
  return { previousCheckAt: now, sentStarts: forgetOld(memory.sentStarts, now) };
}

/**
 * The reminders of `items` due at `now` that were not sent yet, in the order the items start, and
 * the memory with them added. `items` is what starts from the previous check up to the lead time
 * from `now`: an item still to start is reminded of as upcoming, one that has started as starting
 * now or already started, and one that has ended not at all.
 */
export function dueReminders(
  items: readonly ReminderItem[],
  memory: ReminderMemory,
  now: Date,
): ReminderCheck {
  const sentStarts = forgetOld(memory.sentStarts, now);
  const reminders: Reminder[] = [];
  for (const item of [...items].sort(byStartTime)) {
    const timing = reminderTimingAt(item, now.getTime());
    if (timing === null || sentStarts.has(sentKey(item, slotOf(timing)))) continue;
    sentStarts.set(sentKey(item, slotOf(timing)), item.startAt.getTime());
    // a reminder at its start makes the one before it moot, should a later check still find it
    sentStarts.set(sentKey(item, 'beforeStart'), item.startAt.getTime());
    reminders.push({ item, timing });
  }
  return { reminders, memory: { previousCheckAt: now, sentStarts } };
}

// a copy without the reminders of items that started more than a day before `now`
function forgetOld(sentStarts: ReadonlyMap<string, number>, now: Date): Map<string, number> {
  const oldest = now.getTime() - REMEMBER_SENT_FOR_MS;
  return new Map([...sentStarts].filter(([, start]) => start >= oldest));
}

// which reminder an item is due at `now`, or null when it has ended
function reminderTimingAt(item: ReminderItem, now: number): ReminderTiming | null {
  const start = item.startAt.getTime();
  if (start > now) return 'upcoming';
  if (item.endAt.getTime() <= now) return null;
  return now - start <= STARTING_NOW_WINDOW_MS ? 'startingNow' : 'alreadyStarted';
}

const byStartTime = (a: ReminderItem, b: ReminderItem) =>
  a.startAt.getTime() - b.startAt.getTime() || a.instanceKey.localeCompare(b.instanceKey);
