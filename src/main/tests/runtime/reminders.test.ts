import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventId, TimeBlockId, WorkspaceId } from '@common/ids';
import type { OpenWorkspace } from '@main/core';
import { createEvent } from '@main/core/events';
import type { Reminder, ReminderItem, ReminderTiming } from '@main/core/reminders';
import { createDb, testAppScope, testScope } from '@main/core/tests/utils';
import {
  identifyAppForNotifications,
  notificationSettingsUrl,
  notificationsFor,
  WINDOWS_APP_ID,
  sendTestNotification,
  showRemindersAsNotifications,
  TEST_NOTIFICATION,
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

const MINUTE = 60 * 1000;

// An app's scope at a time the test moves, and what the notifier needs, faked. `open` and `close`
// do what core does around the `opened` and `closed` changes.
function setUp(startAt = at(9)) {
  vi.useFakeTimers();
  vi.setSystemTime(startAt);
  const now = () => new Date();
  const app = testAppScope({ now });
  const powerMonitor = new EventEmitter();
  const notifications: FakeNotification[] = [];
  const openInWindow = vi.fn();
  const logger = { info: vi.fn(), warn: vi.fn() };
  let supported = true;

  // a workspace over a database of its own, with the app's settings and clock
  const workspace = (id: string) => {
    const scope = { ...testScope(createDb(), { now }), app, info: { id: id as WorkspaceId } };
    return { scope } as unknown as OpenWorkspace;
  };
  const start = () =>
    showRemindersAsNotifications(app, {
      isSupported: () => supported,
      createNotification: (options) => {
        const notification = new FakeNotification(options);
        notifications.push(notification);
        return notification;
      },
      openInWindow,
      powerMonitor,
      logger,
    });
  return {
    app,
    notifications,
    titles: () => notifications.map((notification) => notification.options.title),
    openInWindow,
    logger,
    powerMonitor,
    workspace,
    start,
    unsupported: () => (supported = false),
    open: (opened: OpenWorkspace) => {
      app.open.set(opened.scope.info.id, opened);
      app.changes.emit({ area: 'workspace', type: 'opened', workspace: opened });
    },
    close: (closed: OpenWorkspace) => {
      app.open.delete(closed.scope.info.id);
      app.changes.emit({ area: 'workspace', type: 'closed', workspaceId: closed.scope.info.id });
    },
  };
}

function event(workspace: OpenWorkspace, title: string, start: Date, minutes = 30) {
  return createEvent(workspace.scope, {
    title,
    startAt: start,
    endAt: new Date(start.getTime() + minutes * MINUTE),
  });
}

describe('showRemindersAsNotifications', () => {
  afterEach(() => vi.useRealTimers());

  it('checks a workspace as it opens and shows what is due; a click opens the item in it', () => {
    const main = setUp();
    main.start();
    const work = main.workspace('wsp_work');
    const standup = event(work, 'Standup', at(9, 15));
    main.open(work);

    expect(main.notifications).toHaveLength(1);
    expect(main.notifications[0].options).toEqual({
      title: 'Standup',
      body: 'In 15 minutes, at 9:15 AM',
    });
    expect(main.notifications[0].shown).toBe(true);
    main.notifications[0].emit('click');
    expect(main.openInWindow).toHaveBeenCalledWith('wsp_work', {
      id: standup.id,
      startAt: at(9, 15).toISOString(),
      originalStart: null,
    });
  });

  it('checks the workspace already open when it starts', () => {
    const main = setUp();
    const work = main.workspace('wsp_work');
    event(work, 'Standup', at(9, 10));
    main.app.open.set(work.scope.info.id, work);

    main.start();
    expect(main.titles()).toEqual(['Standup']);
  });

  it('checks just after each minute starts, and shows each reminder once', () => {
    const main = setUp(new Date(at(9).getTime() + 20_000));
    main.start();
    const work = main.workspace('wsp_work');
    event(work, 'Review', at(9, 16));
    main.open(work);
    expect(main.titles()).toEqual([]);

    // 9:00:59.9: not yet
    vi.advanceTimersByTime(39_900);
    expect(main.titles()).toEqual([]);
    // 9:01:00.1, the first minute's check: 15 minutes before
    vi.advanceTimersByTime(200);
    expect(main.notifications.map((n) => n.options)).toEqual([
      { title: 'Review', body: 'In 15 minutes, at 9:16 AM' },
    ]);

    // every minute to 9:16, when it starts
    vi.advanceTimersByTime(15 * MINUTE);
    expect(main.notifications.map((n) => n.options.body)).toEqual([
      'In 15 minutes, at 9:16 AM',
      'Now, until 9:46 AM',
    ]);
    vi.advanceTimersByTime(60 * MINUTE);
    expect(main.notifications).toHaveLength(2);
  });

  it('checks as the system wakes, for what started while it slept', () => {
    const main = setUp();
    main.start();
    const work = main.workspace('wsp_work');
    main.open(work);
    event(work, 'Planning', at(9, 40), 60);

    // asleep from 9:00 to 10:00: no timer ran
    vi.setSystemTime(at(10));
    main.powerMonitor.emit('resume');
    expect(main.notifications.map((n) => n.options)).toEqual([
      { title: 'Planning', body: 'Started at 9:40 AM, until 10:40 AM' },
    ]);
  });

  it('follows a switch, reads no closed workspace, and forgets what it sent once it closes', () => {
    const main = setUp();
    main.start();
    const work = main.workspace('wsp_work');
    const home = main.workspace('wsp_home');
    event(work, 'Standup', at(9, 30));
    event(home, 'Dentist', at(9, 30));
    main.open(work);
    main.close(work);
    main.open(home);

    vi.advanceTimersByTime(15 * MINUTE + 200);
    expect(main.titles()).toEqual(['Dentist']);

    // reopened: its checks start again, so what is about to start is shown again
    main.close(home);
    main.open(home);
    expect(main.titles()).toEqual(['Dentist', 'Dentist']);
  });

  it('checks nothing once stopped', () => {
    const main = setUp();
    const stop = main.start();
    const work = main.workspace('wsp_work');
    event(work, 'Standup', at(9, 30));
    stop();
    main.open(work);
    main.powerMonitor.emit('resume');
    vi.advanceTimersByTime(60 * MINUTE);
    expect(main.notifications).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('logs each step by counts only: due, shown, failed', () => {
    const main = setUp();
    main.start();
    const work = main.workspace('wsp_work');
    event(work, 'Standup', at(9, 10));
    event(work, 'Review', at(9, 10));
    main.open(work);

    main.notifications[0].emit('show');
    main.notifications[1].emit('failed', {}, 'Notifications are not allowed');

    expect(main.logger.info.mock.calls).toEqual([
      ['Reminders due count=2'],
      ['Reminder notification shown'],
    ]);
    expect(main.logger.warn.mock.calls).toEqual([
      ['Reminder notification failed to show error="Notifications are not allowed"'],
    ]);
  });

  it('logs nothing for a check that finds nothing', () => {
    const main = setUp();
    main.start();
    main.open(main.workspace('wsp_work'));
    vi.advanceTimersByTime(5 * MINUTE);
    expect(main.logger.info).not.toHaveBeenCalled();
  });

  it('shows nothing where the system has no notifications, and says so', () => {
    const main = setUp();
    main.start();
    main.unsupported();
    const work = main.workspace('wsp_work');
    event(work, 'Standup', at(9, 10));
    main.open(work);

    expect(main.notifications).toEqual([]);
    expect(main.logger.warn).toHaveBeenCalledWith(
      'Notifications are not supported here; reminders not shown',
    );
  });

  it("logs a check that fails by its error's class, and checks again the next minute", () => {
    const main = setUp();
    main.start();
    const work = main.workspace('wsp_work');
    event(work, 'Standup', at(9, 10));
    const { db } = work.scope;
    (work.scope as { db: unknown }).db = null;
    main.open(work);
    expect(main.logger.warn).toHaveBeenCalledWith('Checking reminders failed error=TypeError');

    (work.scope as { db: unknown }).db = db;
    vi.advanceTimersByTime(MINUTE + 200);
    expect(main.titles()).toEqual(['Standup']);
  });
});

describe('sendTestNotification', () => {
  function testDeps(supported = true) {
    const notifications: FakeNotification[] = [];
    const logger = { info: vi.fn(), warn: vi.fn() };
    return {
      notifications,
      logger,
      deps: {
        isSupported: () => supported,
        createNotification: (options: { title: string; body: string }) => {
          const notification = new FakeNotification(options);
          notifications.push(notification);
          return notification;
        },
        logger,
        waitMs: 50,
      },
    };
  }

  it('shows the test, and says it was shown once the system shows it', async () => {
    const { deps, notifications, logger } = testDeps();
    const result = sendTestNotification(deps);
    expect(notifications).toHaveLength(1);
    expect(notifications[0].options).toEqual(TEST_NOTIFICATION);
    expect(notifications[0].shown).toBe(true);
    notifications[0].emit('show');
    await expect(result).resolves.toBe('shown');
    expect(logger.info).toHaveBeenCalledWith('Test notification result=shown');
  });

  it("says it failed when the system refuses it, logging the system's reason", async () => {
    const { deps, notifications, logger } = testDeps();
    const result = sendTestNotification(deps);
    notifications[0].emit('failed', {}, 'Notifications are not allowed for this application');
    await expect(result).resolves.toBe('failed');
    expect(logger.warn).toHaveBeenCalledWith(
      'Test notification failed to show error="Notifications are not allowed for this application"',
    );
  });

  it('says it is unconfirmed when the system says nothing in time', async () => {
    const { deps } = testDeps();
    await expect(sendTestNotification(deps)).resolves.toBe('unconfirmed');
  });

  it('keeps the first answer', async () => {
    const { deps, notifications } = testDeps();
    const result = sendTestNotification(deps);
    notifications[0].emit('show');
    notifications[0].emit('failed', {}, 'later');
    await expect(result).resolves.toBe('shown');
  });

  it('shows nothing where notifications are not supported', async () => {
    const { deps, notifications } = testDeps(false);
    await expect(sendTestNotification(deps)).resolves.toBe('unsupported');
    expect(notifications).toHaveLength(0);
  });

  it('says it failed when making the notification throws, and never rejects', async () => {
    const { deps, logger } = testDeps();
    const result = sendTestNotification({
      ...deps,
      createNotification: () => {
        throw new TypeError('no');
      },
    });
    await expect(result).resolves.toBe('failed');
    expect(logger.warn).toHaveBeenCalledWith('Showing a test notification failed error=TypeError');
  });
});

describe('notificationSettingsUrl', () => {
  it("opens the system's own notification settings, and none on Linux", () => {
    expect(notificationSettingsUrl('darwin')).toBe(
      'x-apple.systempreferences:com.apple.preference.notifications',
    );
    expect(notificationSettingsUrl('win32')).toBe('ms-settings:notifications');
    expect(notificationSettingsUrl('linux')).toBeNull();
  });
});

describe('identifyAppForNotifications', () => {
  const appOn = (isPackaged: boolean) => ({ isPackaged, setAppUserModelId: vi.fn() });

  it("names the installed app on Windows by the installer's app ID, and by its path in development", () => {
    const installed = appOn(true);
    identifyAppForNotifications(installed, 'win32', 'C:\\DevBrain\\DevBrain.exe');
    expect(installed.setAppUserModelId).toHaveBeenCalledExactlyOnceWith(WINDOWS_APP_ID);

    const development = appOn(false);
    identifyAppForNotifications(development, 'win32', 'C:\\repo\\electron.exe');
    expect(development.setAppUserModelId).toHaveBeenCalledExactlyOnceWith('C:\\repo\\electron.exe');
  });

  it('does nothing on macOS or Linux', () => {
    const app = appOn(true);
    identifyAppForNotifications(app, 'darwin', '/Applications/DevBrain.app');
    identifyAppForNotifications(app, 'linux', '/opt/DevBrain/devbrain');
    expect(app.setAppUserModelId).not.toHaveBeenCalled();
  });

  it("is electron-builder.yml's appId, which the installer's shortcut carries", () => {
    const config = fs.readFileSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../../../electron-builder.yml',
      ),
      'utf8',
    );
    expect(config).toMatch(new RegExp(`^appId: ${WINDOWS_APP_ID.replaceAll('.', '\\.')}$`, 'm'));
  });
});
