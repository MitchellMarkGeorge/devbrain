import type { AppUpdater } from 'electron-updater';
import type { UpdateMode } from '@common/types';
import type { UpdateCheck, Updater } from './service';

// The Updater the app runs with: electron-updater, reading this repository's GitHub releases
// (the address electron-builder wrote into resources/app-update.yml, from `publish` in
// electron-builder.yml). docs/releasing.md ("Updates") says what each platform does.

export interface UpdateModeOptions {
  // app.isPackaged
  isPackaged: boolean;
  platform: NodeJS.Platform;
  // process.env.APPIMAGE: the AppImage's own path, set by its launcher
  appImage: string | undefined;
}

/**
 * How this copy gets a newer version. A development build never looks. macOS and Windows install
 * it themselves, as an AppImage does (it replaces its own file). Any other Linux copy was
 * installed by the system's package manager (the .deb), which a user without administrator rights
 * can't run: it only says a newer version is out.
 */
export function updateMode({ isPackaged, platform, appImage }: UpdateModeOptions): UpdateMode {
  if (!isPackaged) return 'none';
  if (platform === 'darwin' || platform === 'win32') return 'install';
  return appImage ? 'install' : 'notify';
}

// electron-updater adds a header to every request with an id it makes up once per installed copy
// and keeps (`x-user-staging-id`, for rolling a release out to a share of copies, which DevBrain
// doesn't do). It would let the release host tell one copy's checks from another's, so every copy
// sends the same value in its place: a request says the version asked for and nothing about who
// asks (website/src/pages/privacy.md).
export const ANONYMOUS_HEADERS = { 'x-user-staging-id': '00000000-0000-0000-0000-000000000000' };

// the part of electron-updater's logger interface it calls
export interface UpdaterLogger {
  info(message?: unknown): void;
  warn(message?: unknown): void;
  error(message?: unknown): void;
  debug?(message: string): void;
}

/**
 * electron-updater's updater for the platform, configured for UpdateService: it downloads only
 * when asked (the service decides, by mode), installs a downloaded update when the app quits, and
 * never goes back a version. The class is picked here, not by electron-updater's `autoUpdater`,
 * which reads resources/package-type and so depends on the order the Linux targets were built in.
 *
 * What it verifies before installing: the file's SHA-512 against the release's index on every
 * platform; on Windows also that the installer is signed by the publisher this copy was
 * (`publisherName`, written into app-update.yml by a signed build); on macOS Squirrel refuses an
 * update whose code signature doesn't match the running app's.
 */
export async function createElectronUpdater(
  mode: Exclude<UpdateMode, 'none'>,
  platform: NodeJS.Platform,
  logger: UpdaterLogger,
): Promise<Updater> {
  // imported here: it reads Electron's app when it loads, and a development build never needs it
  const { AppImageUpdater, DebUpdater, MacUpdater, NsisUpdater } = await import('electron-updater');
  const updater: AppUpdater =
    platform === 'darwin'
      ? new MacUpdater()
      : platform === 'win32'
        ? new NsisUpdater()
        : mode === 'install'
          ? new AppImageUpdater()
          : new DebUpdater();
  updater.logger = logger;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = mode === 'install';
  updater.allowDowngrade = false;
  updater.requestHeaders = ANONYMOUS_HEADERS;
  // electron-updater rejects the promises and emits `error` as well; unheard, Node would throw it
  updater.on('error', () => {});
  return adaptUpdater(updater);
}

/** electron-updater's AppUpdater as the Updater UpdateService drives. */
export function adaptUpdater(
  updater: Pick<AppUpdater, 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall' | 'on' | 'off'>,
): Updater {
  return {
    async check(): Promise<UpdateCheck | null> {
      const result = await updater.checkForUpdates();
      if (result === null) return null;
      return { version: result.updateInfo.version, available: result.isUpdateAvailable };
    },
    async download(onProgress) {
      const report = ({ percent }: { percent: number }) => onProgress(percent);
      updater.on('download-progress', report);
      try {
        await updater.downloadUpdate();
      } finally {
        updater.off('download-progress', report);
      }
    },
    // silently on Windows (no installer window), and the new version starts when it is done
    quitAndInstall: () => updater.quitAndInstall(true, true),
  };
}
