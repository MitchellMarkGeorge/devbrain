import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { UnsafeUrlError } from '@main/core/shared/errors';
import { createElectronDesktop } from '@main/runtime/desktop';

// The desktop over Electron's shell and dialog, with fakes of both.

function fakes() {
  return {
    dialog: {
      showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['/picked/a.md'] })),
      showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: '/picked/out.csv' })),
    },
    shell: {
      openPath: vi.fn(async () => ''),
      showItemInFolder: vi.fn(),
      openExternal: vi.fn(async () => {}),
    },
    menu: { getApplicationMenu: vi.fn() },
    logFilePath: () => '/logs/main.log',
    notifications: { isSupported: () => false, create: vi.fn() },
    platform: 'darwin' as NodeJS.Platform,
    logger: { info: vi.fn(), warn: vi.fn() },
  };
}

describe('createElectronDesktop', () => {
  it('opens http and https links in the browser, and nothing else', async () => {
    const deps = fakes();
    const desktop = createElectronDesktop(deps as never, null);
    await desktop.openUrl('https://meet.google.com/abc-defg-hij');
    await expect(desktop.openUrl('javascript:alert(1)')).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(desktop.openUrl('file:///etc/passwd')).rejects.toBeInstanceOf(UnsafeUrlError);
    expect(deps.shell.openExternal.mock.calls).toEqual([['https://meet.google.com/abc-defg-hij']]);
  });

  it('opens a folder, and rejects with the reason the shell gives', async () => {
    const deps = fakes();
    const desktop = createElectronDesktop(deps as never, null);
    await desktop.openFolder('/brain');
    expect(deps.shell.openPath).toHaveBeenCalledWith('/brain');
    deps.shell.openPath.mockResolvedValueOnce('Failed to open path');
    await expect(desktop.openFolder('/gone')).rejects.toThrow('Failed to open path');
  });

  it('shows a file selected in its folder, or its folder when the file is gone', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-desktop-'));
    try {
      const file = path.join(dir, 'nte_1.md');
      await fs.writeFile(file, '');
      const deps = fakes();
      const desktop = createElectronDesktop(deps as never, null);

      await desktop.showItem(file);
      expect(deps.shell.showItemInFolder).toHaveBeenCalledWith(file);

      await desktop.showItem(path.join(dir, 'gone.md'));
      expect(deps.shell.showItemInFolder).toHaveBeenLastCalledWith(dir);
      // revealed, never opened
      expect(deps.shell.openPath).not.toHaveBeenCalled();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  // the path can come from the renderer (app.showFile): shell.openPath would run a program
  it('never opens the file a missing path sits under', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-desktop-'));
    try {
      const program = path.join(dir, 'program.sh');
      await fs.writeFile(program, '#!/bin/sh\n', { mode: 0o755 });
      const deps = fakes();
      const desktop = createElectronDesktop(deps as never, null);

      await expect(desktop.showItem(path.join(program, 'x'))).rejects.toThrow('is gone');
      await expect(desktop.showItem(path.join(dir, 'gone', 'x'))).rejects.toThrow('is gone');

      expect(deps.shell.openPath).not.toHaveBeenCalled();
      expect(deps.shell.showItemInFolder).not.toHaveBeenCalled();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('shows the dialogs modal to the calling window, and returns what was picked', async () => {
    const deps = fakes();
    const window = {} as BrowserWindow;
    const desktop = createElectronDesktop(deps as never, window);
    const filters = [{ name: 'Markdown', extensions: ['md'] }];

    expect(await desktop.chooseFiles({ title: 'Import', filters, multiple: true })).toEqual([
      '/picked/a.md',
    ]);
    expect(deps.dialog.showOpenDialog).toHaveBeenLastCalledWith(window, {
      title: 'Import',
      filters,
      properties: ['openFile', 'multiSelections'],
    });
    expect(await desktop.chooseFolder({ title: 'Export' })).toBe('/picked/a.md');
    expect(deps.dialog.showOpenDialog).toHaveBeenLastCalledWith(
      window,
      expect.objectContaining({ properties: ['openDirectory', 'createDirectory'] }),
    );
    expect(await desktop.chooseSaveFile({ title: 'Export', defaultName: 'x.csv', filters })).toBe(
      '/picked/out.csv',
    );
    expect(deps.dialog.showSaveDialog).toHaveBeenLastCalledWith(window, {
      title: 'Export',
      defaultPath: 'x.csv',
      filters,
    });
  });

  it('returns null for a cancelled dialog', async () => {
    const deps = fakes();
    deps.dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    deps.dialog.showSaveDialog.mockResolvedValue({ canceled: true, filePath: '' });
    const desktop = createElectronDesktop(deps as never, null);
    expect(await desktop.chooseFiles({ title: 'Import', filters: [] })).toBeNull();
    expect(await desktop.chooseFolder({ title: 'Export' })).toBeNull();
    expect(
      await desktop.chooseSaveFile({ title: 'Export', defaultName: 'x', filters: [] }),
    ).toBeNull();
    // with no window, free-standing
    expect(deps.dialog.showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Import' }),
    );
  });

  it('pops up the app menu in the calling window, and resolves once it closes', async () => {
    const deps = fakes();
    const popup = vi.fn((options: { callback: () => void }) => options.callback());
    deps.menu.getApplicationMenu.mockReturnValue({ popup });
    const window = {} as BrowserWindow;

    await createElectronDesktop(deps as never, window).showAppMenu({ x: 16.4, y: 44 });
    expect(popup).toHaveBeenCalledWith({ window, x: 16, y: 44, callback: expect.any(Function) });
  });

  it('rejects when there is no app menu or no window to show it in', async () => {
    const deps = fakes();
    deps.menu.getApplicationMenu.mockReturnValue(null);
    await expect(
      createElectronDesktop(deps as never, {} as BrowserWindow).showAppMenu({ x: 0, y: 0 }),
    ).rejects.toThrow('no app menu');
    deps.menu.getApplicationMenu.mockReturnValue({ popup: vi.fn() });
    await expect(
      createElectronDesktop(deps as never, null).showAppMenu({ x: 0, y: 0 }),
    ).rejects.toThrow('no window');
  });

  it('shows the log file selected in its folder', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-desktop-'));
    try {
      const file = path.join(dir, 'main.log');
      await fs.writeFile(file, '');
      const deps = { ...fakes(), logFilePath: () => file };
      await createElectronDesktop(deps as never, null).showLogFile();
      expect(deps.shell.showItemInFolder).toHaveBeenCalledWith(file);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("opens the system's notification settings at main's own URL, and none on Linux", async () => {
    const deps = fakes();
    await createElectronDesktop(deps as never, null).openNotificationSettings();
    expect(deps.shell.openExternal).toHaveBeenCalledWith(
      'x-apple.systempreferences:com.apple.preference.notifications',
    );

    const linux = { ...fakes(), platform: 'linux' as NodeJS.Platform };
    await expect(
      createElectronDesktop(linux as never, null).openNotificationSettings(),
    ).rejects.toThrow();
    expect(linux.shell.openExternal).not.toHaveBeenCalled();
  });

  it('sends a test notification through Electron', async () => {
    const deps = fakes();
    expect(await createElectronDesktop(deps as never, null).sendTestNotification()).toBe(
      'unsupported',
    );
    expect(deps.notifications.create).not.toHaveBeenCalled();
  });
});
