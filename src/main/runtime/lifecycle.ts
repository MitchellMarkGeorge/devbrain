import type { AppScope } from '@main/core';
import type { Logger as CoreLogger } from '@main/core/shared/logger';
import { currentWorkspace } from '@main/core/workspace';

// What the app's lifecycle does: keep DevBrain to one instance, forward window focus and system
// resume to the open workspace's scheduler, and close it before the app quits. Electron's app and powerMonitor are passed in,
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
  app: Pick<AppScope, 'open'>,
  reason: 'focus' | 'resume',
  logger: Logger,
): void {
  const workspace = currentWorkspace(app);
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
  app: Pick<AppScope, 'open'>,
  logger: Logger,
): void {
  sources.app.on('browser-window-focus', () => triggerSync(app, 'focus', logger));
  sources.powerMonitor.on('resume', () => triggerSync(app, 'resume', logger));
}

/**
 * Holds the quit until `close` has settled, then quits again, so no sync run writes after the app
 * has shut down. Electron does not wait on a promise returned from a quit listener: the first
 * `before-quit` is prevented, and the `app.quit()` after closing goes through. Quitting again
 * while closing does nothing more. A failed close is logged and the app still quits.
 *
 * That second quit is made on a later turn of the event loop, never as the close settles. A close
 * with nothing to wait for settles in microtasks, which Electron runs before the `before-quit` it
 * is emitting returns: a quit made there starts closing the windows, and the first quit, which was
 * prevented, then marks the app as not quitting. On macOS, where closing the last window quits
 * nothing, the window would go and DevBrain stay running until it was quit again.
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
        setImmediate(() => app.quit());
      });
  });
}
