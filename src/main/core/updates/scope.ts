import type { AppChange } from '../scope';
import { ChangeListeners } from '../shared/changes';
import { Jobs } from '../shared/jobs';
import { consoleLogger } from '../shared/logger';
import type { UpdateScope, UpdateScopeOptions } from './types';

/**
 * What the update functions work with, idle. Over the app's scope it announces on `app.changes`
 * and runs its checks and downloads as the app's jobs; without one (DevBrain could not be loaded)
 * it has a change stream and jobs of its own, which whoever reports changes listens to in the
 * app's place.
 */
export function createUpdateScope(options: UpdateScopeOptions): UpdateScope {
  const logger = options.logger ?? consoleLogger;
  const app = options.app ?? {
    changes: new ChangeListeners<AppChange>('Update', { logger }),
    jobs: new Jobs(logger),
    now: () => new Date(),
  };
  return {
    changes: app.changes,
    jobs: app.jobs,
    now: app.now,
    updater: options.updater,
    mode: options.mode,
    currentVersion: options.currentVersion,
    current: { progress: { status: 'idle' }, checkedAt: null, installing: false },
    isOnline: options.isOnline ?? (() => true),
    beforeInstall: options.beforeInstall ?? (() => Promise.resolve()),
    openDownloadPage: options.openDownloadPage ?? (() => Promise.resolve()),
    logger,
  };
}

/** The scope of a copy that can't be updated: always idle, and a check finds nothing. */
export function noUpdates(
  currentVersion: string,
  options: Pick<UpdateScopeOptions, 'app' | 'logger'> = {},
): UpdateScope {
  return createUpdateScope({
    ...options,
    updater: {
      check: () => Promise.resolve(null),
      download: () => Promise.resolve(),
      quitAndInstall: () => {},
    },
    mode: 'none',
    currentVersion,
  });
}
