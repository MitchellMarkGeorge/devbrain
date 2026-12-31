import { DateTime } from 'luxon';
import type { ReminderTarget } from '@common/ipc/app-events';
import type { WorkspaceId } from '@common/ids';
import type { AppSettings, NotificationTestResult } from '@common/types';
import type { AppScope, OpenWorkspace } from '@main/core';
import {
  checkReminders,
  newReminderMemory,
  type Reminder,
  type ReminderMemory,
} from '@main/core/reminders';
import { getSetting } from '@main/core/settings';
import { errorClass, type Logger as CoreLogger } from '@main/core/shared/logger';

// Checks the open workspace's reminders each minute (core/reminders), shows what is due as the
// system's notifications, and opens what one is about when it is clicked. Electron's Notification
// and powerMonitor are passed in, typed down to what is used, so tests drive them with fakes.

// more reminders than this from one check are shown as one notification
export const MAX_SEPARATE_NOTIFICATIONS = 3;

type TimeFormat = AppSettings['general']['timeFormat'];

/** One notification's text, and what clicking it opens (the calendar when `opens` is null). */
export interface ReminderNotificationContent {
  title: string;
  body: string;
  opens: ReminderTarget | null;
}

export interface NotificationHandle {
  // `show` once the system has shown it
  on(event: 'click' | 'close' | 'show', listener: () => void): unknown;
  // when the system refused it, with its reason (macOS: notifications not allowed for the app)
  on(event: 'failed', listener: (event: unknown, error: string) => void): unknown;
  show(): void;
}

export interface ResumeSource {
  // the system woke from sleep
  on(event: 'resume', listener: () => void): unknown;
}

export interface ReminderTimers {
  setTimeout(callback: () => void, ms: number): NodeJS.Timeout;
  clearTimeout(handle: NodeJS.Timeout): void;
}

// resolved at each call, so Vitest's fake timers drive them
const globalTimers: ReminderTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};

export interface ReminderNotifierDeps {
  // whether the system shows notifications at all (Electron's Notification.isSupported)
  isSupported(): boolean;
  createNotification(options: { title: string; body: string }): NotificationHandle;
  // shows the window and tells it to open `target`
  openInWindow(workspaceId: WorkspaceId, target: ReminderTarget | null): void;
  // Electron's powerMonitor: the system waking from sleep runs a check at once
  powerMonitor: ResumeSource;
  // the timer the minute checks run on; the global one when not given, which Vitest's fake timers drive
  timers?: ReminderTimers;
  // Each step is logged, by counts only (never a title), so the log file shows how far a reminder
  // got: due, handed to the system, shown
  logger: Pick<CoreLogger, 'info' | 'warn'>;
}

/**
 * The notifications for one check's reminders: one each, or, when there are more than
 * MAX_SEPARATE_NOTIFICATIONS (the computer woke with several started), one naming them all, which
 * opens the calendar. Times follow the time format setting.
 */
export function notificationsFor(
  reminders: readonly Reminder[],
  now: Date,
  timeFormat: TimeFormat,
): ReminderNotificationContent[] {
  if (reminders.length > MAX_SEPARATE_NOTIFICATIONS) {
    return [
      {
        title: `${reminders.length} reminders`,
        body: reminders.map(({ item }) => item.title).join(', '),
        opens: null,
      },
    ];
  }
  const formatTime = (date: Date) =>
    DateTime.fromJSDate(date).toFormat(timeFormat === '24' ? 'HH:mm' : 'h:mm a');

  return reminders.map(({ item, timing }) => {
    let whenItStarts: string;
    if (timing === 'upcoming') {
      const minutesLeft = Math.max(1, Math.ceil((item.startAt.getTime() - now.getTime()) / 60_000));
      const minutesWord = minutesLeft === 1 ? 'minute' : 'minutes';
      whenItStarts = `In ${minutesLeft} ${minutesWord}, at ${formatTime(item.startAt)}`;
    } else if (timing === 'startingNow') {
      whenItStarts = `Now, until ${formatTime(item.endAt)}`;
    } else {
      whenItStarts = `Started at ${formatTime(item.startAt)}, until ${formatTime(item.endAt)}`;
    }
    return {
      title: item.title,
      body: item.kind === 'scheduledTask' ? `Scheduled time · ${whenItStarts}` : whenItStarts,
      opens: {
        id: item.id,
        startAt: item.startAt.toISOString(),
        originalStart: item.originalStart?.toISOString() ?? null,
      },
    };
  });
}

// How long into each minute its check runs: just after the minute starts, so an item starting on
// the minute (9:30:00) has started by its check (9:30:00.1)
const CHECK_DELAY_INTO_MINUTE_MS = 100;
const MINUTE_MS = 60 * 1000;

/**
 * Checks the open workspace's reminders (core's checkReminders) from now on, through every switch,
 * and shows what is due as notifications. A click opens its item in the window.
 *
 * A check runs as a workspace opens, just after the start of every minute, and as the system wakes
 * from sleep, so what started while it slept is shown at once. Only a workspace in `app.open` is
 * read: one that is closing has left it before its database closes. What each workspace's checks
 * have sent is remembered here, in memory, until it closes.
 *
 * Shown notifications are held until clicked or closed: one that is garbage-collected loses its
 * click. Returns a function that stops.
 */
export function showRemindersAsNotifications(
  app: Pick<AppScope, 'changes' | 'open' | 'settingsFile' | 'now'>,
  deps: ReminderNotifierDeps,
): () => void {
  const timers = deps.timers ?? globalTimers;
  const notificationsOnScreen = new Set<NotificationHandle>();
  // what each open workspace's checks have sent, from its first check to its close
  const memories = new Map<WorkspaceId, ReminderMemory>();
  let nextMinuteTimer: NodeJS.Timeout | null = null;
  let stopped = false;

  const checkWorkspace = ({ scope }: OpenWorkspace) => {
    const workspaceId = scope.info.id;
    let reminders: Reminder[];
    try {
      const memory = memories.get(workspaceId) ?? newReminderMemory(scope.now());
      const check = checkReminders(scope, memory);
      memories.set(workspaceId, check.memory);
      reminders = check.reminders;
    } catch (error) {
      deps.logger.warn(`Checking reminders failed error=${errorClass(error)}`);
      return;
    }
    if (reminders.length === 0) return;
    deps.logger.info(`Reminders due count=${reminders.length}`);
    if (!deps.isSupported()) {
      deps.logger.warn('Notifications are not supported here; reminders not shown');
      return;
    }
    const timeFormat = getSetting(app, 'settings.general.timeFormat');
    for (const content of notificationsFor(reminders, scope.now(), timeFormat)) {
      showNotification(content, () => deps.openInWindow(workspaceId, content.opens));
    }
  };

  const checkOpenWorkspaces = () => {
    if (stopped) return;
    for (const workspace of app.open.values()) checkWorkspace(workspace);
  };

  // Sets the timer for just after the next minute starts. The delay is worked out again each
  // minute, so the checks stay on the minute after a slow check or a sleep, as setInterval's don't.
  const scheduleNextMinuteCheck = () => {
    const msToNextMinute = MINUTE_MS - (app.now().getTime() % MINUTE_MS);
    nextMinuteTimer = timers.setTimeout(() => {
      scheduleNextMinuteCheck();
      checkOpenWorkspaces();
    }, msToNextMinute + CHECK_DELAY_INTO_MINUTE_MS);
  };

  const showNotification = (content: ReminderNotificationContent, onClick: () => void) => {
    try {
      const notification = deps.createNotification({ title: content.title, body: content.body });
      notificationsOnScreen.add(notification);
      notification.on('click', () => {
        notificationsOnScreen.delete(notification);
        onClick();
      });
      notification.on('close', () => notificationsOnScreen.delete(notification));
      notification.on('show', () => deps.logger.info('Reminder notification shown'));
      // the system's own reason, which names no reminder: safe to log
      notification.on('failed', (_event, error) => {
        notificationsOnScreen.delete(notification);
        deps.logger.warn(`Reminder notification failed to show error=${JSON.stringify(error)}`);
      });
      notification.show();
    } catch (error) {
      deps.logger.warn(`Showing a reminder failed error=${errorClass(error)}`);
    }
  };

  const stopFollowingSwitches = app.changes.add((change) => {
    if (change.area !== 'workspace' || stopped) return;
    // an opened workspace is checked at once, for what starts within the lead time
    if (change.type === 'opened') checkWorkspace(change.workspace);
    else if (change.type === 'closed') memories.delete(change.workspaceId);
  });
  deps.powerMonitor.on('resume', checkOpenWorkspaces);
  checkOpenWorkspaces();
  scheduleNextMinuteCheck();

  return () => {
    stopped = true;
    stopFollowingSwitches();
    if (nextMinuteTimer !== null) timers.clearTimeout(nextMinuteTimer);
    nextMinuteTimer = null;
    memories.clear();
  };
}

// how long a test waits for the system to say it showed the notification, or refused it
export const TEST_NOTIFICATION_WAIT_MS = 8_000;

export const TEST_NOTIFICATION = {
  title: 'Reminders are on',
  body: 'DevBrain will remind you here before your own events and scheduled tasks start.',
};

export interface TestNotificationDeps {
  isSupported(): boolean;
  createNotification(options: { title: string; body: string }): NotificationHandle;
  logger: Pick<CoreLogger, 'info' | 'warn'>;
  waitMs?: number;
}

// test notifications on screen, held until closed or clicked as reminders are: one that is
// garbage-collected may leave the screen
const testNotificationsOnScreen = new Set<NotificationHandle>();

/**
 * Shows a test notification, and resolves with what the system said of it (NotificationTestResult):
 * on macOS the first one a signed app shows is also what makes the system ask the user to allow
 * DevBrain's notifications. Never rejects.
 */
export function sendTestNotification(deps: TestNotificationDeps): Promise<NotificationTestResult> {
  if (!deps.isSupported()) {
    deps.logger.warn('Notifications are not supported here; test not shown');
    return Promise.resolve('unsupported');
  }
  return new Promise((resolve) => {
    let settled = false;
    const settle = (result: NotificationTestResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      deps.logger.info(`Test notification result=${result}`);
      resolve(result);
    };
    const timer = setTimeout(() => settle('unconfirmed'), deps.waitMs ?? TEST_NOTIFICATION_WAIT_MS);
    try {
      const notification = deps.createNotification(TEST_NOTIFICATION);
      testNotificationsOnScreen.add(notification);
      const release = () => testNotificationsOnScreen.delete(notification);
      notification.on('click', release);
      notification.on('close', release);
      notification.on('show', () => settle('shown'));
      // the system's own reason, which names nothing of the user's: safe to log
      notification.on('failed', (_event, error) => {
        release();
        deps.logger.warn(`Test notification failed to show error=${JSON.stringify(error)}`);
        settle('failed');
      });
      notification.show();
    } catch (error) {
      const name = error instanceof Error ? error.name : typeof error;
      deps.logger.warn(`Showing a test notification failed error=${name}`);
      settle('failed');
    }
  });
}

// Where each system keeps its notification settings, as the URL its settings app opens on. Fixed
// here, never from the renderer; Linux has no one place, so it has none.
const NOTIFICATION_SETTINGS_URLS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'x-apple.systempreferences:com.apple.preference.notifications',
  win32: 'ms-settings:notifications',
};

/** The URL of this system's notification settings, or null where there is none to open. */
export function notificationSettingsUrl(platform: NodeJS.Platform): string | null {
  return NOTIFICATION_SETTINGS_URLS[platform] ?? null;
}

// electron-builder.yml's appId, which the Windows installer gives DevBrain's Start menu shortcut
// (a test holds the two together)
export const WINDOWS_APP_ID = 'dev.devbrainapp.app';

export interface AppUserModelIdApp {
  isPackaged: boolean;
  setAppUserModelId(id: string): void;
}

/**
 * Names the app to Windows for its notifications, as Windows shows one only from an app it can
 * match to a Start menu shortcut by its ID: the installer's shortcut carries WINDOWS_APP_ID. In
 * development there is no shortcut, and Electron's own path is what Windows knows it by. Does
 * nothing elsewhere. Called before the first notification.
 */
export function identifyAppForNotifications(
  app: AppUserModelIdApp,
  platform: NodeJS.Platform,
  execPath: string,
): void {
  if (platform !== 'win32') return;
  app.setAppUserModelId(app.isPackaged ? WINDOWS_APP_ID : execPath);
}
