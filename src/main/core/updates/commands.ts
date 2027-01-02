import type { UpdateProgress, UpdateState } from '@common/types';
import { errorClass } from '../shared/logger';
import { getUpdateState } from './queries';
import type { UpdateCheck, UpdateScope } from './types';

// Finds, downloads and installs newer versions of DevBrain (docs/releasing.md, "Updates"). When
// the checks run is main's (src/main/runtime/updates/schedule.ts); what one does is here.

// the check running, which everyone who asks while it runs joins
const CHECK_JOB = 'update:check';

export interface CheckForUpdatesOptions {
  // Whether someone is waiting on the answer (Check for updates), so being offline or a failure is
  // reported rather than skipped. True when not given; the schedule's checks pass false.
  asked?: boolean;
}

/**
 * Checks now and downloads what it finds. Resolves with the state once the check has finished,
 * the download still running; never rejects, as a failure is part of the state. A check already
 * running is joined, and an update downloading or already downloaded is left as it is: nothing
 * newer is worth losing it for, as it installs on the next quit and that version checks again.
 * Does nothing for a copy that can't be updated.
 */
export async function checkForUpdates(
  updates: UpdateScope,
  { asked = true }: CheckForUpdatesOptions = {},
): Promise<UpdateState> {
  const { status } = updates.current.progress;
  if (updates.mode !== 'none' && status !== 'ready' && status !== 'downloading') {
    await updates.jobs.shared(CHECK_JOB, () => checkOnce(updates, asked));
  }
  return getUpdateState(updates);
}

/**
 * Quits and installs the update that is ready, then starts the new version. Rejects when none
 * is: the state the caller saw is out of date.
 */
export async function installUpdate(updates: UpdateScope): Promise<void> {
  if (updates.current.progress.status !== 'ready') throw new Error('No update is ready to install');
  if (updates.current.installing) return;
  updates.current.installing = true;
  try {
    await updates.beforeInstall();
  } catch (error) {
    updates.logger.warn(`Preparing to install an update threw error=${errorClass(error)}`);
  }
  updates.updater.quitAndInstall();
}

/** Opens the website's download page in the browser: where a copy whose update couldn't be
 * installed gets the new version. */
export async function openDownloadPage(
  updates: Pick<UpdateScope, 'openDownloadPage'>,
): Promise<void> {
  await updates.openDownloadPage();
}

async function checkOnce(updates: UpdateScope, asked: boolean): Promise<void> {
  const { logger } = updates;
  if (!updates.isOnline()) {
    if (asked) setProgress(updates, { status: 'failed', reason: 'offline', version: null });
    return;
  }
  setProgress(updates, { status: 'checking' });
  let found: UpdateCheck | null;
  try {
    found = await updates.updater.check();
  } catch (error) {
    logger.warn(`Checking for updates failed error=${errorClass(error)}`);
    // a failed check nobody asked for is tried again at the next one, and says nothing
    if (asked) setProgress(updates, { status: 'failed', reason: 'error', version: null });
    else setProgress(updates, { status: 'idle' });
    return;
  }
  updates.current.checkedAt = updates.now().toISOString();
  if (found === null || !found.available) {
    setProgress(updates, { status: 'upToDate' });
    return;
  }
  const { version } = found;
  logger.info(`Update available version=${version}`);
  // not awaited: the check has its answer, and the download reports through the state
  void updates.jobs.run('update:download', () => download(updates, version));
}

async function download(updates: UpdateScope, version: string): Promise<void> {
  const { logger } = updates;
  setProgress(updates, { status: 'downloading', version, percent: 0 });
  try {
    await updates.updater.download((percent) => {
      const whole = Math.max(0, Math.min(100, Math.floor(percent)));
      const { progress } = updates.current;
      // one change per percent: a download reports many times a second
      if (progress.status === 'downloading' && progress.percent !== whole) {
        setProgress(updates, { status: 'downloading', version, percent: whole });
      }
    });
  } catch (error) {
    // the log has the updater's own account (the runtime gives it the same logger)
    logger.warn(`Downloading update ${version} failed error=${errorClass(error)}`);
    setProgress(updates, { status: 'failed', reason: 'error', version });
    return;
  }
  logger.info(`Update downloaded version=${version}`);
  setProgress(updates, { status: 'ready', version });
}

function setProgress(updates: UpdateScope, progress: UpdateProgress): void {
  updates.current.progress = progress;
  updates.changes.emit({ area: 'update', type: 'state_changed', state: getUpdateState(updates) });
}
