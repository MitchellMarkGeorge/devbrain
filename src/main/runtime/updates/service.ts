import type { UpdateMode, UpdateProgress, UpdateState } from '@common/types';
import { ChangeListeners, type ChangeListener } from '@main/core/shared/changes';
import type { Logger } from '@main/core/shared/logger';

// Finds, downloads and installs newer versions of DevBrain (docs/releasing.md, "Updates"). The
// updater that talks to the release host is passed in, typed down to what is used
// (electron-updater's in the app, ./electron.ts), so tests drive this with a fake.

// The first check, a little after the window is up, so it never competes with startup
export const FIRST_CHECK_DELAY_MS = 10_000;
// and then while the app stays open: most people never quit it
export const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

// what a check found: the newest version published, and whether it is newer than this one
export interface UpdateCheck {
  version: string;
  available: boolean;
}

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

export interface UpdateServiceOptions {
  updater: Updater;
  mode: UpdateMode;
  currentVersion: string;
  // the general.automaticUpdates setting: read at each scheduled check, and followed when it
  // changes
  automatic: () => boolean;
  onAutomaticChange?: (listener: () => void) => () => void;
  // Whether the computer has a network connection (Electron's net.isOnline). A scheduled check
  // without one is skipped silently; one asked for says so.
  isOnline?: () => boolean;
  // Runs before the app quits to install: closes the workspace, so no sync run or save is cut
  // off, and lets the new version start (src/main/index.ts). A failure is logged, and the install
  // goes ahead.
  beforeInstall?: () => Promise<void>;
  // Opens the website's download page in the browser (Electron's shell.openExternal), for an
  // update this copy can't install itself
  openDownloadPage?: () => Promise<void>;
  logger?: Pick<Logger, 'info' | 'warn' | 'error'>;
  now?: () => Date;
  // setTimeout and clearTimeout, for tests
  timers?: {
    set: (callback: () => void, ms: number) => unknown;
    clear: (timer: unknown) => void;
  };
}

const errorClass = (error: unknown) => (error instanceof Error ? error.name : typeof error);

export class UpdateService {
  private readonly changes: ChangeListeners<UpdateChange>;
  private readonly updater: Updater;
  private readonly mode: UpdateMode;
  private readonly currentVersion: string;
  private readonly options: UpdateServiceOptions;
  private progress: UpdateProgress = { status: 'idle' };
  private checkedAt: string | null = null;
  // the check running, shared by everyone who asks while it runs
  private running: Promise<void> | null = null;
  private timer: unknown = null;
  private stopFollowingSetting: (() => void) | null = null;
  private installing = false;
  // between start() and stop(): the schedule runs
  private started = false;

  constructor(options: UpdateServiceOptions) {
    this.options = options;
    this.updater = options.updater;
    this.mode = options.mode;
    this.currentVersion = options.currentVersion;
    this.changes = new ChangeListeners<UpdateChange>('Update', { logger: options.logger });
  }

  onChange(listener: ChangeListener<UpdateChange>): () => void {
    return this.changes.add(listener);
  }

  get state(): UpdateState {
    return {
      currentVersion: this.currentVersion,
      mode: this.mode,
      progress: this.progress,
      checkedAt: this.checkedAt,
    };
  }

  /**
   * Starts checking on the schedule: a first time shortly after startup, then every few hours,
   * while the setting is on. Turning the setting on checks soon; turning it off stops the
   * schedule, and leaves a download already running to finish. Does nothing for a copy that can't
   * be updated. Returns the function that stops.
   */
  start(): () => void {
    if (this.mode === 'none') return () => {};
    this.started = true;
    this.schedule(FIRST_CHECK_DELAY_MS);
    this.stopFollowingSetting =
      this.options.onAutomaticChange?.(() => {
        const scheduled = this.timer !== null;
        if (this.options.automatic() && !scheduled) this.schedule(FIRST_CHECK_DELAY_MS);
        if (!this.options.automatic() && scheduled) this.unschedule();
      }) ?? null;
    return () => this.stop();
  }

  stop(): void {
    this.started = false;
    this.unschedule();
    this.stopFollowingSetting?.();
    this.stopFollowingSetting = null;
  }

  /**
   * Checks now, whatever the setting says, and downloads what it finds (mode 'install').
   * Resolves with the state once the check has finished, the download still running; never
   * rejects, as a failure is part of the state. A check already running is joined, and an update
   * already downloaded is left as it is.
   */
  async check(): Promise<UpdateState> {
    await this.runCheck(true);
    return this.state;
  }

  /**
   * Quits and installs the update that is ready, then starts the new version. Rejects when none
   * is: the state the caller saw is out of date.
   */
  async install(): Promise<void> {
    if (this.progress.status !== 'ready') throw new Error('No update is ready to install');
    if (this.installing) return;
    this.installing = true;
    try {
      await this.options.beforeInstall?.();
    } catch (error) {
      this.options.logger?.warn(`Preparing to install an update threw error=${errorClass(error)}`);
    }
    this.updater.quitAndInstall();
  }

  /** Opens the website's download page in the browser: where a copy in mode 'notify', or one
   * whose update failed, gets the new version. */
  async openDownloadPage(): Promise<void> {
    await this.options.openDownloadPage?.();
  }

  private schedule(ms: number): void {
    const timers = this.options.timers ?? defaultTimers;
    this.unschedule();
    this.timer = timers.set(() => {
      this.timer = null;
      if (!this.options.automatic()) return;
      void this.runCheck(false).finally(() => {
        // the setting may have gone off, or the service stopped, while the check ran
        if (this.options.automatic() && this.started) {
          this.schedule(CHECK_INTERVAL_MS);
        }
      });
    }, ms);
  }

  private unschedule(): void {
    if (this.timer === null) return;
    (this.options.timers ?? defaultTimers).clear(this.timer);
    this.timer = null;
  }

  // `asked`: someone is waiting on the answer (Check for updates), so being offline is reported
  // rather than skipped
  private runCheck(asked: boolean): Promise<void> {
    if (this.mode === 'none') return Promise.resolve();
    // nothing newer than a downloaded update is worth losing it for: it installs on the next
    // quit, and that version checks again
    const { status } = this.progress;
    if (status === 'ready' || status === 'downloading') return Promise.resolve();
    this.running ??= this.checkOnce(asked).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async checkOnce(asked: boolean): Promise<void> {
    const { logger } = this.options;
    if (this.options.isOnline?.() === false) {
      if (asked) this.setProgress({ status: 'failed', reason: 'offline', version: null });
      return;
    }
    // a scheduled check keeps showing what the last one found (an update to get from the
    // website) rather than flickering through "checking"
    const before = this.progress;
    if (asked || before.status !== 'available') this.setProgress({ status: 'checking' });
    let found: UpdateCheck | null;
    try {
      found = await this.updater.check();
    } catch (error) {
      logger?.warn(`Checking for updates failed error=${errorClass(error)}`);
      // a failed check on the schedule is tried again at the next one, and says nothing
      if (asked) this.setProgress({ status: 'failed', reason: 'error', version: null });
      else this.setProgress(before.status === 'available' ? before : { status: 'idle' });
      return;
    }
    this.checkedAt = (this.options.now?.() ?? new Date()).toISOString();
    if (found === null || !found.available) {
      this.setProgress({ status: 'upToDate' });
      return;
    }
    const { version } = found;
    logger?.info(`Update available version=${version}`);
    if (this.mode === 'notify') {
      this.setProgress({ status: 'available', version });
      return;
    }
    // not awaited: the check has its answer, and the download reports through the state
    void this.download(version);
  }

  private async download(version: string): Promise<void> {
    const { logger } = this.options;
    this.setProgress({ status: 'downloading', version, percent: 0 });
    try {
      await this.updater.download((percent) => {
        const whole = Math.max(0, Math.min(100, Math.floor(percent)));
        const current = this.progress;
        // one change per percent: a download reports many times a second
        if (current.status === 'downloading' && current.percent !== whole) {
          this.setProgress({ status: 'downloading', version, percent: whole });
        }
      });
    } catch (error) {
      // the log has the updater's own account (./electron.ts gives it the same logger)
      logger?.warn(`Downloading update ${version} failed error=${errorClass(error)}`);
      this.setProgress({ status: 'failed', reason: 'error', version });
      return;
    }
    logger?.info(`Update downloaded version=${version}`);
    this.setProgress({ status: 'ready', version });
  }

  private setProgress(progress: UpdateProgress): void {
    this.progress = progress;
    this.changes.emit({ type: 'state_changed', state: this.state });
  }
}

const defaultTimers = {
  set: (callback: () => void, ms: number): unknown => {
    const timer = setTimeout(callback, ms);
    // the schedule alone never keeps the app running
    timer.unref();
    return timer;
  },
  clear: (timer: unknown) => clearTimeout(timer as NodeJS.Timeout),
};

/** The service of a copy that can't be updated: always idle, and a check finds nothing. */
export function noUpdates(currentVersion: string): UpdateService {
  return new UpdateService({
    updater: {
      check: () => Promise.resolve(null),
      download: () => Promise.resolve(),
      quitAndInstall: () => {},
    },
    mode: 'none',
    currentVersion,
    automatic: () => false,
  });
}
