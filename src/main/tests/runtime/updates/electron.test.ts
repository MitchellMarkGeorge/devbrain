import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { adaptUpdater, updateMode } from '../../../runtime/updates/electron';

describe('updateMode', () => {
  it('never updates a development build', () => {
    expect(updateMode({ isPackaged: false, platform: 'darwin', appImage: undefined })).toBe('none');
  });

  it('installs on macOS, Windows and from an AppImage', () => {
    expect(updateMode({ isPackaged: true, platform: 'darwin', appImage: undefined })).toBe(
      'install',
    );
    expect(updateMode({ isPackaged: true, platform: 'win32', appImage: undefined })).toBe(
      'install',
    );
    expect(
      updateMode({ isPackaged: true, platform: 'linux', appImage: '/home/me/DevBrain.AppImage' }),
    ).toBe('install');
  });

  it('only notifies a Linux copy the package manager installed', () => {
    expect(updateMode({ isPackaged: true, platform: 'linux', appImage: undefined })).toBe('notify');
  });
});

describe('adaptUpdater', () => {
  // electron-updater's AppUpdater, as far as the adapter uses it
  function fakeAppUpdater() {
    const emitter = new EventEmitter();
    return Object.assign(emitter, {
      checkForUpdates: vi.fn(),
      downloadUpdate: vi.fn(async () => {
        emitter.emit('download-progress', { percent: 50 });
        return [];
      }),
      quitAndInstall: vi.fn(),
    });
  }
  type Adapted = Parameters<typeof adaptUpdater>[0];

  it('answers a check with the version and whether it is newer', async () => {
    const updater = fakeAppUpdater();
    updater.checkForUpdates.mockResolvedValue({
      isUpdateAvailable: true,
      updateInfo: { version: '1.1.0' },
    });
    expect(await adaptUpdater(updater as unknown as Adapted).check()).toEqual({
      version: '1.1.0',
      available: true,
    });
  });

  it('answers null for a copy electron-updater won’t update', async () => {
    const updater = fakeAppUpdater();
    updater.checkForUpdates.mockResolvedValue(null);
    expect(await adaptUpdater(updater as unknown as Adapted).check()).toBeNull();
  });

  it('reports a download’s progress, and stops listening when it ends', async () => {
    const updater = fakeAppUpdater();
    const onProgress = vi.fn();
    await adaptUpdater(updater as unknown as Adapted).download(onProgress);
    expect(onProgress).toHaveBeenCalledWith(50);
    expect(updater.listenerCount('download-progress')).toBe(0);
  });

  it('installs silently and starts the new version', () => {
    const updater = fakeAppUpdater();
    adaptUpdater(updater as unknown as Adapted).quitAndInstall();
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
  });
});
