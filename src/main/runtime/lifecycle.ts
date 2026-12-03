import type { DevBrain } from '@main/core';
import type { Logger as CoreLogger } from '@main/core/shared/logger';

// What the app's lifecycle does: keep DevBrain to one instance, forward window focus and system
// resume to the open workspace's scheduler, and have the window save its edits, then close the
// workspace, before the app quits. Electron's app and powerMonitor are passed in,
// typed down to the events used, so tests can drive them with plain emitters.

export interface FocusSource {
  // any of the app's windows gained focus
  on(event: 'browser-window-focus', listener: () => void): unknown;
}

export interface ResumeSource {
  // the system woke from sleep
  on(event: 'resume', listener: () => void): unknown;
}

export interface QuittingApp {
  on(event: 'before-quit', listener: (event: { preventDefault(): void }) => void): unknown;
  quit(): void;
}

export interface SingleInstanceApp {
  requestSingleInstanceLock(): boolean;
  // a second instance was started, and quit as it found this one running
  on(event: 'second-instance', listener: () => void): unknown;
  quit(): void;
}

type Logger = Pick<CoreLogger, 'warn'>;

/**
 * Keeps DevBrain to one running instance: two would open the same DevBrain folder, write its
 * settings and registry, open the same workspace databases and sync them twice. The first to start
 * holds the lock. A later one quits at once, before it opens anything, and the first shows its
 * window instead (`showWindow`), as launching an app that is running does. Returns whether this
 * instance is the one that runs.
 */
export function holdSingleInstance(app: SingleInstanceApp, showWindow: () => void): boolean {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return false;
  }
  app.on('second-instance', showWindow);
  return true;
}

/**
 * Asks the open workspace's scheduler for a focus or resume sync, which it skips for a source that
 * ran under a minute ago or is backing off. Does nothing while no workspace is open, including
 * while one is being switched or closed. Never throws: nothing waits on the trigger.
 */
export function triggerSync(
  devBrain: Pick<DevBrain, 'currentWorkspace'>,
  reason: 'focus' | 'resume',
  logger: Logger,
): void {
  const workspace = devBrain.currentWorkspace;
  if (!workspace) return;
  workspace.sync.trigger(reason).catch((error: unknown) => {
    const name = error instanceof Error ? error.name : typeof error;
    logger.warn(`Sync trigger threw reason=${reason} error=${name}`);
  });
}

// focus and resume trigger a sync of the workspace open at the time, read at each event, so a
// switch is followed
export function forwardSyncTriggers(
  sources: { app: FocusSource; powerMonitor: ResumeSource },
  devBrain: Pick<DevBrain, 'currentWorkspace'>,
  logger: Logger,
): void {
  sources.app.on('browser-window-focus', () => triggerSync(devBrain, 'focus', logger));
  sources.powerMonitor.on('resume', () => triggerSync(devBrain, 'resume', logger));
}

/**
 * Holds the quit until `close` has settled, then quits again, so no sync run writes after the app
 * has shut down. Electron does not wait on a promise returned from a quit listener: the first
 * `before-quit` is prevented, and the `app.quit()` after closing goes through. Quitting again
 * while closing does nothing more. A failed close is logged and the app still quits.
 */
export function closeBeforeQuit(
  app: QuittingApp,
  close: () => Promise<void>,
  logger: Logger,
): void {
  let closing = false;
  let closed = false;
  app.on('before-quit', (event) => {
    if (closed) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    close()
      .catch((error: unknown) => {
        const name = error instanceof Error ? error.name : typeof error;
        logger.warn(`Closing DevBrain before quitting threw error=${name}`);
      })
      .finally(() => {
        closed = true;
        app.quit();
      });
  });
}

// How long a quit or a window's close waits for the window to save what is typed and not yet
// saved. A window that is busy or gone doesn't hold the quit for longer.
export const FLUSH_TIMEOUT_MS = 2000;

/**
 * Asks a window to save its pending edits (autosaves still waiting for their delay, a title being
 * edited) and waits for it to say they have been sent and answered, so the workspace closes after
 * them. Main sends `app.flush` with a request id (`send`); the window answers through the
 * `app.flushed` route (`done`). A window that doesn't answer within `timeoutMs` is not waited on
 * longer, and the wait never rejects.
 */
export class WindowFlush {
  private nextRequestId = 1;
  private readonly waiting = new Map<number, () => void>();

  constructor(
    private readonly logger: Logger,
    private readonly timeoutMs = FLUSH_TIMEOUT_MS,
  ) {}

  /**
   * Sends one request through `send`, which returns false when the window can't receive it (it is
   * gone), and resolves once the window answers or the wait times out.
   */
  flush(send: (requestId: number) => boolean): Promise<void> {
    const requestId = this.nextRequestId++;
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(requestId);
        this.logger.warn(`The window did not save its edits within ${this.timeoutMs}ms`);
        resolve();
      }, this.timeoutMs);
      this.waiting.set(requestId, () => {
        clearTimeout(timer);
        this.waiting.delete(requestId);
        resolve();
      });
      let sent = false;
      try {
        sent = send(requestId);
      } catch (error) {
        const name = error instanceof Error ? error.name : typeof error;
        this.logger.warn(`Asking the window to save its edits threw error=${name}`);
      }
      if (!sent) this.waiting.get(requestId)?.();
    });
  }

  /** The window's answer to request `requestId`; an unknown or timed-out one is ignored. */
  done(requestId: number): void {
    this.waiting.get(requestId)?.();
  }
}
