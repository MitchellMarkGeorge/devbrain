import type { MenuItemConstructorOptions } from 'electron';
import type { MenuCommandId, MenuPage } from '@common/ipc/app-events';

// The menu bar as an Electron template: what it lists for the platform and the open workspace.
// What its items do is menu-actions.ts; menu.ts installs it and keeps it in step.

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
}

export interface MenuTemplateOptions {
  platform: NodeJS.Platform;
  appName: string;
  // the developer tools and force reload are shown in development only
  isPackaged: boolean;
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

  const appMenu: MenuItemConstructorOptions = {
    label: appName,
    submenu: [
      { role: 'about' },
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
      // the About item lives in the app menu on macOS
      ...(isMac ? [] : ([{ type: 'separator' }, { role: 'about' }] as const)),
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
