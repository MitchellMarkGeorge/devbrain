import { IPC_EVENT_PREFIX } from '@common/ipc/constants';

// Asking the window to save what is typed but not yet saved, before something takes its page or
// the workspace away: a quit, the window closing, a reload.
//
// The page saves an editor's text a moment after the last key (the renderer's useAutosave). A quit
// closed the workspace under that timer, so the save that followed found none open, and a reload or
// a closed window dropped the timer with the page: the last words typed were lost. Main cannot see
// what a page holds, so it asks (`app.flush`), and the page answers once its saves have been
// answered (`app.flushed`). A page that does not answer in time (it is loading, hung or gone) is not
// waited for: a quit never hangs on its window.

// long enough for a page to send its saves and hear back, short enough not to be felt on a quit
export const FLUSH_TIMEOUT_MS = 1500;

// the window, as far as this needs it: Electron's BrowserWindow
export interface FlushableWindow {
  isDestroyed(): boolean;
  webContents: {
    isLoading(): boolean;
    isCrashed(): boolean;
    send(channel: string, payload: null): void;
  };
}

export interface WindowFlusher {
  // Resolves once the window has saved what it held, or the time is up. Never rejects.
  flush(): Promise<void>;
  // the page's answer (the `app.flushed` route); ignored when nothing waits for one
  flushed(): void;
}

// DevBrain has one window: `window` gives it, or null when there is none
export function createWindowFlusher(options: {
  window: () => FlushableWindow | null;
  timeoutMs?: number;
}): WindowFlusher {
  const timeoutMs = options.timeoutMs ?? FLUSH_TIMEOUT_MS;
  // the request being waited for; asking again meanwhile joins it
  let waiting: { promise: Promise<void>; done: () => void } | null = null;

  return {
    flush() {
      if (waiting) return waiting.promise;
      const window = options.window();
      // a page still loading has no editor to save, and one that crashed can't answer
      if (
        window === null ||
        window.isDestroyed() ||
        window.webContents.isLoading() ||
        window.webContents.isCrashed()
      ) {
        return Promise.resolve();
      }
      let done = () => {};
      const promise = new Promise<void>((resolve) => {
        const timer = setTimeout(() => done(), timeoutMs);
        done = () => {
          clearTimeout(timer);
          waiting = null;
          resolve();
        };
      });
      waiting = { promise, done };
      try {
        window.webContents.send(`${IPC_EVENT_PREFIX}app.flush`, null);
      } catch {
        done();
      }
      return promise;
    },
    flushed() {
      waiting?.done();
    },
  };
}
