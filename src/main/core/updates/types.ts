import type { UpdateMode, UpdateProgress, UpdateState } from '@common/types';
import type { AppScope } from '../scope';
import type { Logger } from '../shared/logger';

// what a check found: the newest version published, and whether it is newer than this one
export interface UpdateCheck {
  version: string;
  available: boolean;
}

// What talks to the release host, typed down to what is used: electron-updater's in the app
// (src/main/runtime/updates/electron.ts), a fake in tests.
export interface Updater {
  // Reads the release host's index for this platform. Null when this copy can't be updated
  // (electron-updater's answer for an app that isn't packaged). Rejects when the host can't be
  // reached or its index can't be read.
  check(): Promise<UpdateCheck | null>;
  // Downloads the update the last check found, verifying it, reporting 0 to 100 as it goes.
  // Rejects when the download or the verification fails.
  download(onProgress: (percent: number) => void): Promise<void>;
  // quits, installs the downloaded update and starts the new version
  quitAndInstall(): void;
}

// the update state changed, with all of it as it is now
export type UpdateChange = { type: 'state_changed'; state: UpdateState };

// Where the last check or download has got to. Only the area's commands write it.
export interface UpdateProgressHolder {
  progress: UpdateProgress;
  // when the release host last answered a check, as an ISO string
  checkedAt: string | null;
  // set once an install has started: the app is quitting
  installing: boolean;
}

/**
 * What the update functions work with: the app's changes, jobs and clock, and what this copy
 * updates with. Apart from AppScope, which holds nothing that reaches the network and is not there
 * when DevBrain could not be loaded, while updating still is (`createUpdateScope`).
 */
export interface UpdateScope extends Pick<AppScope, 'changes' | 'jobs' | 'now'> {
  updater: Updater;
  mode: UpdateMode;
  currentVersion: string;
  current: UpdateProgressHolder;
  // Whether the computer has a network connection (Electron's net.isOnline). A check nobody asked
  // for is skipped silently without one; one asked for says so.
  isOnline: () => boolean;
  // Runs before the app quits to install: closes the workspace, so no sync run or save is cut
  // off, and lets the new version start (src/main/index.ts). A failure is logged, and the install
  // goes ahead.
  beforeInstall: () => Promise<void>;
  // Opens the website's download page in the browser (Electron's shell.openExternal), for an
  // update this copy can't install itself
  openDownloadPage: () => Promise<void>;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

export interface UpdateScopeOptions {
  // The app's scope, whose changes, jobs and clock the updates share. Left out when DevBrain could
  // not be loaded: the scope then has its own, so updating works all the same, as a newer version
  // may be what fixes it.
  app?: Pick<AppScope, 'changes' | 'jobs' | 'now'>;
  updater: Updater;
  mode: UpdateMode;
  currentVersion: string;
  // true when not given
  isOnline?: () => boolean;
  beforeInstall?: () => Promise<void>;
  openDownloadPage?: () => Promise<void>;
  // the console when not given
  logger?: Pick<Logger, 'info' | 'warn' | 'error'>;
}
