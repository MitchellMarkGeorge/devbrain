import { describe, expect, it } from 'vitest';
import type { UpdateState } from '@common/types';
import {
  checkForUpdates,
  createUpdateScope,
  getUpdateState,
  installUpdate,
  noUpdates,
  type Updater,
  type UpdateScopeOptions,
} from '../../updates';
import { testAppScope } from '../utils';
import { fakeUpdater, quietLogger } from './fake-updater';

function updatesWith(updater: Updater, options: Partial<UpdateScopeOptions> = {}) {
  const states: UpdateState[] = [];
  const app = testAppScope({ now: () => new Date('2027-01-05T10:00:00Z') });
  const updates = createUpdateScope({
    app,
    updater,
    mode: 'install',
    currentVersion: '1.0.0',
    logger: quietLogger(),
    ...options,
  });
  app.changes.add((change) => {
    if (change.area === 'update') states.push(change.state);
  });
  return { updates, states, statuses: () => states.map((state) => state.progress.status) };
}

describe('checkForUpdates', () => {
  it('finds nothing newer', async () => {
    const updater = fakeUpdater({ version: '1.0.0', available: false });
    const { updates, statuses } = updatesWith(updater);
    const state = await checkForUpdates(updates);
    expect(state.progress).toEqual({ status: 'upToDate' });
    expect(state.checkedAt).toBe('2027-01-05T10:00:00.000Z');
    expect(statuses()).toEqual(['checking', 'upToDate']);
    expect(updater.download).not.toHaveBeenCalled();
  });

  it('downloads what it finds, reporting each percent once, and ends ready', async () => {
    const updater = fakeUpdater();
    const { updates, states } = updatesWith(updater);
    const state = await checkForUpdates(updates);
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

  it('reports a failed check, and the update a failed download was for', async () => {
    const updater = fakeUpdater(new Error('getaddrinfo ENOTFOUND github.com'));
    const { updates } = updatesWith(updater);
    expect((await checkForUpdates(updates)).progress).toEqual({
      status: 'failed',
      reason: 'error',
      version: null,
    });

    updater.found = { version: '1.1.0', available: true };
    await checkForUpdates(updates);
    await updater.finishDownload(new Error('sha512 checksum mismatch'));
    expect(getUpdateState(updates).progress).toEqual({
      status: 'failed',
      reason: 'error',
      version: '1.1.0',
    });
  });

  it('says it is offline without asking the host', async () => {
    const updater = fakeUpdater();
    const { updates } = updatesWith(updater, { isOnline: () => false });
    expect((await checkForUpdates(updates)).progress).toEqual({
      status: 'failed',
      reason: 'offline',
      version: null,
    });
    expect(updater.check).not.toHaveBeenCalled();
  });

  it('keeps a check nobody asked for quiet: skipped offline, idle again when it fails', async () => {
    const updater = fakeUpdater(new Error('timeout'));
    let online = false;
    const { updates, statuses } = updatesWith(updater, { isOnline: () => online });
    await checkForUpdates(updates, { asked: false });
    expect(updater.check).not.toHaveBeenCalled();
    expect(statuses()).toEqual([]);

    online = true;
    await checkForUpdates(updates, { asked: false });
    // back to idle: nothing in the window says a background check failed
    expect(statuses()).toEqual(['checking', 'idle']);
  });

  it('joins a check already running, and leaves a downloaded update alone', async () => {
    const updater = fakeUpdater();
    const { updates } = updatesWith(updater);
    await Promise.all([checkForUpdates(updates), checkForUpdates(updates)]);
    expect(updater.check).toHaveBeenCalledTimes(1);
    await updater.finishDownload();
    await checkForUpdates(updates);
    expect(updater.check).toHaveBeenCalledTimes(1);
    expect(getUpdateState(updates).progress.status).toBe('ready');
  });

  it("never looks in a copy that can't be updated", async () => {
    const updates = noUpdates('1.0.0');
    expect(await checkForUpdates(updates)).toEqual({
      currentVersion: '1.0.0',
      mode: 'none',
      progress: { status: 'idle' },
      checkedAt: null,
    });
  });

  it('announces on a stream of its own when DevBrain could not be loaded', async () => {
    const updates = createUpdateScope({
      updater: fakeUpdater({ version: '1.0.0', available: false }),
      mode: 'install',
      currentVersion: '1.0.0',
      logger: quietLogger(),
    });
    const statuses: string[] = [];
    updates.changes.add((change) => {
      if (change.area === 'update') statuses.push(change.state.progress.status);
    });
    await checkForUpdates(updates);
    expect(statuses).toEqual(['checking', 'upToDate']);
  });
});

describe('installUpdate', () => {
  it('prepares the app, then quits and installs', async () => {
    const updater = fakeUpdater();
    const order: string[] = [];
    updater.quitAndInstall.mockImplementation(() => void order.push('quitAndInstall'));
    const { updates } = updatesWith(updater, {
      beforeInstall: async () => void order.push('beforeInstall'),
    });
    await checkForUpdates(updates);
    await updater.finishDownload();
    await installUpdate(updates);
    expect(order).toEqual(['beforeInstall', 'quitAndInstall']);
  });

  it('installs even when preparing fails', async () => {
    const updater = fakeUpdater();
    const { updates } = updatesWith(updater, {
      beforeInstall: () => Promise.reject(new Error('close failed')),
    });
    await checkForUpdates(updates);
    await updater.finishDownload();
    await installUpdate(updates);
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it('refuses when no update is ready', async () => {
    const { updates } = updatesWith(fakeUpdater({ version: '1.0.0', available: false }));
    await checkForUpdates(updates);
    await expect(installUpdate(updates)).rejects.toThrow('No update is ready');
  });
});
