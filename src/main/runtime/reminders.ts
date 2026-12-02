import { DateTime } from 'luxon';
import type { ReminderTarget } from '@common/events';
import type { WorkspaceId } from '@common/ids';
import type { AppSettings } from '@common/types';
import type { DevBrain, Workspace } from '@main/core';
import type { Reminder } from '@main/core/reminders/service';
import type { Logger as CoreLogger } from '@main/core/shared/logger';

// Shows the open workspace's reminders (ReminderService) as the system's notifications, and opens
// what one is about when it is clicked. Electron's Notification is passed in, typed down to what is
// used, so tests drive it with fakes.

// more reminders than this from one check are shown as one notification
export const MAX_SEPARATE_NOTICES = 3;

type TimeFormat = AppSettings['general']['timeFormat'];

/** One notification: its text, and what clicking it opens (the calendar when null). */
export interface ReminderNotice {
  title: string;
  body: string;
  item: ReminderTarget | null;
}

export interface NotificationHandle {
  on(event: 'click' | 'close', listener: () => void): unknown;
  show(): void;
}

export interface ReminderNotifierDeps {
  // whether the system shows notifications at all (Electron's Notification.isSupported)
  isSupported(): boolean;
  createNotification(options: { title: string; body: string }): NotificationHandle;
  // shows the window and tells it to open `item`
  open(workspaceId: WorkspaceId, item: ReminderTarget | null): void;
  now?: () => Date;
  logger: Pick<CoreLogger, 'warn'>;
}

/**
 * The notifications for one check's reminders: one each, or, when there are more than
 * MAX_SEPARATE_NOTICES (the computer woke with several started), one naming them all, which opens
 * the calendar. Times follow the time format setting.
 */
export function noticesFor(
  reminders: readonly Reminder[],
  now: Date,
  timeFormat: TimeFormat,
): ReminderNotice[] {
  if (reminders.length > MAX_SEPARATE_NOTICES) {
    return [
      {
        title: `${reminders.length} reminders`,
        body: reminders.map(({ item }) => item.title).join(', '),
        item: null,
      },
    ];
  }
  const time = (date: Date) =>
    DateTime.fromJSDate(date).toFormat(timeFormat === '24' ? 'HH:mm' : 'h:mm a');
  return reminders.map(({ item, timing }) => {
    let when: string;
    if (timing === 'soon') {
      const minutes = Math.max(1, Math.ceil((item.startAt.getTime() - now.getTime()) / 60_000));
      when = `In ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, at ${time(item.startAt)}`;
    } else if (timing === 'now') {
      when = `Now, until ${time(item.endAt)}`;
    } else {
      when = `Started at ${time(item.startAt)}, until ${time(item.endAt)}`;
    }
    return {
      title: item.title,
      body: item.kind === 'scheduledTask' ? `Scheduled time · ${when}` : when,
      item: {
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
export function showReminders(
  devBrain: Pick<DevBrain, 'workspaces' | 'settings' | 'currentWorkspace'>,
  deps: ReminderNotifierDeps,
): () => void {
  const shown = new Set<NotificationHandle>();
  let unsubscribe: (() => void) | null = null;

  const follow = (workspace: Workspace) => {
    unsubscribe?.();
    const workspaceId = workspace.info.id;
    unsubscribe = workspace.reminders.onDue(({ reminders }) => {
      if (!deps.isSupported()) return;
      const timeFormat = devBrain.settings.get('settings.general.timeFormat');
      const now = deps.now?.() ?? new Date();
      for (const notice of noticesFor(reminders, now, timeFormat)) {
        show(notice, () => deps.open(workspaceId, notice.item));
      }
    });
  };

  const show = (notice: ReminderNotice, onClick: () => void) => {
    try {
      const notification = deps.createNotification({ title: notice.title, body: notice.body });
      shown.add(notification);
      notification.on('click', () => {
        shown.delete(notification);
        onClick();
      });
      notification.on('close', () => shown.delete(notification));
      notification.show();
    } catch (error) {
      const name = error instanceof Error ? error.name : typeof error;
      deps.logger.warn(`Showing a reminder failed error=${name}`);
    }
  };

  if (devBrain.currentWorkspace) follow(devBrain.currentWorkspace);
  const unsubscribeWorkspaces = devBrain.workspaces.onChange((change) => {
    if (change.type === 'opened') follow(change.workspace);
    else if (change.type === 'closed') {
      unsubscribe?.();
      unsubscribe = null;
    }
  });
  return () => {
    unsubscribeWorkspaces();
    unsubscribe?.();
    unsubscribe = null;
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
  devBrain: Pick<DevBrain, 'currentWorkspace'>,
): void {
  powerMonitor.on('resume', () => void devBrain.currentWorkspace?.reminders.check());
}
