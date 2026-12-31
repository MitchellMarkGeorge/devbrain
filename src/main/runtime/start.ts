import type { WorkspaceId } from '@common/ids';
import { openApp, type AppScope, type OpenSettingsStore } from '@main/core';
import { getSetting } from '@main/core/settings';
import { getWorkspace } from '@main/core/workspace';
import { DevBrainFolderError } from '@main/core/shared/errors';
import type { Logger as CoreLogger } from '@main/core/shared/logger';

export interface LoadDevBrainOptions {
  // the DevBrain folder: settings.json, workspaces.json and the workspaces
  rootPath: string;
  // Creates a DevBrain folder when there is none (or only an empty directory), as on the packaged
  // app's first run. Off in development, where the folder comes from `npm run seed:dev`.
  createIfMissing: boolean;
  // opens the folder's settings file: electron-store in the app
  settingsStore: OpenSettingsStore;
  logger: CoreLogger;
}

/**
 * Opens the DevBrain folder, and no workspace, as the app's scope: whatever follows DevBrain (sync triggers, change
 * listeners) attaches to it before the renderer opens the one its route names. Returns null when
 * there is no folder and none is to be created. Throws when the folder is invalid.
 */
export async function loadDevBrain(options: LoadDevBrainOptions): Promise<AppScope | null> {
  try {
    return await openApp({
      path: options.rootPath,
      settingsStore: options.settingsStore,
      createIfMissing: options.createIfMissing,
      logger: options.logger,
    });
  } catch (error) {
    if (!(error instanceof DevBrainFolderError && error.reason === 'missing')) throw error;
    options.logger.warn(
      `No DevBrain folder at ${options.rootPath}; run \`npm run seed:dev\` to create one`,
    );
    return null;
  }
}

/**
 * The workspace open last time, from `state.lastWorkspaceId`, while it is still registered: the
 * one the window opens on (runtime/last-page.ts, initialRoute). Null when none was recorded or it
 * has been deleted since.
 */
export function lastOpenedWorkspace(app: AppScope): WorkspaceId | null {
  const lastId = getSetting(app, 'state.lastWorkspaceId') as WorkspaceId | null;
  if (lastId === null) return null;
  try {
    return getWorkspace(app, lastId).id;
  } catch {
    // deleted since, or from another DevBrain folder
    return null;
  }
}
