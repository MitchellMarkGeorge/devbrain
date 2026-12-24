import { describe, expect, it, vi } from 'vitest';
import type { UpdateMode, UpdateState } from '@common/types';
import {
  CHECK_INTERVAL_MS,
  FIRST_CHECK_DELAY_MS,
  noUpdates,
  UpdateService,
  type UpdateCheck,
  type Updater,
} from '../../../runtime/updates/service';

const quietLogger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

// A release host the test controls: what a check answers, and a download that reports progress
// and ends when the test says
function fakeUpdater(found: UpdateCheck | null | Error = { version: '1.1.0', available: true }) {
  let finishDownload: (error?: Error) => void = () => {};
  let report: (percent: number) => void = () => {};
  const updater = {
    found,
    check: vi.fn(async () => {
      if (updater.found instanceof Error) throw updater.found;
      return updater.found;
    }),
    download: vi.fn(
      (onProgress: (percent: number) => void) =>
        new Promise<void>((resolve, reject) => {
          report = onProgress;
          finishDownload = (error) => (error ? reject(error) : resolve());
        }),
    ),
    quitAndInstall: vi.fn(),
    progress: (percent: number) => report(percent),
    finishDownload: async (error?: Error) => {
      finishDownload(error);
      // let the service's continuation run
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
  return updater satisfies Updater;
}

// timers the test fires by hand: the callback and delay of the one scheduled, if any
function fakeTimers() {
  const timers = {
    scheduled: null as { callback: () => void; ms: number } | null,
    set: (callback: () => void, ms: number) => {
      timers.scheduled = { callback, ms };
      return timers.scheduled;
    },
    clear: () => {
      timers.scheduled = null;
    },
    fire: async () => {
      const { callback } = timers.scheduled!;
      timers.scheduled = null;
      callback();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
  return timers;
}

function service(
  updater: Updater,
  options: Partial<ConstructorParameters<typeof UpdateService>[0]> & { mode?: UpdateMode } = {},
) {
  const states: UpdateState[] = [];
  const updates = new UpdateService({
    updater,
    mode: 'install',
    currentVersion: '1.0.0',
    automatic: () => true,
    logger: quietLogger(),
    now: () => new Date('2027-01-05T10:00:00Z'),
    ...options,
  });
  updates.onChange(({ state }) => states.push(state));
  return { updates, states, statuses: () => states.map((state) => state.progress.status) };
}

describe('UpdateService.check', () => {
  it('finds nothing newer', async () => {
    const updater = fakeUpdater({ version: '1.0.0', available: false });
    const { updates, statuses } = service(updater);
    const state = await updates.check();
    expect(state.progress).toEqual({ status: 'upToDate' });
    expect(state.checkedAt).toBe('2027-01-05T10:00:00.000Z');
    expect(statuses()).toEqual(['checking', 'upToDate']);
    expect(updater.download).not.toHaveBeenCalled();
  });

  it('downloads what it finds, reporting each percent once, and ends ready', async () => {
    const updater = fakeUpdater();
    const { updates, states } = service(updater);
    const state = await updates.check();
    // the check answers while the download runs
    expect(state.progress).toEqual({ status: 'downloading', version: '1.1.0', percent: 0 });
    updater.progress(12.2);
    updater.progress(12.9);
    updater.progress(40);
    await updater.finishDownload();
    expect(states.map((each) => each.progress)).toEqual([
      { status: 'checking' },
      { status: 'downloading', version: '1.1.0', percent: 0 },
      { status: 'downloading', version: '1.1.0', percent: 12 },
      { status: 'downloading', version: '1.1.0', percent: 40 },
      { status: 'ready', version: '1.1.0' },
    ]);
  });

  it('only says there is an update for a copy that doesn’t install its own', async () => {
    const updater = fakeUpdater();
    const { updates } = service(updater, { mode: 'notify' });
    expect((await updates.check()).progress).toEqual({ status: 'available', version: '1.1.0' });
    expect(updater.download).not.toHaveBeenCalled();
  });

  it('reports a failed check, and the update a failed download was for', async () => {
    const updater = fakeUpdater(new Error('getaddrinfo ENOTFOUND github.com'));
    const { updates } = service(updater);
    expect((await updates.check()).progress).toEqual({
      status: 'failed',
      reason: 'error',
      version: null,
    });

    updater.found = { version: '1.1.0', available: true };
    await updates.check();
    await updater.finishDownload(new Error('sha512 checksum mismatch'));
    expect(updates.state.progress).toEqual({ status: 'failed', reason: 'error', version: '1.1.0' });
  });

  it('says it is offline without asking the host', async () => {
    const updater = fakeUpdater();
    const { updates } = service(updater, { isOnline: () => false });
    expect((await updates.check()).progress).toEqual({
      status: 'failed',
      reason: 'offline',
      version: null,
    });
    expect(updater.check).not.toHaveBeenCalled();
  });

  it('joins a check already running, and leaves a downloaded update alone', async () => {
    const updater = fakeUpdater();
    const { updates } = service(updater);
    await Promise.all([updates.check(), updates.check()]);
    expect(updater.check).toHaveBeenCalledTimes(1);
    await updater.finishDownload();
    await updates.check();
    expect(updater.check).toHaveBeenCalledTimes(1);
    expect(updates.state.progress.status).toBe('ready');
  });

  it('never looks in a copy that can’t be updated', async () => {
    const updates = noUpdates('1.0.0');
    expect(await updates.check()).toEqual({
      currentVersion: '1.0.0',
      mode: 'none',
      progress: { status: 'idle' },
      checkedAt: null,
    });
  });
});

describe('UpdateService.start', () => {
  it('checks shortly after startup, then every few hours', async () => {
    const updater = fakeUpdater({ version: '1.0.0', available: false });
    const timers = fakeTimers();
    const { updates } = service(updater, { timers });
    updates.start();
    expect(timers.scheduled?.ms).toBe(FIRST_CHECK_DELAY_MS);
    await timers.fire();
    expect(updater.check).toHaveBeenCalledTimes(1);
    expect(timers.scheduled?.ms).toBe(CHECK_INTERVAL_MS);
    await timers.fire();
    expect(updater.check).toHaveBeenCalledTimes(2);
  });

  it('skips a scheduled check while offline, and keeps a failed one quiet', async () => {
    const updater = fakeUpdater(new Error('timeout'));
    const timers = fakeTimers();
    let online = false;
    const { updates, statuses } = service(updater, { timers, isOnline: () => online });
    updates.start();
    await timers.fire();
    expect(updater.check).not.toHaveBeenCalled();
    expect(statuses()).toEqual([]);

    online = true;
    await timers.fire();
    // back to idle: nothing in the window says a background check failed
    expect(statuses()).toEqual(['checking', 'idle']);
    expect(timers.scheduled?.ms).toBe(CHECK_INTERVAL_MS);
  });

  it('follows the setting: off stops the schedule, on starts it again', async () => {
    const updater = fakeUpdater({ version: '1.0.0', available: false });
    const timers = fakeTimers();
    let automatic = false;
    let settingChanged = () => {};
    const { updates } = service(updater, {
      timers,
      automatic: () => automatic,
      onAutomaticChange: (listener) => {
        settingChanged = listener;
        return () => {};
      },
    });
    updates.start();
    // off from the start: the first timer fires and checks nothing
    await timers.fire();
    expect(updater.check).not.toHaveBeenCalled();
    expect(timers.scheduled).toBeNull();

    automatic = true;
    settingChanged();
    expect(timers.scheduled?.ms).toBe(FIRST_CHECK_DELAY_MS);
    automatic = false;
    settingChanged();
    expect(timers.scheduled).toBeNull();

    // Check for updates still works with the setting off
    expect((await updates.check()).progress.status).toBe('upToDate');
  });

  it('schedules nothing in a copy that can’t be updated', () => {
    const timers = fakeTimers();
    const { updates } = service(fakeUpdater(), { timers, mode: 'none' });
    updates.start();
    expect(timers.scheduled).toBeNull();
  });
});

describe('UpdateService.install', () => {
  it('prepares the app, then quits and installs', async () => {
    const updater = fakeUpdater();
    const order: string[] = [];
    updater.quitAndInstall.mockImplementation(() => void order.push('quitAndInstall'));
    const { updates } = service(updater, {
      beforeInstall: async () => void order.push('beforeInstall'),
    });
    await updates.check();
    await updater.finishDownload();
    await updates.install();
    expect(order).toEqual(['beforeInstall', 'quitAndInstall']);
  });

  it('installs even when preparing fails', async () => {
    const updater = fakeUpdater();
    const { updates } = service(updater, {
      beforeInstall: () => Promise.reject(new Error('close failed')),
    });
    await updates.check();
    await updater.finishDownload();
    await updates.install();
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it('refuses when no update is ready', async () => {
    const { updates } = service(fakeUpdater({ version: '1.0.0', available: false }));
    await updates.check();
    await expect(updates.install()).rejects.toThrow('No update is ready');
  });
});
