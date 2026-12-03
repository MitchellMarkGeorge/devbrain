import type { AppEvents } from '@common/events';
import type { EventClient } from '@renderer/ipc/events';

// How long the window waits for its last saves to be answered before telling main to go on. Under
// main's own wait (FLUSH_TIMEOUT_MS, 2s), so main hears from a window whose saves are slow.
export const SAVES_SETTLED_TIMEOUT_MS = 1500;

export interface FlushRequestOptions {
  events: EventClient<AppEvents>;
  // sends every edit waiting to be saved (flushPendingEdits)
  flushEdits: () => void;
  // resolves once the saves sent have been answered
  savesSettled: () => Promise<void>;
  // tells main the request is done (app.flushed)
  answer: (requestId: number) => Promise<unknown>;
  timeoutMs?: number;
}

/**
 * Answers main's `app.flush`, sent before the app quits or the window closes: sends every edit
 * still waiting, waits for the saves to be answered (at most `timeoutMs`), then tells main, which
 * closes the workspace next. Returns the function that stops answering.
 */
export function answerFlushRequests({
  events,
  flushEdits,
  savesSettled,
  answer,
  timeoutMs = SAVES_SETTLED_TIMEOUT_MS,
}: FlushRequestOptions): () => void {
  return events.on('app.flush', ({ requestId }) => {
    void (async () => {
      try {
        flushEdits();
      } catch (error) {
        console.error('Saving pending edits before closing failed', error);
      }
      // a save started by a blur or a mutation's mutate may reach the client a task later
      await new Promise((resolve) => setTimeout(resolve, 0));
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        savesSettled(),
        new Promise((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
      clearTimeout(timer);
      await answer(requestId).catch((error: unknown) =>
        console.error('Telling main the edits are saved failed', error),
      );
    })();
  });
}
