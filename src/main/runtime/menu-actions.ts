import type { BrowserWindow, Dialog, MessageBoxOptions } from 'electron';
import type { DevBrain, Workspace } from '@main/core';
import { CoreError } from '@main/core/shared/errors';
import type { AppEventName, AppEvents } from '@common/ipc/app-events';
import type { Desktop } from '../ipc/desktop';
import { MenuActions } from './menu-template';

// What the menu bar's items do: commands sent to the window, and the ones main runs itself, with
// their dialogs modal to the focused window.

export interface MenuActionDeps {
  // null when DevBrain could not be loaded
  devBrain: DevBrain | null;
  // the window the dialogs are modal to, and commands and reports go to: the focused one when a
  // command runs, or null
  window: () => BrowserWindow | null;
  // sends an event to that window, showing it first if it is hidden; nothing without a window
  send: <K extends AppEventName>(
    window: BrowserWindow | null,
    name: K,
    payload: AppEvents[K],
  ) => void;
  // the file manager and the system dialogs, modal to that window
  desktop: (window: BrowserWindow | null) => Desktop;
  dialog: Pick<Dialog, 'showMessageBox'>;
  // shows the log file in the file manager
  showItemInFolder: (fullPath: string) => void;
  logFilePath: () => string;
  logger: { warn(...params: unknown[]): void };
}

// the open workspace changed while a dialog was up (from the renderer, or another command)
class WorkspaceSwitchedError extends Error {
  constructor() {
    super('The workspace was closed or switched before the command could run.');
    this.name = 'WorkspaceSwitchedError';
  }
}

export function createMenuActions(deps: MenuActionDeps): MenuActions {
  const { devBrain, logger } = deps;

  const showMessage = async (options: MessageBoxOptions) => {
    const window = deps.window();
    await (window
      ? deps.dialog.showMessageBox(window, options)
      : deps.dialog.showMessageBox(options));
  };

  // Runs a command, showing its failure: core's message for a core error, else a generic one,
  // with only the error's class logged, as listeners do.
  const guard = (name: string, command: () => Promise<void>) => async (): Promise<void> => {
    try {
      await command();
    } catch (error) {
      const errorName = error instanceof Error ? error.name : typeof error;
      logger.warn(`Menu command ${name} failed error=${errorName}`);
      const detail =
        error instanceof CoreError || error instanceof WorkspaceSwitchedError
          ? error.message
          : 'Something went wrong. The log file has the details.';
      await showMessage({ type: 'error', message: 'The command failed', detail }).catch(
        () => undefined,
      );
    }
  };

  const desktop = () => deps.desktop(deps.window());

  const currentWorkspace = (): Workspace => {
    const workspace = devBrain?.currentWorkspace;
    if (!workspace) throw new WorkspaceSwitchedError();
    return workspace;
  };

  return {
    runCommand: (command) => {
      const workspace = devBrain?.currentWorkspace;
      if (!workspace) return;
      deps.send(deps.window(), 'app.command', { command, workspaceId: workspace.info.id });
    },

    // asks for a folder, adds it as a workspace, and opens it, remembering it as the last one
    // (as the workspaces.importFolder and workspaces.open routes do in turn)
    openWorkspaceFolder: guard('openWorkspaceFolder', async () => {
      if (!devBrain) return;
      const folder = await desktop().chooseFolder({
        title: 'Open Workspace Folder',
        buttonLabel: 'Open',
      });
      if (folder === null) return;
      const entry = await devBrain.workspaces.import(folder);
      await devBrain.workspaces.open(entry.id);
      devBrain.settings.set('state.lastWorkspaceId', entry.id);
    }),

    // every enabled source, with the reconcile pass; how each ended shows in the sync status
    syncNow: guard('syncNow', () => currentWorkspace().sync.syncNow()),

    showWorkspaceFolder: guard('showWorkspaceFolder', () =>
      desktop().openFolder(currentWorkspace().info.path),
    ),

    showDevBrainFolder: guard('showDevBrainFolder', async () => {
      if (devBrain) await desktop().openFolder(devBrain.path);
    }),

    showLogFile: () => deps.showItemInFolder(deps.logFilePath()),
  };
}
