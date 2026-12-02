import { ChangeListener, ChangeListeners } from '../shared/changes';
import { consoleLogger, errorClass, type Logger } from '../shared/logger';
import type { ReminderItem, ReminderSource } from './sources';

const MINUTE = 60 * 1000;
// how late after a minute starts its check runs, so an item starting on the minute has started
const TICK_OFFSET_MS = 100;
// how long after its start an item is still "now"; later than that (the computer slept through
// it), it has "started"
const NOW_GRACE_MS = MINUTE + TICK_OFFSET_MS;
// how long a reminder sent is remembered after its item's start, so it isn't sent again
const REMEMBER_MS = 24 * 60 * MINUTE;

export interface ReminderSettings {
  enabled: boolean;
  // how long before an item starts its first reminder is sent
  minutesBefore: number;
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = { enabled: true, minutesBefore: 15 };

/**
 * When a reminder is sent: `soon`, before its item starts (minutesBefore, or less when it was found
 * later, as on opening the workspace); `now`, as it starts; `started`, for one that started while
 * no check could run (the computer slept) and hasn't ended yet. One that ended meanwhile is
 * dropped: it is too late to be of use.
 */
export type ReminderTiming = 'soon' | 'now' | 'started';

export interface Reminder {
  item: ReminderItem;
  timing: ReminderTiming;
}

// the reminders one check found due, in the order their items start; never empty
export type ReminderChange = { type: 'due'; reminders: Reminder[] };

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
  sources: ReminderSource[];
  // read at each check, so a change in Settings applies from the next minute
  settings: () => ReminderSettings;
  timers?: ReminderTimers;
  // where a failing source and a failing listener are logged
  logger?: Pick<Logger, 'warn' | 'error'>;
}

/**
 * Reminds the user of what is about to start on the calendar while the workspace is open: each
 * item once `minutesBefore` it starts, and once as it starts. It only finds what is due and
 * announces it (`onDue`); the app shows the notifications.
 *
 * A check runs at the start of every minute, and when asked (`check`, on waking from sleep). Each
 * looks at what starts from the last check up to `minutesBefore` from now, rather than at one
 * minute, so a check that runs late misses nothing, and remembers what it sent, so nothing is sent
 * twice. What was sent is kept in memory only: reopening the workspace can repeat a reminder of
 * something about to start. The first check after `start` reminds of nothing that has started
 * already.
 *
 * While reminders are off, checks still move on, so turning them on reminds of nothing past.
 */
export class ReminderService {
  private readonly changes: ChangeListeners<ReminderChange>;
  private readonly timers: ReminderTimers;
  private readonly logger: Pick<Logger, 'warn' | 'error'>;
  // reminders sent (`timing:key`), with their item's start, to forget them a day after it
  private readonly sent = new Map<string, number>();
  private lastCheck: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private started = false;

  constructor(private readonly options: ReminderServiceOptions) {
    this.timers = options.timers ?? globalTimers;
    this.logger = options.logger ?? consoleLogger;
    this.changes = new ChangeListeners('Reminder', { logger: this.logger });
  }

  // returns a function that unsubscribes the listener
  onDue(listener: ChangeListener<ReminderChange>): () => void {
    return this.changes.add(listener);
  }

  // Starts checking, at once and then every minute. Starting again does nothing.
  start(): void {
    if (this.started) return;
    this.started = true;
    this.lastCheck = this.timers.now();
    this.scheduleNext();
    void this.check();
  }

  // Stops checking, and waits for a check running. Nothing is announced after it settles.
  async stop(): Promise<void> {
    this.started = false;
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
    await this.running;
  }

  /**
   * Checks now, as the minute's check does: on waking from sleep, before the next minute starts.
   * One check runs at a time; asking while one runs waits for it. Never rejects. Does nothing
   * before `start` or after `stop`.
   */
  check(): Promise<void> {
    if (!this.started) return Promise.resolve();
    this.running ??= this.runCheck()
      .catch((error: unknown) =>
        this.logger.warn(`Checking reminders failed error=${errorClass(error)}`),
      )
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  // the next check at the start of the next minute, so an item starting on the minute is "now" then
  private scheduleNext(): void {
    const delay = MINUTE - (this.timers.now() % MINUTE) + TICK_OFFSET_MS;
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      if (!this.started) return;
      this.scheduleNext();
      void this.check();
    }, delay);
  }

  private async runCheck(): Promise<void> {
    const now = this.timers.now();
    const from = this.lastCheck ?? now;
    this.lastCheck = now;
    this.forgetBefore(now - REMEMBER_MS);
    const settings = this.options.settings();
    if (!settings.enabled) return;

    const to = new Date(now + settings.minutesBefore * MINUTE + 1);
    const found = await Promise.allSettled(
      this.options.sources.map((source) => source.startingBetween(new Date(from), to)),
    );
    if (!this.started) return;
    const items: ReminderItem[] = [];
    for (const result of found) {
      if (result.status === 'fulfilled') items.push(...result.value);
      else this.logger.warn(`Reading reminders failed error=${errorClass(result.reason)}`);
    }

    const due: Reminder[] = [];
    for (const item of items.sort(byStart)) {
      const timing = timingAt(item, now);
      if (timing === null || this.wasSent(item, timing)) continue;
      // a reminder as it starts makes the one before it moot
      this.sent.set(`soon:${item.key}`, item.startAt.getTime());
      if (timing !== 'soon') this.sent.set(`now:${item.key}`, item.startAt.getTime());
      due.push({ item, timing });
    }
    if (due.length > 0) this.changes.emit({ type: 'due', reminders: due });
  }

  private wasSent(item: ReminderItem, timing: ReminderTiming): boolean {
    return this.sent.has(`${timing === 'soon' ? 'soon' : 'now'}:${item.key}`);
  }

  private forgetBefore(time: number): void {
    for (const [key, start] of this.sent) if (start < time) this.sent.delete(key);
  }
}

function timingAt(item: ReminderItem, now: number): ReminderTiming | null {
  const start = item.startAt.getTime();
  if (start > now) return 'soon';
  if (item.endAt.getTime() <= now) return null;
  return now - start <= NOW_GRACE_MS ? 'now' : 'started';
}

const byStart = (a: ReminderItem, b: ReminderItem) =>
  a.startAt.getTime() - b.startAt.getTime() || a.key.localeCompare(b.key);
