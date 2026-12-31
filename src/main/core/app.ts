import nodePath from 'node:path';
import type { WorkspaceId } from '@common/ids';
import type { AppChange, AppScope, OpenWorkspace } from './scope';
import { openSettingsFile, type OpenSettingsStore } from './settings';
import { closeWorkspace } from './workspace';
import { devBrainFolderState, validateDevBrainFolderStructure } from './local/validate';
import { scaffoldDevBrain } from './local/scaffold';
import { moveDetailsToManifests, recoverRegistry } from './workspace/registry';
import { recoverSettings } from './settings/recover';
import { ChangeListeners } from './shared/changes';
import { DevBrainFolderError } from './shared/errors';
import { Jobs } from './shared/jobs';
import { consoleLogger, type Logger } from './shared/logger';

export interface OpenAppOptions {
  // the DevBrain folder: settings.json, workspaces.json and the workspaces; must be absolute
  path: string;
  // opens the folder's settings file; the main process passes electron-store
  settingsStore: OpenSettingsStore;
  // creates a DevBrain folder when there is none at `path`, or only an empty directory; without
  // it, a missing folder is refused
  createIfMissing?: boolean;
  // where a recovered settings file or registry is reported, and the app scope's logger; the
  // console when not given
  logger?: Logger;
}

/**
 * Opens the DevBrain folder at `path`, and no workspace, and returns the app's scope: what
 * functions outside any workspace work with (`getSetting(app, 'settings.theme')`,
 * `openWorkspace(app, workspaceOptions, id)`). Nothing there, or an empty directory, is created as a new
 * folder when `createIfMissing` is set, and refused otherwise (reason `missing`). Anything else
 * must be a valid DevBrain folder (reason `invalid` when not). Never deletes anything, and
 * overwrites only a settings.json holding values it can't use, keeping the rest (see
 * recoverSettings), a missing or invalid workspaces.json, restoring it (see recoverRegistry), each
 * after keeping a copy, or one from before manifests, once its names and colours are in the
 * workspaces' folders (moveDetailsToManifests). Throws DevBrainFolderError.
 */
export async function openApp({
  path,
  settingsStore,
  createIfMissing = false,
  logger = consoleLogger,
}: OpenAppOptions): Promise<AppScope> {
  if (!nodePath.isAbsolute(path)) {
    throw new DevBrainFolderError('invalid', `The DevBrain folder path must be absolute: ${path}`);
  }
  const state = await devBrainFolderState(path);
  if (state === 'present') {
    const result = await validateDevBrainFolderStructure(path);
    if (!result.valid) throw new DevBrainFolderError('invalid', result.error);
    const warn = (message: string) => logger.warn(message);
    // a damaged settings file keeps its valid values and takes the defaults for the rest
    await recoverSettings(path, warn);
    // a registry found missing or invalid is restored from its backup or the workspace directories
    await recoverRegistry(path, warn);
    // a registry from before manifests hands each workspace's name and colour to its folder
    moveDetailsToManifests(path, warn);
  } else if (createIfMissing) {
    await scaffoldDevBrain(path);
  } else {
    throw new DevBrainFolderError('missing', `No DevBrain folder at ${path}`);
  }
  return {
    rootPath: path,
    settingsFile: openSettingsFile(path, settingsStore),
    changes: new ChangeListeners<AppChange>('App', { logger }),
    logger,
    open: new Map<WorkspaceId, OpenWorkspace>(),
    jobs: new Jobs(logger),
    now: () => new Date(),
  };
}

/**
 * Closes the open workspace, waiting for its sync runs to settle (closeWorkspace), and for any
 * opening, import or delete asked for before. The app's jobs are not shut down: it can be closed
 * twice (Restart to update closes it, then the quit does), and can open a workspace again after.
 */
export async function closeApp(app: Pick<AppScope, 'open' | 'changes' | 'jobs'>): Promise<void> {
  await closeWorkspace(app);
}
