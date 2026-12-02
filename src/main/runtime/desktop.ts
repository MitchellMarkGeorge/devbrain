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
import type { Desktop } from '../ipc/desktop';

// The folder the last file dialog was left in, kept by main for as long as it runs. Since
// Electron 43 a dialog given no defaultPath opens in Downloads, and the system no longer brings
// back the folder the last one was in, so the dialogs pass this instead.
export interface DialogFolder {
  path: string | null;
}

export interface ElectronDesktopDeps {
  dialog: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;
  shell: Pick<Shell, 'openPath' | 'showItemInFolder'>;
  // Electron's Menu: the app menu set with Menu.setApplicationMenu (runtime/menu.ts)
  menu: { getApplicationMenu(): Pick<Menu, 'popup'> | null };
  // where electron-log writes, read when asked
  logFilePath: () => string;
  // shared by every desktop main makes, so each dialog opens where the last one was left
  dialogFolder: DialogFolder;
}

/**
 * The desktop over Electron's shell, dialog and menu, with each dialog modal to `window` (the
 * window the call came from), or free-standing when it is null. The app menu pops up in `window`.
 * A dialog opens in the folder the last one was left in (`dialogFolder`), or in Electron's
 * default, Downloads, before the first.
 */
export function createElectronDesktop(
  { dialog, shell, menu, logFilePath, dialogFolder }: ElectronDesktopDeps,
  window: BrowserWindow | null,
): Desktop {
  // the dialog's defaultPath: the last folder, with the file's name in it for a save
  const inLastFolder = (name?: string) => {
    if (dialogFolder.path === null) return name;
    return name === undefined ? dialogFolder.path : path.join(dialogFolder.path, name);
  };
  // what was picked, in its folder: the next dialog opens there
  const leftIn = (picked: string) => {
    dialogFolder.path = path.dirname(picked);
  };
  const showOpen = async (options: OpenDialogOptions) => {
    const defaultPath = inLastFolder();
    const withFolder = defaultPath === undefined ? options : { ...options, defaultPath };
    const result = await (window
      ? dialog.showOpenDialog(window, withFolder)
      : dialog.showOpenDialog(withFolder));
    if (!result.canceled && result.filePaths.length > 0) leftIn(result.filePaths[0]);
    return result;
  };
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
    if (exists) shell.showItemInFolder(filePath);
    else await openFolder(path.dirname(filePath));
  };
  return {
    openFolder,
    showItem,
    showLogFile: () => showItem(logFilePath()),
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
      const options: SaveDialogOptions = { title, defaultPath: inLastFolder(defaultName), filters };
      const result = await (window
        ? dialog.showSaveDialog(window, options)
        : dialog.showSaveDialog(options));
      if (result.canceled || !result.filePath) return null;
      leftIn(result.filePath);
      return result.filePath;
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
