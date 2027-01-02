import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  Menu,
  nativeTheme,
  net,
  Notification,
  powerMonitor,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
} from 'electron';
import { DRAWN_MACOS_FRAME_ARG, IPC_EVENT_PREFIX } from '@common/ipc/constants';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import log from 'electron-log';
import os from 'node:os';
import { closeApp, type AppScope, type WorkspaceOptions } from '@main/core';
import { getSetting } from '@main/core/settings';
import type { UpdateScope } from '@main/core/updates';
import { createSafeStorageCipher } from './runtime/safe-storage-cipher';
import { migrationsPath } from './runtime/migrations';
import { openElectronSettingsStore } from './runtime/settings-store';
import { loadDevBrain } from './runtime/start';
import { configureLogging } from './runtime/logging';
import { closeBeforeQuit, forwardSyncTriggers, holdSingleInstance } from './runtime/lifecycle';
import { initialRoute, saveLastPageOnClose, type LastPages } from './runtime/last-page';
import { createElectronDesktop } from './runtime/desktop';
import { createMenuActions, installAppMenu } from './runtime/menu';
import { applyTheme, windowBackground } from './runtime/theme';
import { keepTrafficLights, repaintChrome, windowChrome } from './runtime/window-chrome';
import { followLaunchAtLogin, supportsLoginItem } from './runtime/login-item';
import { hardenWebContents, isAppSender, restrictPermissions } from './runtime/security';
import { APP_PAGE_URL, APP_SCHEME_PRIVILEGES, serveApp } from './runtime/app-protocol';
import { identifyAppForNotifications, showRemindersAsNotifications } from './runtime/reminders';
import { attachRouter } from './ipc/server';
import { attachInitialLoadContext, initialLoadContext } from './ipc/initial-load-context';
import { ChangeTracker } from './ipc/changes';
import { appRouter } from './ipc/router';
import { createContext } from './ipc/context';
import { attachContextMenu } from './runtime/context-menu';
import { startAppUpdates } from './runtime/updates';
import {
  loadWindowState,
  MIN_WINDOW_SIZE,
  restoredWindow,
  saveWindowState,
  trackWindowState,
  WINDOW_STATE_FILE,
} from './runtime/window-state';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// the repository, in development: dist/main is two levels down
const REPO_ROOT = path.join(__dirname, '../..');
// The app's icon (npm run icons), for development, where Electron would show its own. The packaged
// app gets its icons from electron-builder (build/).
const DEV_ICON = path.join(REPO_ROOT, 'build/icon.png');

loadDevelopmentEnv();

// The app's page: the Vite server in development, else the built renderer served on the app's own
// scheme, devbrainapp://app/ (src/main/runtime/app-protocol.ts), never file://. The only
// content DevBrain trusts (src/main/runtime/security.ts): IPC from anything else is refused, and it
// alone is granted a permission. An empty VITE_DEV_SERVER_URL (e2e sets one) is no dev server.
const APP_RENDERER_ROOT = path.join(__dirname, '../renderer');
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || null;
const APP_URL = DEV_SERVER_URL ?? APP_PAGE_URL;
// the app's scheme gets its privileges (an origin, a secure context) before `ready`, as Electron
// requires; it is served once ready (whenReady below)
protocol.registerSchemesAsPrivileged([APP_SCHEME_PRIVILEGES]);
// before anything logs, so startup errors reach the file too (runtime/logging.ts)
configureLogging(log, app, REPO_ROOT);

// One DevBrain at a time (runtime/lifecycle.ts): a later launch quits at once, and this one shows
// its window instead
const isOnlyInstance = holdSingleInstance(app, () => showMainWindow());

// Windows shows a notification only from an app it knows by its ID (runtime/reminders.ts): set
// before any reminder or test notification is shown
identifyAppForNotifications(app, process.platform, process.execPath);

// The repository's .env, in development only. A packaged app ships no .env: the OAuth client values
// are inlined at build time (vite/main.config.ts), DEVBRAIN_PATH has a default, and every other
// variable main reads is for development.
// dotenvx is required here, from the repository's node_modules, rather than imported: an import
// would bundle it and what it depends on (a third of dist/main/index.js) into an app that never
// calls it (vite/main.config.ts leaves it external, and electron-builder.yml doesn't ship it).
function loadDevelopmentEnv() {
  if (app.isPackaged) return;
  const dotenvx = createRequire(import.meta.url)(
    '@dotenvx/dotenvx',
  ) as typeof import('@dotenvx/dotenvx');
  dotenvx.config({ path: path.join(REPO_ROOT, '.env') });
}

// where electron-log writes: the menu's Show Log File, and app.showLogFile
const logFilePath = () => log.transports.file.getFile().path;

const desktopDeps = {
  dialog,
  shell,
  menu: Menu,
  logFilePath,
  notifications: {
    isSupported: () => Notification.isSupported(),
    create: (options: { title: string; body: string }) => new Notification(options),
  },
  platform: process.platform,
  logger: log.scope('reminders'),
};

// --- DevBrain -------------------------------------------------------------
const devBrainLog = log.scope('devbrain');

// The DevBrain folder: in development the one `npm run seed:dev` fills (DEV_PATH, relative to the
// repository, as the seed script reads it), else DEVBRAIN_PATH or ~/.devbrain.
function devBrainRootPath(): string {
  if (!app.isPackaged) return path.resolve(REPO_ROOT, process.env.DEV_PATH ?? '.dev');
  return process.env.DEVBRAIN_PATH ?? path.join(os.homedir(), '.devbrain');
}

// Opens the DevBrain folder, and no workspace yet: the window opens on the last workspace's route,
// and the renderer opens the workspace its route names (runtime/last-page.ts, initialRoute).
// Null when there is no DevBrain folder in development, or the folder is invalid. Never rejects: a
// failure is logged, and the window stays up.
async function loadCore(): Promise<AppScope | null> {
  try {
    return await loadDevBrain({
      rootPath: devBrainRootPath(),
      createIfMissing: app.isPackaged,
      settingsStore: openElectronSettingsStore,
      logger: devBrainLog,
    });
  } catch (error) {
    devBrainLog.error('Loading DevBrain failed', error);
    return null;
  }
}

// What every workspace is built with. Handed only to what opens, creates or imports one: the IPC
// context, for those routes (src/main/ipc/procedures.ts), and the menu's Open Workspace Folder…
// Used only after `ready`: net.fetch and safeStorage's async API are only usable from then.
function createWorkspaceOptions(): WorkspaceOptions {
  return {
    migrationsPath: migrationsPath({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      repoRoot: REPO_ROOT,
      override: process.env.DB_MIGRATIONS_PATH,
    }),
    // the key stays in the OS keychain; in development the seed script's dev blobs are read too
    cipher: createSafeStorageCipher(safeStorage, { readDevBlobs: !app.isPackaged }),
    // Chromium's network stack: honours the system proxy (PAC files included) and the OS
    // certificate store, which Node's fetch does not
    fetch: (url, init) => net.fetch(url, init),
    openExternal: (url) => shell.openExternal(url),
    logger: log.scope('sync'),
  };
}

// --- IPC ------------------------------------------------------------------
const ipcLog = log.scope('ipc');

// What core changes, as the entities the renderer refetches for: in each mutation's response,
// and pushed to every window for the rest (src/main/ipc/changes.ts)
const changeTracker = new ChangeTracker((name, payload, skipWindow) => {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win.webContents === skipWindow) continue;
    win.webContents.send(`${IPC_EVENT_PREFIX}${name}`, payload);
  }
});

// The typed router (src/main/ipc/router.ts); the renderer reaches it through the generic bridge in
// src/preload/index.ts. Attached before the window is created, so its first calls find it.
function attachIpc(
  appScope: AppScope | null,
  workspaceOptions: WorkspaceOptions,
  updates: UpdateScope,
) {
  attachRouter(appRouter, {
    isTrustedSender: (event) => isAppSender(event, APP_URL),
    // the dialogs are modal to the window the call came from
    createContext: (call) =>
      createContext({
        ...call,
        app: appScope,
        workspaceOptions,
        desktop: createElectronDesktop(
          desktopDeps,
          BrowserWindow.fromWebContents(call.event.sender),
        ),
        updates,
        log: ipcLog,
      }),
    changeTracker,
    // Every failure, once, with the code the renderer gets. An expected one (not_found,
    // invalid_input, …) is the renderer's to show; anything internal is a bug, logged with the
    // original error
    onError: ({ path, error, shape }) => {
      const { code } = shape.data;
      if (code === 'internal') ipcLog.error(`IPC call ${path} failed`, error.cause ?? error);
      else ipcLog.warn(`IPC call ${path} failed error=${code}`);
    },
  });
  // what each page load renders first, read fresh every time (src/main/ipc/initial-load-context.ts)
  attachInitialLoadContext(
    () => initialLoadContext(appScope),
    (error) => ipcLog.error('Building the initial load context failed', error),
    (event) => isAppSender(event, APP_URL),
  );
}

// --- Window ---------------------------------------------------------------
// The app's one window. On macOS, closing it hides it instead, as the app keeps running with no
// window: clicking the Dock icon shows it again as it was, with nothing to reload or refetch.
let mainWindow: BrowserWindow | null = null;
// set once the app starts quitting, when a close really closes
let quitting = false;
// set once startup has made the first window: a launch before that waits for it
let started = false;
// what the window's first route is read from: DevBrain, and the last page seen in each workspace
let loadedApp: AppScope | null = null;
let lastPages: LastPages | undefined;

// where the window's size and position are kept from one launch to the next (window-state.ts):
// this computer's userData folder, never the DevBrain folder, which can move to another computer
const windowStateLog = log.scope('window-state');
const windowStateFile = () => path.join(app.getPath('userData'), WINDOW_STATE_FILE);

function createWindow() {
  // as the window was last time, on the displays there are now; the default size, centred, else
  const stateFile = windowStateFile();
  const restored = restoredWindow(
    loadWindowState(stateFile),
    screen.getAllDisplays().map((display) => display.workArea),
    process.platform,
  );
  const win = new BrowserWindow({
    ...restored.bounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    show: false,
    // the theme's background, so the window never shows white before the page paints
    backgroundColor: windowBackground(nativeTheme),
    // the title bar and taskbar on Windows and Linux; macOS takes the Dock's (see whenReady)
    ...(app.isPackaged ? {} : { icon: DEV_ICON }),
    // the page draws the title bar on macOS and Windows; Linux keeps the system's
    // (src/main/runtime/window-chrome.ts)
    ...windowChrome(process.platform, nativeTheme),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      // `--window-frame=macos` (the website's screenshots, e2e/screenshots): the page draws the
      // macOS title bar with its traffic lights, whatever system it runs on. Only the drawing
      // changes: the window, its frame and its defences are the platform's own.
      ...(app.commandLine.getSwitchValue('window-frame') === 'macos'
        ? { additionalArguments: [DRAWN_MACOS_FRAME_ARG] }
        : {}),
      contextIsolation: true,
      // sandbox: true is the secure default. It requires the preload to be
      // CommonJS (built to index.cjs). The renderer reaches the main process
      // only through the contextBridge in src/preload/index.ts.
      sandbox: true,
      nodeIntegration: false,
    },
  });

  win.on('ready-to-show', () => {
    // maximize shows the window too, which is why it waits for the page
    if (restored.maximized) win.maximize();
    win.show();
    if (restored.fullScreen) win.setFullScreen(true);
  });
  trackWindowState(win, (state) =>
    saveWindowState(stateFile, state, (error) =>
      windowStateLog.warn('Could not save the window state', error),
    ),
  );
  keepTrafficLights(win, process.platform);
  win.on('close', (event) => {
    if (process.platform !== 'darwin' || quitting) return;
    event.preventDefault();
    win.hide();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  mainWindow = win;
  // right-click: spelling suggestions, the edit commands and Copy Link (runtime/context-menu.ts)
  attachContextMenu(win, {
    buildMenu: (template) => Menu.buildFromTemplate(template),
    writeClipboard: (text) => clipboard.writeText(text),
    isPackaged: app.isPackaged,
  });

  // The route names the workspace the page opens (docs/renderer/routing.md): the one open last
  // time, on its last page when "Reopen last page" is on, or onboarding. The renderer's hash
  // history reads it from the URL's hash; a reload keeps it.
  const url = new URL(APP_URL);
  url.hash = initialRoute(loadedApp, lastPages);
  win.loadURL(url.toString());
  if (DEV_SERVER_URL !== null) win.webContents.openDevTools({ mode: 'detach' });
}

// Brings the window forward: restored if minimised, shown if hidden (macOS hides it on close), or
// made again if it is gone. Before startup has made the first one, there is nothing to do: it is
// about to show.
function showMainWindow() {
  if (mainWindow === null || mainWindow.isDestroyed()) {
    if (started) createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// --- Theme ----------------------------------------------------------------
// Follows the theme setting from startup on, before the window is made, so it opens in the
// setting's colours. Without DevBrain there is no setting, and the system's appearance is used.
function followThemeSetting(appScope: AppScope | null) {
  applyTheme(nativeTheme, appScope ? getSetting(appScope, 'settings.theme') : 'system');
  appScope?.changes.add((change) => {
    if (change.area === 'settings') applyTheme(nativeTheme, change.settings.theme);
  });
  // a new theme setting, or the system switching appearance while it is 'system': the window's
  // background, and the controls Windows draws over the page, follow it
  nativeTheme.on('updated', () => {
    if (mainWindow !== null) repaintChrome(mainWindow, process.platform, nativeTheme);
  });
}

// --- Launch at login ------------------------------------------------------
// The general.launchOnStartup setting registers DevBrain as an OS login item
// (src/main/runtime/login-item.ts). Not in development, nor on Linux, which Electron doesn't cover.
function followLaunchAtLoginSetting(appScope: AppScope | null) {
  if (appScope === null || !supportsLoginItem(process.platform, app.isPackaged)) return;
  followLaunchAtLogin(app, appScope, log.scope('login-item'));
}

// --- Updates --------------------------------------------------------------
// Looks for a newer DevBrain on its schedule, downloads it and installs it on a restart or the
// next quit (core/updates, on the schedule of src/main/runtime/updates; docs/releasing.md). A development
// build never looks.
function startUpdates(appScope: AppScope | null): Promise<UpdateScope> {
  return startAppUpdates({
    app,
    platform: process.platform,
    appImage: process.env.APPIMAGE,
    appScope,
    isOnline: () => net.isOnline(),
    // Restart to update: the workspace closes first, as for any quit (closeBeforeQuit then finds
    // nothing left to close). `quitting` lets the window close on macOS, where Electron's updater
    // closes every window before it quits, and a window that only hid would stop the install.
    // The new version starts while this one is still quitting, so it needs the single-instance
    // lock given up first, or it would hand over to this one and quit.
    beforeInstall: async () => {
      quitting = true;
      if (appScope !== null) await closeApp(appScope);
      app.releaseSingleInstanceLock();
    },
    openExternal: (url) => shell.openExternal(url),
    logger: log.scope('updates'),
  });
}

// --- Security -------------------------------------------------------------
// Every web contents stays on the app's page and opens no windows or webviews, and only the app's
// page is granted a permission (src/main/runtime/security.ts, docs/security/electron.md). Set before
// the window is made, so it applies to its first load.
app.on('web-contents-created', (_event, contents) => hardenWebContents(contents));

// --- Reminders ----------------------------------------------------------
// The open workspace's reminders, checked each minute and on waking, as the system's notifications
// (src/main/runtime/reminders.ts), while DevBrain runs: on macOS that is with the window closed too, until the app quits. A click
// shows the window on what the reminder is about.
function attachReminders(appScope: AppScope) {
  showRemindersAsNotifications(appScope, {
    isSupported: () => Notification.isSupported(),
    createNotification: (options) => new Notification(options),
    openInWindow: (workspaceId, target) => {
      showMainWindow();
      if (mainWindow === null || mainWindow.isDestroyed()) return;
      mainWindow.webContents.send(`${IPC_EVENT_PREFIX}reminder.open`, { workspaceId, target });
    },
    powerMonitor,
    logger: log.scope('reminders'),
  });
}

// --- Menu ---------------------------------------------------------------
// The menu bar (src/main/runtime/menu.ts): its commands run in main, with their dialogs modal to
// the focused window. Set after DevBrain has loaded, so it follows the open workspace.
function attachMenu(appScope: AppScope | null, workspaceOptions: WorkspaceOptions) {
  const focusedWindow = () => BrowserWindow.getFocusedWindow() ?? mainWindow;
  installAppMenu({
    setApplicationMenu: (template) => Menu.setApplicationMenu(Menu.buildFromTemplate(template)),
    platform: process.platform,
    appName: app.name,
    isPackaged: app.isPackaged,
    app: appScope,
    actions: createMenuActions({
      app: appScope,
      workspaceOptions,
      licensesPath: path.join(process.resourcesPath, 'THIRD-PARTY-NOTICES.txt'),
      openPath: (fullPath) => shell.openPath(fullPath),
      window: focusedWindow,
      desktop: (win) => createElectronDesktop(desktopDeps, win),
      // a command or a report shows the window first: on macOS the menu stays when it is hidden
      send: (win, name, payload) => {
        if (win === null || win.isDestroyed()) return;
        if (win === mainWindow) showMainWindow();
        win.webContents.send(`${IPC_EVENT_PREFIX}${name}`, payload);
      },
      dialog,
      showItemInFolder: (fullPath) => shell.showItemInFolder(fullPath),
      logFilePath,
      logger: log.scope('menu'),
    }),
  });
}

// --- App lifecycle --------------------------------------------------------
// No default menu: DevBrain sets its own (attachMenu) before the window is made, so Electron's
// would only be built at startup and replaced. Set before ready, which is when Electron makes it
// (https://www.electronjs.org/docs/latest/tutorial/performance).
Menu.setApplicationMenu(null);

// Startup, in order: load DevBrain; attach everything that follows it, before anything starts;
// then create the window, whose first calls find the router. The window opens on the last
// workspace's route and the renderer opens it (under its splash), so a slow open never holds the
// window back.
app.whenReady().then(async () => {
  // another instance runs: this one is quitting, and opens nothing
  if (!isOnlyInstance) return;
  if (!app.isPackaged) app.dock?.setIcon(DEV_ICON);
  restrictPermissions(session.defaultSession, APP_URL);
  // the built renderer, from the asar when packaged; the dev server serves its own
  if (DEV_SERVER_URL === null) serveApp(protocol, APP_RENDERER_ROOT, (url) => net.fetch(url));

  const appScope = await loadCore();
  loadedApp = appScope;
  const workspaceOptions = createWorkspaceOptions();
  const updates = await startUpdates(appScope);
  attachIpc(appScope, workspaceOptions, updates);
  if (appScope !== null) {
    // before the last workspace opens, so the tracker follows it from the start
    changeTracker.watch(appScope);
    // "Reopen last page": the page the window was on when the workspace closed, quitting included
    lastPages = saveLastPageOnClose(app, appScope);
    // Holds the quit until DevBrain has closed. A close waits for a workspace still opening, as
    // they run one at a time (core/workspace/order.ts)
    closeBeforeQuit(app, () => closeApp(appScope), devBrainLog);
    // window focus and system resume sync the workspace open at the time, if any
    forwardSyncTriggers({ app, powerMonitor }, appScope, devBrainLog);
    // before the last workspace opens, so its first reminders are shown
    attachReminders(appScope);
  } else {
    // DevBrain didn't load: only the updates change, on a stream of their own
    changeTracker.watch({ open: new Map(), changes: updates.changes });
  }

  attachMenu(appScope, workspaceOptions);
  followThemeSetting(appScope);
  followLaunchAtLoginSetting(appScope);
  createWindow();
  started = true;
  // the Dock icon on macOS: shows the hidden window, or makes one if it is gone
  app.on('activate', showMainWindow);
});

// The first before-quit is held while DevBrain closes (closeBeforeQuit), and the window stays up
// meanwhile; the window closes for real on the quit that follows.
app.on('before-quit', () => {
  quitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
