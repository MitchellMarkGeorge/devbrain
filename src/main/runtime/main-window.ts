import { app, BrowserWindow, clipboard, Menu, nativeTheme, screen } from 'electron';
import { DRAWN_MACOS_FRAME_ARG } from '@common/ipc/constants';
import { attachContextMenu } from './context-menu';
import { windowBackground } from './theme';
import { keepTrafficLights, windowChrome } from './window-chrome';
import {
  loadWindowState,
  MIN_WINDOW_SIZE,
  restoredWindow,
  saveWindowState,
  trackWindowState,
} from './window-state';

// The app's one window. On macOS, closing it hides it instead, as the app keeps running with no
// window: clicking the Dock icon shows it again as it was, with nothing to reload or refetch.

export interface MainWindowOptions {
  // the app's page: the Vite server in development, else the app's own scheme
  appUrl: string;
  // development with a dev server: the DevTools open beside the window
  openDevTools: boolean;
  // The app's icon, for development, where Electron would show its own: the title bar and taskbar
  // on Windows and Linux (macOS takes the Dock's). Null when packaged.
  devIcon: string | null;
  preloadPath: string;
  // where the window's size and position are kept from one launch to the next (window-state.ts)
  stateFile: () => string;
  // the route the window opens on, read each time one is made (runtime/last-page.ts)
  initialRoute: () => string;
  logger: { warn: (message: string, error: unknown) => void };
}

export interface MainWindow {
  // Makes the window and loads the app's page. Startup calls it once; `show` makes another only
  // after that, when the first is gone.
  create(): void;
  // Brings the window forward: restored if minimised, shown if hidden (macOS hides it on close),
  // or made again if it is gone. Before startup has made the first one, there is nothing to do:
  // it is about to show.
  show(): void;
  // the window, or null while there is none
  current(): BrowserWindow | null;
  // from now on a close really closes: called once the app starts quitting
  allowClose(): void;
}

export function createMainWindow(options: MainWindowOptions): MainWindow {
  let mainWindow: BrowserWindow | null = null;
  // set once the app starts quitting, when a close really closes
  let quitting = false;
  // set once startup has made the first window: a launch before that waits for it
  let started = false;

  function create() {
    // as the window was last time, on the displays there are now; the default size, centred, else
    const stateFile = options.stateFile();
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
      ...(options.devIcon === null ? {} : { icon: options.devIcon }),
      // the page draws the title bar on macOS and Windows; Linux keeps the system's
      // (src/main/runtime/window-chrome.ts)
      ...windowChrome(process.platform, nativeTheme),
      webPreferences: {
        preload: options.preloadPath,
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
        options.logger.warn('Could not save the window state', error),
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

    // The renderer's hash history reads the route from the URL's hash; a reload keeps it.
    const url = new URL(options.appUrl);
    url.hash = options.initialRoute();
    win.loadURL(url.toString());
    if (options.openDevTools) win.webContents.openDevTools({ mode: 'detach' });
    started = true;
  }

  function show() {
    if (mainWindow === null || mainWindow.isDestroyed()) {
      if (started) create();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }

  return {
    create,
    show,
    current: () => mainWindow,
    allowClose: () => {
      quitting = true;
    },
  };
}
