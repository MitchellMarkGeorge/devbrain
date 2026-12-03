import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { EventId, TimeBlockId, WorkspaceId } from '@common/ids';
import type { DevBrain } from '@main/core';
import type { Reminder, ReminderChange, ReminderTiming } from '@main/core/reminders/service';
import type { ReminderItem } from '@main/core/reminders/sources';
import { ChangeListeners } from '@main/core/shared/changes';
import {
  checkRemindersOnResume,
  notificationsFor,
  showRemindersAsNotifications,
  type NotificationHandle,
} from '../../runtime/reminders';

// local times, so the wording doesn't depend on the zone the tests run in
const at = (hour: number, minute = 0) => new Date(2026, 11, 2, hour, minute);

function reminder(
  title: string,
  timing: ReminderTiming,
  start: Date,
  overrides: Partial<ReminderItem> = {},
): Reminder {
  const item: ReminderItem = {
    instanceKey: `${title}:${start.getTime()}`,
    kind: 'event',
    id: `evt_${title.toLowerCase()}` as EventId,
    title,
    startAt: start,
    endAt: new Date(start.getTime() + 30 * 60 * 1000),
    originalStart: null,
    ...overrides,
  };
  return { item, timing };
}

describe('notificationsFor', () => {
  it('says when each item starts, in the time format set', () => {
    const notices = notificationsFor(
      [
        reminder('Standup', 'upcoming', at(9, 30)),
        reminder('Review', 'startingNow', at(9, 15)),
        reminder('Planning', 'alreadyStarted', at(8, 50)),
      ],
      at(9, 15),
      '12',
    );

    expect(notices.map(({ title, body }) => [title, body])).toEqual([
      ['Standup', 'In 15 minutes, at 9:30 AM'],
      ['Review', 'Now, until 9:45 AM'],
      ['Planning', 'Started at 8:50 AM, until 9:20 AM'],
    ]);
    expect(
      notificationsFor([reminder('Standup', 'upcoming', at(14, 1))], at(14), '24')[0].body,
    ).toBe('In 1 minute, at 14:01');
  });

  it('names scheduled time as such', () => {
    const notice = notificationsFor(
      [
        reminder('Write the migration', 'upcoming', at(10), {
          kind: 'scheduledTask',
          id: 'tbk_1' as TimeBlockId,
        }),
      ],
      at(9, 50),
      '12',
    )[0];

    expect(notice.body).toBe('Scheduled time · In 10 minutes, at 10:00 AM');
    expect(notice.opens).toEqual({
      id: 'tbk_1',
      startAt: at(10).toISOString(),
      originalStart: null,
    });
  });

  it("opens a series' meeting with its start in the series", () => {
    const notice = notificationsFor(
      [reminder('Daily', 'startingNow', at(9), { originalStart: at(9) })],
      at(9),
      '12',
    )[0];

    expect(notice.opens).toEqual({
      id: 'evt_daily',
      startAt: at(9).toISOString(),
      originalStart: at(9).toISOString(),
    });
  });

  it('puts more than three in one notification, which opens the calendar', () => {
    const titles = ['A', 'B', 'C', 'D'];
    const notices = notificationsFor(
      titles.map((title) => reminder(title, 'alreadyStarted', at(8))),
      at(9),
      '12',
    );

    expect(notices).toEqual([{ title: '4 reminders', body: 'A, B, C, D', opens: null }]);
  });
});

class FakeNotification extends EventEmitter implements NotificationHandle {
  shown = false;
  constructor(readonly options: { title: string; body: string }) {
    super();
  }
  show() {
    this.shown = true;
  }
}

// a workspace with its reminders' listeners, which the test sends through
function fakeWorkspace(id: string) {
  const due = new ChangeListeners<ReminderChange>('Reminder');
  return {
    info: { id: id as WorkspaceId },
    reminders: { onDue: (listener: (change: ReminderChange) => void) => due.add(listener) },
    send: (...reminders: Reminder[]) => due.emit({ type: 'due', reminders }),
  };
}

function setUp() {
  const workspaces = new EventEmitter();
  const devBrain = {
    currentWorkspace: null,
    settings: { get: () => '12' },
    workspaces: {
      onChange: (listener: (change: unknown) => void) => {
        workspaces.on('change', listener);
        return () => workspaces.off('change', listener);
      },
    },
  } as unknown as Pick<DevBrain, 'workspaces' | 'settings' | 'currentWorkspace'>;
  const notifications: FakeNotification[] = [];
  const openInWindow = vi.fn();
  const logger = { info: vi.fn(), warn: vi.fn() };
  let supported = true;
  const stop = showRemindersAsNotifications(devBrain, {
    isSupported: () => supported,
    createNotification: (options) => {
      const notification = new FakeNotification(options);
      notifications.push(notification);
      return notification;
    },
    openInWindow,
    now: () => at(9, 15),
    logger,
  });
  return {
    notifications,
    openInWindow,
    stop,
    logger,
    unsupported: () => (supported = false),
    opened: (workspace: ReturnType<typeof fakeWorkspace>) =>
      workspaces.emit('change', { type: 'opened', workspace }),
    closed: (workspace: ReturnType<typeof fakeWorkspace>) =>
      workspaces.emit('change', { type: 'closed', workspaceId: workspace.info.id }),
  };
}

describe('showRemindersAsNotifications', () => {
  it("shows the open workspace's reminders, and a click opens the item in it", () => {
    const app = setUp();
    const work = fakeWorkspace('wsp_work');
    app.opened(work);

    work.send(reminder('Standup', 'upcoming', at(9, 30)));

    expect(app.notifications).toHaveLength(1);
    expect(app.notifications[0].options).toEqual({
      title: 'Standup',
      body: 'In 15 minutes, at 9:30 AM',
    });
    expect(app.notifications[0].shown).toBe(true);
    app.notifications[0].emit('click');
    expect(app.openInWindow).toHaveBeenCalledWith('wsp_work', {
      id: 'evt_standup',
      startAt: at(9, 30).toISOString(),
      originalStart: null,
    });
  });

  it('follows a switch, and stops with the workspace closed', () => {
    const app = setUp();
    const work = fakeWorkspace('wsp_work');
    const home = fakeWorkspace('wsp_home');
    app.opened(work);
    app.closed(work);
    app.opened(home);

    work.send(reminder('Standup', 'upcoming', at(9, 30)));
    home.send(reminder('Dentist', 'upcoming', at(9, 30)));
    expect(app.notifications.map((n) => n.options.title)).toEqual(['Dentist']);

    app.closed(home);
    home.send(reminder('Gym', 'upcoming', at(9, 30)));
    app.stop();
    expect(app.notifications).toHaveLength(1);
  });

  it('logs each step by counts only: due, shown, failed', () => {
    const app = setUp();
    const work = fakeWorkspace('wsp_work');
    app.opened(work);

    work.send(
      reminder('Standup', 'upcoming', at(9, 30)),
      reminder('Review', 'upcoming', at(9, 30)),
    );
    app.notifications[0].emit('show');
    app.notifications[1].emit('failed', {}, 'Notifications are not allowed');

    expect(app.logger.info.mock.calls).toEqual([
      ['Reminders due count=2'],
      ['Reminder notification shown'],
    ]);
    expect(app.logger.warn.mock.calls).toEqual([
      ['Reminder notification failed to show error="Notifications are not allowed"'],
    ]);
  });

  it('shows nothing where the system has no notifications, and says so', () => {
    const app = setUp();
    const work = fakeWorkspace('wsp_work');
    app.opened(work);
    app.unsupported();

    work.send(reminder('Standup', 'upcoming', at(9, 30)));

    expect(app.notifications).toEqual([]);
    expect(app.logger.warn).toHaveBeenCalledWith(
      'Notifications are not supported here; reminders not shown',
    );
  });
});

describe('checkRemindersOnResume', () => {
  it('checks the reminders of the workspace open as the system wakes, if any', () => {
    const powerMonitor = new EventEmitter();
    const checkNow = vi.fn(async () => undefined);
    const devBrain = { currentWorkspace: null as unknown };
    checkRemindersOnResume(powerMonitor, devBrain as Pick<DevBrain, 'currentWorkspace'>);

    powerMonitor.emit('resume');
    devBrain.currentWorkspace = { reminders: { checkNow } };
    powerMonitor.emit('resume');

    expect(checkNow).toHaveBeenCalledTimes(1);
  });
});
