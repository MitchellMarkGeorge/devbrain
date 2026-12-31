import { DateTime } from 'luxon';
import type { ReminderTarget } from '@common/ipc/app-events';
import type { WorkspaceId } from '@common/ids';
import type { AppSettings, NotificationTestResult } from '@common/types';
import type { AppScope, OpenWorkspace } from '@main/core';
import type { Reminder } from '@main/core/reminders/types';
import { getSetting } from '@main/core/settings';
import type { Logger as CoreLogger } from '@main/core/shared/logger';

// Shows the open workspace's reminders (ReminderService) as the system's notifications, and opens
// what one is about when it is clicked. Electron's Notification is passed in, typed down to what is
// used, so tests drive it with fakes.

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

export interface ReminderNotifierDeps {
  // whether the system shows notifications at all (Electron's Notification.isSupported)
  isSupported(): boolean;
  createNotification(options: { title: string; body: string }): NotificationHandle;
  // shows the window and tells it to open `target`
  openInWindow(workspaceId: WorkspaceId, target: ReminderTarget | null): void;
  now?: () => Date;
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

/**
 * Follows the open workspace's reminders from now on, through every switch, and shows each as a
 * notification. A click opens its item in the window. Shown notifications are held until clicked
 * or closed: one that is garbage-collected loses its click. Returns a function that stops.
 */
export function showRemindersAsNotifications(
  app: Pick<AppScope, 'changes' | 'open' | 'settingsFile'>,
  deps: ReminderNotifierDeps,
): () => void {
  const notificationsOnScreen = new Set<NotificationHandle>();
  let stopFollowingWorkspace: (() => void) | null = null;

  const followWorkspace = (workspace: OpenWorkspace) => {
    stopFollowingWorkspace?.();
    const workspaceId = workspace.scope.info.id;
    stopFollowingWorkspace = workspace.scope.changes.add((change) => {
      if (change.area !== 'reminder') return;
      const { reminders } = change;
      deps.logger.info(`Reminders due count=${reminders.length}`);
      if (!deps.isSupported()) {
        deps.logger.warn('Notifications are not supported here; reminders not shown');
        return;
      }
      const timeFormat = getSetting(app, 'settings.general.timeFormat');
      const now = deps.now?.() ?? new Date();
      for (const content of notificationsFor(reminders, now, timeFormat)) {
        showNotification(content, () => deps.openInWindow(workspaceId, content.opens));
      }
    });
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
      const name = error instanceof Error ? error.name : typeof error;
      deps.logger.warn(`Showing a reminder failed error=${name}`);
    }
  };

  for (const workspace of app.open.values()) followWorkspace(workspace);
  const stopFollowingSwitches = app.changes.add((change) => {
    if (change.area !== 'workspace') return;
    if (change.type === 'opened') followWorkspace(change.workspace);
    else if (change.type === 'closed') {
      stopFollowingWorkspace?.();
      stopFollowingWorkspace = null;
    }
  });
  return () => {
    stopFollowingSwitches();
    stopFollowingWorkspace?.();
    stopFollowingWorkspace = null;
  };
}

export interface ResumeSource {
  // the system woke from sleep
  on(event: 'resume', listener: () => void): unknown;
}

/**
 * Checks the open workspace's reminders as the system wakes, rather than at the next minute, so
 * what started while it slept is shown at once. Read at each wake, so a switch is followed.
 */
export function checkRemindersOnResume(
  powerMonitor: ResumeSource,
  app: Pick<AppScope, 'open'>,
): void {
  powerMonitor.on('resume', () => {
    for (const workspace of app.open.values()) workspace.reminders.checkNow();
  });
}

// how long a test waits for the system to say it showed the notification, or refused it
export const TEST_NOTIFICATION_WAIT_MS = 8_000;

export const TEST_NOTIFICATION = {
  title: 'Reminders are on',
  body: 'DevBrain will remind you here before events and scheduled tasks start.',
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
