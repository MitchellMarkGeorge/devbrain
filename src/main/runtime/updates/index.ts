import type { DevBrain } from '@main/core';
import type { Logger } from '@main/core/shared/logger';
import { createElectronUpdater, updateMode, type UpdaterLogger } from './electron';
import { noUpdates, UpdateService, type Updater } from './service';

export { UpdateService, noUpdates } from './service';
export type { UpdateChange } from './service';

// where a copy that can't install an update sends the user for it
export const DOWNLOAD_PAGE_URL = 'https://devbrainapp.dev/download';

export interface AppUpdatesOptions {
  app: { isPackaged: boolean; getVersion(): string };
  platform: NodeJS.Platform;
  // process.env.APPIMAGE
  appImage: string | undefined;
  // null when DevBrain could not be loaded: there is no setting then, and updates stay on, as a
  // newer version may be what fixes it
  settings: Pick<DevBrain['settings'], 'get' | 'onChange'> | null;
  // Electron's net.isOnline
  isOnline: () => boolean;
  beforeInstall: () => Promise<void>;
  // Electron's shell.openExternal
  openExternal: (url: string) => Promise<void>;
  logger: Logger & UpdaterLogger;
  // electron-updater's by default
  createUpdater?: typeof createElectronUpdater;
}

/**
 * The app's update service, started: checking on its schedule while the automaticUpdates setting
 * is on. A development build, or one whose updater can't be made, gets a service that never
 * looks, so the rest of the app has one either way.
 */
export async function startAppUpdates(options: AppUpdatesOptions): Promise<UpdateService> {
  const { app, settings, logger } = options;
  const currentVersion = app.getVersion();
  const mode = updateMode({
    isPackaged: app.isPackaged,
    platform: options.platform,
    appImage: options.appImage,
  });
  // the version running, in every log: the first thing a bug report needs
  logger.info(`DevBrain ${currentVersion} updates=${mode}`);
  if (mode === 'none') return noUpdates(currentVersion);
  let updater: Updater;
  try {
    updater = await (options.createUpdater ?? createElectronUpdater)(
      mode,
      options.platform,
      logger,
    );
  } catch (error) {
    logger.error('Could not set up updates', error);
    return noUpdates(currentVersion);
  }
  const service = new UpdateService({
    updater,
    mode,
    currentVersion,
    automatic: () => settings?.get('settings.general.automaticUpdates') ?? true,
    onAutomaticChange: settings ? (listener) => settings.onChange(listener) : undefined,
    isOnline: options.isOnline,
    beforeInstall: options.beforeInstall,
    openDownloadPage: () => options.openExternal(DOWNLOAD_PAGE_URL),
    logger,
  });
  service.start();
  return service;
}
