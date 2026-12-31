import type { WorkspaceScope } from '../scope';
import { errorClass } from '../shared/logger';
import type { ReminderItem, ReminderSource } from './sources';
import type { Reminder, ReminderTiming } from './types';

const MINUTE_MS = 60 * 1000;
// How long into each minute its check runs: just after the minute starts, so an item starting on
// the minute (9:30:00) has started by its check (9:30:00.1)
const CHECK_DELAY_INTO_MINUTE_MS = 100;
// How long after its start an item still counts as starting now: one minute's check to the next.
// Later than that, the computer slept through its start, and it has already started.
const STARTING_NOW_WINDOW_MS = MINUTE_MS + CHECK_DELAY_INTO_MINUTE_MS;
// How long a sent reminder is remembered after its item's start, so it is never sent again
const REMEMBER_SENT_FOR_MS = 24 * 60 * MINUTE_MS;

export interface ReminderSettings {
  enabled: boolean;
  // how many minutes before an item starts its first reminder is sent
  leadMinutes: number;
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = { enabled: true, leadMinutes: 15 };

// The clock and timer the service runs on. Defaults to the global ones, resolved at each call, so
// Vitest's fake timers drive it.
export interface ReminderTimers {
  now(): number;
  setTimeout(callback: () => void, ms: number): NodeJS.Timeout;
  clearTimeout(handle: NodeJS.Timeout): void;
}

const globalTimers: ReminderTimers = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};

export interface ReminderServiceOptions {
  // where due reminders are sent (`area: 'reminder'`), and a failing source is logged
  ws: Pick<WorkspaceScope, 'changes' | 'logger'>;
  sources: ReminderSource[];
  // read at each check, so a change in Settings applies from the next minute
  settings: () => ReminderSettings;
  timers?: ReminderTimers;
}

// An item gets at most two reminders: one before it starts, and one as it starts (or after, when
// the computer slept through its start). Which of the two a reminder is decides if it was sent.
type ReminderSlot = 'beforeStart' | 'atStart';

const slotOf = (timing: ReminderTiming): ReminderSlot =>
  timing === 'upcoming' ? 'beforeStart' : 'atStart';

/**
 * Reminds the user of what is about to start on the calendar while the workspace is open: each
 * item `leadMinutes` before it starts, and again as it starts. It only finds what is due and
 * announces it on the workspace's changes (`{ area: 'reminder', type: 'due' }`); the app shows the
 * notifications.
 *
 * A check runs just after the start of every minute, and when asked (`checkNow`, on waking from
 * sleep). Each check looks at everything starting from the previous check up to `leadMinutes`
 * from now, rather than at one minute, so a check that runs late misses nothing. Reminders sent
 * are remembered, so none is sent twice. They are remembered in memory only: reopening the
 * workspace can repeat a reminder of something about to start. The first check after `start`
 * reminds of nothing that has started already.
 *
 * While reminders are off, checks still move the previous check's time on, so turning them on
 * reminds of nothing past.
 */
export class ReminderService {
  private readonly ws: Pick<WorkspaceScope, 'changes' | 'logger'>;
  private readonly timers: ReminderTimers;
  // each reminder sent (by sentReminderKey), with its item's start, to forget it a day after that
  private readonly sentReminderStarts = new Map<string, number>();
  // when the previous check ran; the next one looks at what starts from then on
  private previousCheckAt: number | null = null;
  private nextMinuteTimer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(private readonly options: ReminderServiceOptions) {
    this.ws = options.ws;
    this.timers = options.timers ?? globalTimers;
  }

  // Starts checking, at once and then every minute. Starting again does nothing.
  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.previousCheckAt = this.timers.now();
    this.scheduleNextMinuteCheck();
    this.checkNow();
  }

  // Stops checking. A check is synchronous, so none is in progress once this returns, and nothing
  // is announced after: the database can be closed.
  stop(): void {
    this.isRunning = false;
    if (this.nextMinuteTimer !== null) this.timers.clearTimeout(this.nextMinuteTimer);
    this.nextMinuteTimer = null;
  }

  /**
   * Checks now, as each minute's check does: on waking from sleep, before the next minute starts.
   * Never throws. Does nothing before `start` or after `stop`.
   */
  checkNow(): void {
    if (!this.isRunning) return;
    try {
      this.announceDueReminders();
    } catch (error) {
      this.ws.logger.warn(`Checking reminders failed error=${errorClass(error)}`);
    }
  }

  // Sets the timer for just after the next minute starts. The delay is worked out again each
  // minute, so the checks stay on the minute after a slow check or a sleep, as setInterval's don't.
  private scheduleNextMinuteCheck(): void {
    const msToNextMinute = MINUTE_MS - (this.timers.now() % MINUTE_MS);
    this.nextMinuteTimer = this.timers.setTimeout(() => {
      this.nextMinuteTimer = null;
      if (!this.isRunning) return;
      this.scheduleNextMinuteCheck();
      this.checkNow();
    }, msToNextMinute + CHECK_DELAY_INTO_MINUTE_MS);
  }

  // One check: reads what starts from the previous check to leadMinutes from now, and announces
  // the reminders of it that are due and weren't sent yet
  private announceDueReminders(): void {
    const now = this.timers.now();
    const windowStart = this.previousCheckAt ?? now;
    this.previousCheckAt = now;
    this.forgetRemindersStartedBefore(now - REMEMBER_SENT_FOR_MS);
    const settings = this.options.settings();
    if (!settings.enabled) return;

    // the end is exclusive: one millisecond more takes in an item starting exactly leadMinutes away
    const windowEnd = new Date(now + settings.leadMinutes * MINUTE_MS + 1);
    const items = this.readItemsStartingBetween(new Date(windowStart), windowEnd);

    const dueReminders: Reminder[] = [];
    for (const item of items.sort(byStartTime)) {
      const timing = reminderTimingAt(item, now);
      if (timing === null || this.wasSent(item, slotOf(timing))) continue;
      this.markSent(item, slotOf(timing));
      // a reminder at its start makes the one before it moot, should a later check still find it
      this.markSent(item, 'beforeStart');
      dueReminders.push({ item, timing });
    }
    if (dueReminders.length > 0) {
      this.ws.changes.emit({ area: 'reminder', type: 'due', reminders: dueReminders });
    }
  }

  // every source's items; a source that fails is logged, and the others' are still read
  private readItemsStartingBetween(start: Date, end: Date): ReminderItem[] {
    const items: ReminderItem[] = [];
    for (const source of this.options.sources) {
      try {
        items.push(...source.startingBetween(start, end));
      } catch (error) {
        this.ws.logger.warn(`Reading reminders failed error=${errorClass(error)}`);
      }
    }
    return items;
  }

  private wasSent(item: ReminderItem, slot: ReminderSlot): boolean {
    return this.sentReminderStarts.has(sentReminderKey(item, slot));
  }

  private markSent(item: ReminderItem, slot: ReminderSlot): void {
    this.sentReminderStarts.set(sentReminderKey(item, slot), item.startAt.getTime());
  }

  private forgetRemindersStartedBefore(time: number): void {
    for (const [key, start] of this.sentReminderStarts) {
      if (start < time) this.sentReminderStarts.delete(key);
    }
  }
}

const sentReminderKey = (item: ReminderItem, slot: ReminderSlot) => `${slot}:${item.instanceKey}`;

// which reminder an item is due at `now`, or null when it has ended
function reminderTimingAt(item: ReminderItem, now: number): ReminderTiming | null {
  const start = item.startAt.getTime();
  if (start > now) return 'upcoming';
  if (item.endAt.getTime() <= now) return null;
  return now - start <= STARTING_NOW_WINDOW_MS ? 'startingNow' : 'alreadyStarted';
}

const byStartTime = (a: ReminderItem, b: ReminderItem) =>
  a.startAt.getTime() - b.startAt.getTime() || a.instanceKey.localeCompare(b.instanceKey);
