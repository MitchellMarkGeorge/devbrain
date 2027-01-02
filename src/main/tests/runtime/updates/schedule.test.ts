import { describe, expect, it } from 'vitest';
import { fakeUpdater, quietLogger } from '@main/core/tests/updates/fake-updater';
import {
  checkForUpdates,
  createUpdateScope,
  type Updater,
  type UpdateScopeOptions,
} from '@main/core/updates';
import {
  CHECK_INTERVAL_MS,
  FIRST_CHECK_DELAY_MS,
  scheduleUpdateChecks,
} from '../../../runtime/updates/schedule';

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

const updatesWith = (updater: Updater, options: Partial<UpdateScopeOptions> = {}) =>
  createUpdateScope({
    updater,
    mode: 'install',
    currentVersion: '1.0.0',
    logger: quietLogger(),
    ...options,
  });

describe('scheduleUpdateChecks', () => {
  it('checks shortly after startup, then every few hours', async () => {
    const updater = fakeUpdater({ version: '1.0.0', available: false });
    const timers = fakeTimers();
    scheduleUpdateChecks(updatesWith(updater), { timers, automatic: () => true });
    expect(timers.scheduled?.ms).toBe(FIRST_CHECK_DELAY_MS);
    await timers.fire();
    expect(updater.check).toHaveBeenCalledTimes(1);
    expect(timers.scheduled?.ms).toBe(CHECK_INTERVAL_MS);
    await timers.fire();
    expect(updater.check).toHaveBeenCalledTimes(2);
  });

  it('keeps going after a check that is skipped offline or fails, saying nothing', async () => {
    const updater = fakeUpdater(new Error('timeout'));
    const timers = fakeTimers();
    let online = false;
    const updates = updatesWith(updater, { isOnline: () => online });
    const statuses: string[] = [];
    updates.changes.add((change) => {
      if (change.area === 'update') statuses.push(change.state.progress.status);
    });
    scheduleUpdateChecks(updates, { timers, automatic: () => true });
    await timers.fire();
    expect(updater.check).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);

    online = true;
    await timers.fire();
    expect(statuses).toEqual(['checking', 'idle']);
    expect(timers.scheduled?.ms).toBe(CHECK_INTERVAL_MS);
  });

  it('follows the setting: off stops the schedule, on starts it again', async () => {
    const updater = fakeUpdater({ version: '1.0.0', available: false });
    const timers = fakeTimers();
    let automatic = false;
    let settingChanged = () => {};
    const updates = updatesWith(updater);
    scheduleUpdateChecks(updates, {
      timers,
      automatic: () => automatic,
      onAutomaticChange: (listener) => {
        settingChanged = listener;
        return () => {};
      },
    });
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
    expect((await checkForUpdates(updates)).progress.status).toBe('upToDate');
  });

  it('stops: the timer is cleared, and a check still running schedules no other', async () => {
    const updater = fakeUpdater({ version: '1.0.0', available: false });
    const timers = fakeTimers();
    const stop = scheduleUpdateChecks(updatesWith(updater), { timers, automatic: () => true });
    const { callback } = timers.scheduled!;
    timers.scheduled = null;
    callback();
    stop();
    await new Promise((resolve) => setImmediate(resolve));
    expect(timers.scheduled).toBeNull();
  });

  it("schedules nothing in a copy that can't be updated", () => {
    const timers = fakeTimers();
    scheduleUpdateChecks(updatesWith(fakeUpdater(), { mode: 'none' }), {
      timers,
      automatic: () => true,
    });
    expect(timers.scheduled).toBeNull();
  });
});
