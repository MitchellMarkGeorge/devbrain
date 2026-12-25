import type { QueryClient } from '@tanstack/react-query';
import type { AppEvents } from '@common/events';
import type { EventClient } from '@renderer/ipc/events';

// What is typed but not yet saved, and saving it when main asks.
//
// An editor's text is saved a moment after the last key (useAutosave). Main asks the window to
// save it now (`app.flush`) before a quit, the window closing or a reload takes the page or the
// workspace away, and waits for the answer (`app.flushed`), for a moment at most: without it, a
// quit closed the workspace under the timer and the save that followed found none open, and a
// reload dropped the timer with the page. The window can't do this by itself as it unloads: by
// then the workspace is closed, and a page being torn down can't wait for a call to main.

// each waiting save's "save now", as useAutosave registers it
const pendingSaves = new Set<() => void>();

/** Registers a save to run when main asks; returns the function that takes it back. */
export function registerPendingSave(saveNow: () => void): () => void {
  pendingSaves.add(saveNow);
  return () => {
    pendingSaves.delete(saveNow);
  };
}

/** Saves, now, everything typed and not yet saved. One that throws does not stop the others. */
export function flushPendingSaves(): void {
  for (const saveNow of [...pendingSaves]) {
    try {
      saveNow();
    } catch {
      // its own page reports a failed save; the others still run
    }
  }
}

// resolves once no mutation is running: the saves just sent have been answered
async function mutationsSettled(queryClient: QueryClient): Promise<void> {
  // a save's mutation starts in the task that asked for it; the next one finds it running
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (queryClient.isMutating() === 0) return;
  await new Promise<void>((resolve) => {
    const unsubscribe = queryClient.getMutationCache().subscribe(() => {
      if (queryClient.isMutating() > 0) return;
      unsubscribe();
      resolve();
    });
  });
}

/**
 * Answers main's `app.flush`: saves what is typed (an editor's waiting text, and the field being
 * typed in, which saves as it is left), waits for those saves to be answered, then
 * tells main (`flushed`, the `app.flushed` route) so it can go on. The answer is sent whatever a
 * save did, and after them in any case: main reads the window's calls in order, so even an answer
 * main no longer waits for comes after the saves. Called once, as the window starts. Returns the
 * function that stops it.
 */
export function answerFlushRequests(options: {
  events: EventClient<AppEvents>;
  queryClient: QueryClient;
  flushed: (id: number) => Promise<unknown>;
}): () => void {
  const { events, queryClient, flushed } = options;
  return events.on('app.flush', ({ id }) => {
    // a field that saves when it is left (a title) is left now: what is typed in it is saved
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
    flushPendingSaves();
    void mutationsSettled(queryClient)
      .then(() => flushed(id))
      .catch(() => undefined);
  });
}
