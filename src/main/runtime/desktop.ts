import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BrowserWindow,
  Dialog,
  Menu,
  OpenDialogOptions,
  SaveDialogOptions,
  Shell,
} from 'electron';
import { guardOpenExternal } from '@main/core/shared/untrusted';
import type { Desktop } from '../ipc/desktop';
import type { Logger } from '../core/shared/logger';
import {
  notificationSettingsUrl,
  sendTestNotification,
  type NotificationHandle,
} from './reminders';

export interface ElectronDesktopDeps {
  dialog: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;
  // openExternal opens a link through guardOpenExternal, or the notification settings at a URL
  // fixed here
  shell: Pick<Shell, 'openPath' | 'showItemInFolder' | 'openExternal'>;
  // Electron's Menu: the app menu set with Menu.setApplicationMenu (runtime/menu.ts)
  menu: { getApplicationMenu(): Pick<Menu, 'popup'> | null };
  // where electron-log writes, read when asked
  logFilePath: () => string;
  // Electron's Notification, as reminders use it (runtime/reminders.ts)
  notifications: {
    isSupported(): boolean;
    create(options: { title: string; body: string }): NotificationHandle;
  };
  platform: NodeJS.Platform;
  logger: Pick<Logger, 'info' | 'warn'>;
}

/**
 * The desktop over Electron's shell, dialog and menu, with each dialog modal to `window` (the
 * window the call came from), or free-standing when it is null. The app menu pops up in `window`.
 */
export function createElectronDesktop(
  { dialog, shell, menu, logFilePath, notifications, platform, logger }: ElectronDesktopDeps,
  window: BrowserWindow | null,
): Desktop {
  const showOpen = (options: OpenDialogOptions) =>
    window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options);
  const openFolder = async (folderPath: string) => {
    // resolves with an error message, empty on success
    const error = await shell.openPath(folderPath);
    if (error) throw new Error(`The folder could not be opened: ${error}`);
  };
  const showItem = async (filePath: string) => {
    // showItemInFolder reports nothing, and shows nothing for a missing file
    const exists = await fs.access(filePath).then(
      () => true,
      () => false,
    );
    if (exists) return shell.showItemInFolder(filePath);
    // The file has gone: show the folder it was in. Only ever revealed, never handed to
    // shell.openPath, which opens whatever it is given with the system's handler: the path can
    // come from the renderer (app.showFile), and the "folder" of `/some/program/x` is a program.
    const folder = path.dirname(filePath);
    const isFolder = await fs.stat(folder).then(
      (stats) => stats.isDirectory(),
      () => false,
    );
    if (!isFolder) throw new Error('The file is gone, and so is its folder');
    shell.showItemInFolder(folder);
  };
  return {
    // the guard is core's: nothing but an http or https URL reaches the shell
    openUrl: guardOpenExternal((url) => shell.openExternal(url)),
    openFolder,
    showItem,
    showLogFile: () => showItem(logFilePath()),
    sendTestNotification: () =>
      sendTestNotification({
        isSupported: () => notifications.isSupported(),
        createNotification: (options) => notifications.create(options),
        logger,
      }),
    async openNotificationSettings() {
      const url = notificationSettingsUrl(platform);
      if (url === null) throw new Error('This system has no notification settings to open');
      await shell.openExternal(url);
    },
    async chooseFiles({ title, filters, multiple = false }) {
      const result = await showOpen({
        title,
        filters,
        properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      });
      return result.canceled || result.filePaths.length === 0 ? null : result.filePaths;
    },
    async chooseFolder({ title, buttonLabel }) {
      const result = await showOpen({
        title,
        buttonLabel,
        properties: ['openDirectory', 'createDirectory'],
      });
      return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
    },
    async chooseSaveFile({ title, defaultName, filters }) {
      const options: SaveDialogOptions = { title, defaultPath: defaultName, filters };
      const result = await (window
        ? dialog.showSaveDialog(window, options)
        : dialog.showSaveDialog(options));
      return result.canceled || !result.filePath ? null : result.filePath;
    },
    async showAppMenu({ x, y }) {
      const appMenu = menu.getApplicationMenu();
      if (appMenu === null || window === null) {
        throw new Error('There is no app menu, or no window to show it in');
      }
      await new Promise<void>((resolve) =>
        appMenu.popup({ window, x: Math.round(x), y: Math.round(y), callback: () => resolve() }),
      );
    },
  };
}
