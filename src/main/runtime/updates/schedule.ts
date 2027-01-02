import { checkForUpdates, type UpdateScope } from '@main/core/updates';

// When DevBrain looks for a newer version on its own (docs/releasing.md, "Updates"): the timer is
// main's, and what a check does is core's (core/updates).

// The first check, a little after the window is up, so it never competes with startup
export const FIRST_CHECK_DELAY_MS = 10_000;
// and then while the app stays open: most people never quit it
export const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

export interface UpdateScheduleOptions {
  // the general.automaticUpdates setting: read at each scheduled check, and followed when it
  // changes
  automatic: () => boolean;
  onAutomaticChange?: (listener: () => void) => () => void;
  // setTimeout and clearTimeout, for tests
  timers?: {
    set: (callback: () => void, ms: number) => unknown;
    clear: (timer: unknown) => void;
  };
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

/**
 * Checks for updates on the schedule: a first time shortly after startup, then every few hours,
 * while the setting is on. Turning the setting on checks soon; turning it off stops the
 * schedule, and leaves a download already running to finish. A scheduled check says nothing when
 * it is offline or fails. Does nothing for a copy that can't be updated. Returns the function that
 * stops.
 */
export function scheduleUpdateChecks(
  updates: UpdateScope,
  { automatic, onAutomaticChange, timers = defaultTimers }: UpdateScheduleOptions,
): () => void {
  if (updates.mode === 'none') return () => {};
  let timer: unknown = null;
  let stopped = false;

  const unschedule = () => {
    if (timer === null) return;
    timers.clear(timer);
    timer = null;
  };
  const schedule = (ms: number) => {
    unschedule();
    timer = timers.set(() => {
      timer = null;
      if (!automatic()) return;
      void checkForUpdates(updates, { asked: false }).finally(() => {
        // the setting may have gone off, or the schedule stopped, while the check ran
        if (automatic() && !stopped) schedule(CHECK_INTERVAL_MS);
      });
    }, ms);
  };

  schedule(FIRST_CHECK_DELAY_MS);
  const stopFollowingSetting = onAutomaticChange?.(() => {
    const scheduled = timer !== null;
    if (automatic() && !scheduled) schedule(FIRST_CHECK_DELAY_MS);
    if (!automatic() && scheduled) unschedule();
  });
  return () => {
    stopped = true;
    unschedule();
    stopFollowingSetting?.();
  };
}
