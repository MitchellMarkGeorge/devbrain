import type {
  BrowserWindow,
  Dialog,
  MenuItemConstructorOptions,
  MessageBoxOptions,
} from 'electron';
import type { DevBrain, Workspace } from '@main/core';
import { CoreError } from '@main/core/shared/errors';
import type { AppEventName, AppEvents, MenuCommandId, MenuPage } from '@common/events';
import type { Desktop } from '../ipc/desktop';
import type { UpdateProgress } from '@common/types';
import type { UpdateService } from './updates/service';

// The app's menu bar: the platform's standard menus, plus DevBrain's own commands, of two kinds.
//
// - The window's commands (New Task, New Note, Settings…, Find…, Go to › a page, Import and
//   Export) run in the window: the item sends `app.command` with the keyboard layer's command id,
//   and the window runs that command from its registry, as its keys or buttons would. An import
//   or export there is the Settings buttons' own flow: the same route, which asks for the file,
//   and the same summary dialog, toast and error toast. On Windows and Linux their accelerators
//   show the default keymap's keys; the window's keyboard layer handles those keys itself
//   (registerAccelerator: false), so C and N still type in a field and ⌘K is still Link in the
//   editor. macOS can't show a key without the menu taking it (registerAccelerator is Linux and
//   Windows only), so there these items show none. Sequences (G T) can't be accelerators, so Go
//   to's items show none anywhere. Settings… (⌘,) has no key in the keymap, so the menu owns that
//   one on every platform.
// - The rest (open a workspace folder, sync, show a folder) run in main against core, as their IPC
//   routes would, and core announces what it changed, so the renderer refetches through the
//   ChangeTracker as for any background change.
//
// The template is built from plain state, so tests can check it without Electron; installAppMenu
// rebuilds it whenever the open workspace changes, which enables or disables the commands that
// need one. On Windows the title bar's menu button pops up this same menu (app.showMenu).

// what the menu shows depends on
export interface MenuState {
  // false when DevBrain could not be loaded: every DevBrain command is disabled
  devBrainLoaded: boolean;
  // the open workspace's name, or null when none is open
  workspaceName: string | null;
}

// What each DevBrain command does. None rejects: a failure is shown to the user and logged.
export interface MenuActions {
  // sends a command to the window, to run as its keys would; does nothing without a workspace
  runCommand(command: MenuCommandId): void;
  openWorkspaceFolder(): Promise<void>;
  syncNow(): Promise<void>;
  showWorkspaceFolder(): Promise<void>;
  showDevBrainFolder(): Promise<void>;
  showLogFile(): void;
  // checks for a newer DevBrain now, and says what it found
  checkForUpdates(): Promise<void>;
  // opens the notices of the open source packages DevBrain is built with
  showLicenses(): Promise<void>;
}

export interface MenuTemplateOptions {
  platform: NodeJS.Platform;
  appName: string;
  // the developer tools and force reload are shown in development only
  isPackaged: boolean;
  // false for a copy that never looks for updates (a development build): no Check for Updates…
  canUpdate?: boolean;
  state: MenuState;
  actions: MenuActions;
}

// Finder, Explorer, or the file manager, as each platform names it
function fileManagerName(platform: NodeJS.Platform): string {
  if (platform === 'darwin') return 'Finder';
  if (platform === 'win32') return 'Explorer';
  return 'File Manager';
}

// Go to's pages, in the sidebar's order
const GO_TO: { page: MenuPage; label: string }[] = [
  { page: 'home', label: 'Home' },
  { page: 'focus', label: 'Focus' },
  { page: 'tasks', label: 'Tasks' },
  { page: 'projects', label: 'Projects' },
  { page: 'notes', label: 'Notes' },
  { page: 'calendar', label: 'Calendar' },
  { page: 'integrations', label: 'Integrations' },
  { page: 'trash', label: 'Trash' },
];

export function buildMenuTemplate({
  platform,
  appName,
  isPackaged,
  canUpdate = false,
  state,
  actions,
}: MenuTemplateOptions): MenuItemConstructorOptions[] {
  const isMac = platform === 'darwin';
  const hasWorkspace = state.devBrainLoaded && state.workspaceName !== null;
  const fileManager = fileManagerName(platform);
  // a command's promise never rejects (MenuActions); this only drops it
  const run = (action: () => Promise<void>) => () => action();

  // An item that runs one of the window's commands. `keys` is the default keymap's binding, shown
  // only: the window's keyboard layer handles it (see the top of this file). macOS shows none:
  // Electron's registerAccelerator is Linux and Windows only, and a Mac menu item's key equivalent
  // always fires, before the page sees the key, so C and N would open New Task and New Note while
  // typing, and ⌘K would open Find instead of linking in the editor.
  const command = (
    id: string,
    label: string,
    commandId: MenuCommandId,
    keys?: string,
  ): MenuItemConstructorOptions => ({
    id,
    label,
    enabled: hasWorkspace,
    ...(keys && !isMac ? { accelerator: keys, registerAccelerator: false } : {}),
    click: () => actions.runCommand(commandId),
  });

  // ⌘, opens Settings: the menu's own key, as the keymap has none
  const settingsItem: MenuItemConstructorOptions = {
    id: 'settings',
    label: 'Settings…',
    accelerator: 'CmdOrCtrl+,',
    enabled: hasWorkspace,
    click: () => actions.runCommand('nav.settings'),
  };

  // under About on macOS, in Help elsewhere, where each platform's apps keep it
  const updateItems: MenuItemConstructorOptions[] = canUpdate
    ? [
        {
          id: 'check-for-updates',
          label: 'Check for Updates…',
          click: run(actions.checkForUpdates),
        },
      ]
    : [];

  const appMenu: MenuItemConstructorOptions = {
    label: appName,
    submenu: [
      { role: 'about' },
      ...updateItems,
      { type: 'separator' },
      settingsItem,
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit' },
    ],
  };

  const fileMenu: MenuItemConstructorOptions = {
    label: 'File',
    submenu: [
      command('new-task', 'New Task', 'task.new', 'C'),
      command('new-note', 'New Note', 'note.new', 'N'),
      { type: 'separator' },
      {
        id: 'open-workspace-folder',
        label: 'Open Workspace Folder…',
        accelerator: 'CmdOrCtrl+O',
        enabled: state.devBrainLoaded,
        click: run(actions.openWorkspaceFolder),
      },
      { type: 'separator' },
      {
        id: 'import',
        label: 'Import',
        enabled: hasWorkspace,
        submenu: [
          {
            id: 'import-tasks',
            label: 'Tasks (CSV or JSON)…',
            enabled: hasWorkspace,
            click: () => actions.runCommand('transfer.importTasks'),
          },
          {
            id: 'import-notes',
            label: 'Notes (Markdown)…',
            enabled: hasWorkspace,
            click: () => actions.runCommand('transfer.importNotes'),
          },
        ],
      },
      {
        id: 'export',
        label: 'Export',
        enabled: hasWorkspace,
        submenu: [
          {
            id: 'export-tasks-csv',
            label: 'Tasks as CSV…',
            enabled: hasWorkspace,
            click: () => actions.runCommand('transfer.exportTasksCsv'),
          },
          {
            id: 'export-tasks-json',
            label: 'Tasks as JSON…',
            enabled: hasWorkspace,
            click: () => actions.runCommand('transfer.exportTasksJson'),
          },
          {
            id: 'export-notes',
            label: 'Notes as Markdown…',
            enabled: hasWorkspace,
            click: () => actions.runCommand('transfer.exportNotes'),
          },
        ],
      },
      { type: 'separator' },
      // Settings sits in the app menu on macOS
      ...(isMac ? [] : [settingsItem, { type: 'separator' } as const]),
      isMac ? { role: 'close' } : { role: 'quit' },
    ],
  };

  // the platform's Edit menu (as role: 'editMenu' builds it), with Find… opening search
  const editMenu: MenuItemConstructorOptions = {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      ...(isMac
        ? ([{ role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' }] as const)
        : ([{ role: 'delete' }, { type: 'separator' }, { role: 'selectAll' }] as const)),
      { type: 'separator' },
      command('find', 'Find…', 'search.open', 'CmdOrCtrl+K'),
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    label: 'View',
    submenu: [
      {
        id: 'go-to',
        label: 'Go to',
        enabled: hasWorkspace,
        submenu: GO_TO.map(({ page, label }) => command(`go-to-${page}`, label, `nav.${page}`)),
      },
      { type: 'separator' },
      { role: 'reload' },
      ...(isPackaged ? [] : ([{ role: 'forceReload' }, { role: 'toggleDevTools' }] as const)),
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  };

  const workspaceMenu: MenuItemConstructorOptions = {
    label: 'Workspace',
    submenu: [
      {
        id: 'sync-now',
        label: 'Sync Now',
        accelerator: 'CmdOrCtrl+Shift+S',
        enabled: hasWorkspace,
        click: run(actions.syncNow),
      },
      { type: 'separator' },
      {
        id: 'show-workspace-folder',
        label: `Show Workspace in ${fileManager}`,
        enabled: hasWorkspace,
        click: run(actions.showWorkspaceFolder),
      },
      {
        id: 'show-devbrain-folder',
        label: `Show DevBrain Folder in ${fileManager}`,
        enabled: state.devBrainLoaded,
        click: run(actions.showDevBrainFolder),
      },
    ],
  };

  const helpMenu: MenuItemConstructorOptions = {
    role: 'help',
    submenu: [
      { id: 'show-log-file', label: 'Show Log File', click: () => actions.showLogFile() },
      // the packaged app ships the notices (electron-builder.yml, extraResources)
      ...(isPackaged
        ? [
            {
              id: 'show-licenses',
              label: 'Open Source Licenses',
              click: run(actions.showLicenses),
            },
          ]
        : []),
      // the About item, and Check for Updates… under it, live in the app menu on macOS
      ...(isMac
        ? []
        : ([
            { type: 'separator' },
            ...updateItems,
            { role: 'about' },
          ] as MenuItemConstructorOptions[])),
    ],
  };

  return [
    ...(isMac ? [appMenu] : []),
    fileMenu,
    editMenu,
    viewMenu,
    workspaceMenu,
    { role: 'windowMenu' },
    helpMenu,
  ];
}

// --- Actions --------------------------------------------------------------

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
  // the app's update service: Check for Updates… asks it, and Restart installs what is ready
  updates?: Pick<UpdateService, 'check' | 'install' | 'openDownloadPage'>;
  // the third-party notices shipped in the app's resources, and what opens them (shell.openPath,
  // which resolves with an error message, or '' when it opened)
  licensesPath?: string;
  openPath?: (fullPath: string) => Promise<string>;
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

  // Shows a message with its buttons; resolves with 'action' when the first (the action) was
  // picked, else null
  const ask = async ({ action, ...options }: UpdateMessage): Promise<'action' | null> => {
    const window = deps.window();
    const boxOptions: MessageBoxOptions = {
      type: 'info',
      ...options,
      buttons: action ? [action, 'Later'] : ['OK'],
      defaultId: 0,
      cancelId: action ? 1 : 0,
    };
    const { response } = await (window
      ? deps.dialog.showMessageBox(window, boxOptions)
      : deps.dialog.showMessageBox(boxOptions));
    return action && response === 0 ? 'action' : null;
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

    // What the check found, in a dialog, as the menu has no other place to say it. An update
    // that is downloading says so and no more: the window tells the user when it is ready.
    checkForUpdates: guard('checkForUpdates', async () => {
      if (!deps.updates) return;
      const { progress, currentVersion } = await deps.updates.check();
      const choice = await ask(updateMessage(progress, currentVersion));
      if (choice === null) return;
      if (progress.status === 'ready') await deps.updates.install();
      else await deps.updates.openDownloadPage();
    }),

    showLicenses: guard('showLicenses', async () => {
      if (!deps.licensesPath || !deps.openPath) return;
      const failure = await deps.openPath(deps.licensesPath);
      if (failure !== '') throw new Error('The licences file could not be opened');
    }),
  };
}

// what Check for Updates… says for each outcome; `action` is the button that acts on it
interface UpdateMessage {
  message: string;
  detail?: string;
  action?: string;
}

export function updateMessage(progress: UpdateProgress, currentVersion: string): UpdateMessage {
  switch (progress.status) {
    case 'ready':
      return {
        message: `DevBrain ${progress.version} is ready to install`,
        detail: 'Restart DevBrain to update. It also installs the next time you quit.',
        action: 'Restart',
      };
    case 'downloading':
      return {
        message: `DevBrain ${progress.version} is downloading`,
        detail: 'DevBrain will tell you when it is ready to install.',
      };
    case 'available':
      return {
        message: `DevBrain ${progress.version} is available`,
        detail: `You have ${currentVersion}. This copy doesn't update itself: download the new version from the website.`,
        action: 'Download',
      };
    case 'failed':
      if (progress.reason === 'offline') {
        return {
          message: 'Couldn’t check for updates',
          detail: 'There is no internet connection.',
        };
      }
      return progress.version !== null
        ? {
            message: `DevBrain ${progress.version} couldn’t be installed`,
            detail: 'You can download it from the website instead. The log file has the details.',
            action: 'Download',
          }
        : {
            message: 'Couldn’t check for updates',
            detail: 'Try again later. The log file has the details.',
          };
    default:
      return {
        message: 'DevBrain is up to date',
        detail: `${currentVersion} is the latest version.`,
      };
  }
}

// --- Installing -----------------------------------------------------------

export interface AppMenuDeps {
  setApplicationMenu: (template: MenuItemConstructorOptions[]) => void;
  platform: NodeJS.Platform;
  appName: string;
  isPackaged: boolean;
  canUpdate?: boolean;
  devBrain: Pick<DevBrain, 'currentWorkspace' | 'workspaces'> | null;
  actions: MenuActions;
}

/**
 * Sets the app's menu, and sets it again whenever a workspace opens, closes, or the open one is
 * renamed, so its commands are enabled only while one is open. Returns the function that stops
 * following the workspaces.
 */
export function installAppMenu(deps: AppMenuDeps): () => void {
  const { devBrain } = deps;
  const apply = () =>
    deps.setApplicationMenu(
      buildMenuTemplate({
        platform: deps.platform,
        appName: deps.appName,
        isPackaged: deps.isPackaged,
        canUpdate: deps.canUpdate,
        actions: deps.actions,
        state: {
          devBrainLoaded: devBrain !== null,
          workspaceName: devBrain?.currentWorkspace?.info.name ?? null,
        },
      }),
    );
  apply();
  return devBrain ? devBrain.workspaces.onChange(() => apply()) : () => {};
}
