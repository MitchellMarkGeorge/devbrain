import type { AppScope } from '@main/core';
import { getSetting } from '@main/core/settings';
import type { Logger } from '@main/core/shared/logger';
import { createUpdateScope, noUpdates, type Updater, type UpdateScope } from '@main/core/updates';
import { createElectronUpdater, updateMode, type UpdaterLogger } from './electron';
import { scheduleUpdateChecks } from './schedule';

// where a copy that can't install an update sends the user for it
export const DOWNLOAD_PAGE_URL = 'https://devbrainapp.dev/download';

export interface AppUpdatesOptions {
  app: { isPackaged: boolean; getVersion(): string };
  platform: NodeJS.Platform;
  // process.env.APPIMAGE
  appImage: string | undefined;
  // The app's scope: the updates announce on its changes, and its settings say whether to look.
  // Null when DevBrain could not be loaded: there is no setting then, and updates stay on, as a
  // newer version may be what fixes it
  appScope: AppScope | null;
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
 * What the app's updates work with (core/updates), with the checks started on their schedule
 * while the automaticUpdates setting is on. A development build, or one whose updater can't be
 * made, gets a scope that never looks, so the rest of the app has one either way.
 */
export async function startAppUpdates(options: AppUpdatesOptions): Promise<UpdateScope> {
  const { app, appScope, logger } = options;
  const currentVersion = app.getVersion();
  const mode = updateMode({
    isPackaged: app.isPackaged,
    platform: options.platform,
    appImage: options.appImage,
  });
  const shared = { app: appScope ?? undefined, logger };
  // the version running, in every log: the first thing a bug report needs
  logger.info(`DevBrain ${currentVersion} updates=${mode}`);
  if (mode === 'none') return noUpdates(currentVersion, shared);
  let updater: Updater;
  try {
    updater = await (options.createUpdater ?? createElectronUpdater)(options.platform, logger);
  } catch (error) {
    logger.error('Could not set up updates', error);
    return noUpdates(currentVersion, shared);
  }
  const updates = createUpdateScope({
    ...shared,
    updater,
    mode,
    currentVersion,
    isOnline: options.isOnline,
    beforeInstall: options.beforeInstall,
    openDownloadPage: () => options.openExternal(DOWNLOAD_PAGE_URL),
  });
  scheduleUpdateChecks(updates, {
    automatic: () => appScope === null || getSetting(appScope, 'settings.general.automaticUpdates'),
    onAutomaticChange: appScope
      ? (listener) =>
          appScope.changes.add((change) => {
            if (change.area === 'settings') listener();
          })
      : undefined,
  });
  return updates;
}
