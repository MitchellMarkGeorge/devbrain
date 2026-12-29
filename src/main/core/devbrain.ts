import nodePath from 'node:path';
import type { AppChange, AppScope } from './scope';
import { getSetting, openSettingsFile, type OpenSettingsStore } from './settings';
import { WorkspaceService } from './workspace/service';
import type { WorkspaceOptions } from './workspace/types';
import { devBrainFolderState, validateDevBrainFolderStructure } from './local/validate';
import { scaffoldDevBrain } from './local/scaffold';
import { moveDetailsToManifests, recoverRegistry } from './workspace/registry';
import { recoverSettings } from './settings/recover';
import { ChangeListeners } from './shared/changes';
import { DevBrainFolderError } from './shared/errors';
import { consoleLogger, type Logger } from './shared/logger';

export interface OpenDevBrainOptions {
  // the DevBrain folder: settings.json, workspaces.json and the workspaces; must be absolute
  path: string;
  // opens the folder's settings file; the main process passes electron-store
  settingsStore: OpenSettingsStore;
  // creates a DevBrain folder when there is none at `path`, or only an empty directory; without
  // it, a missing folder is refused
  createIfMissing?: boolean;
  // the migrations folder, secret cipher, fetch and provider registry every workspace gets
  workspace: Omit<WorkspaceOptions, 'app'>;
  // where a recovered settings file or registry is reported, and the app scope's logger; the
  // console when not given
  logger?: Logger;
}

export class DevBrain {
  // What functions outside any workspace work with (the settings so far):
  // `getSetting(app, 'settings.theme')`. Their changes come on `app.changes`.
  readonly app: AppScope;
  readonly workspaces: WorkspaceService;
  // The DevBrain folder this was opened on: the data folder. Kept apart from the devBrainPath
  // setting, which the renderer can write, so what main opens in the file manager is never input.
  readonly path: string;

  // through DevBrain.open only, so a DevBrain always sits on a valid folder
  private constructor(
    rootPath: string,
    openSettingsStore: OpenSettingsStore,
    options: Omit<WorkspaceOptions, 'app'>,
    logger: Logger,
  ) {
    this.path = rootPath;
    const app: AppScope = {
      rootPath,
      settingsFile: openSettingsFile(rootPath, openSettingsStore),
      changes: new ChangeListeners<AppChange>('App', { logger }),
      logger,
    };
    this.app = app;
    this.workspaces = new WorkspaceService(rootPath, {
      ...options,
      app,
      // what imports fill missing values from and what a new subtask takes from its parent, read
      // at each write
      taskDefaults: () => {
        const { defaultDueDate, defaultPriority, subtaskInheritanceRules } = getSetting(
          app,
          'settings.tasks',
        );
        return { defaultDueDate, defaultPriority, subtaskInheritanceRules };
      },
    });
  }

  /**
   * Opens the DevBrain folder at `path`. Nothing there, or an empty directory, is created as a new
   * folder when `createIfMissing` is set, and refused otherwise (reason `missing`). Anything else
   * must be a valid DevBrain folder (reason `invalid` when not). Never deletes anything, and
   * overwrites only a settings.json holding values it can't use, keeping the rest (see
   * recoverSettings), a missing or invalid workspaces.json, restoring it (see recoverRegistry), each
   * after keeping a copy, or one from before manifests, once its names and colours are in the
   * workspaces' folders (moveDetailsToManifests). Throws DevBrainFolderError.
   */
  static async open({
    path,
    settingsStore,
    createIfMissing = false,
    workspace,
    logger = consoleLogger,
  }: OpenDevBrainOptions): Promise<DevBrain> {
    if (!nodePath.isAbsolute(path)) {
      throw new DevBrainFolderError(
        'invalid',
        `The DevBrain folder path must be absolute: ${path}`,
      );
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
    return new DevBrain(path, settingsStore, workspace, logger);
  }

  public get currentWorkspace() {
    return this.workspaces.currentWorkspace;
  }

  // closes the open workspace, waiting for its sync runs to settle; see WorkspaceService.close
  async close(): Promise<void> {
    await this.workspaces.close();
  }
}
