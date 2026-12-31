import { DateTime } from 'luxon';
import type { ReminderTarget } from '@common/ipc/app-events';
import type { WorkspaceId } from '@common/ids';
import type { AppSettings } from '@common/types';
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
