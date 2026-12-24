// Asking the windows to save what is typed but not yet saved, before something takes their page or
// the workspace away: a quit, a window closing, a reload.
//
// The page saves an editor's text a moment after the last key (the renderer's useAutosave). A quit
// closed the workspace under that timer, so the save that followed found none open, and a reload or
// a closed window dropped the timer with the page: the last words typed were lost. Main cannot see
// what a page holds, so it asks (`app.flush`), and the page answers once its saves have been
// answered (`app.flushed`). A page that does not answer in time (it is loading, hung or gone) is not
// waited for: a quit never hangs on its window.

// long enough for a page to send its saves and hear back, short enough not to be felt on a quit
export const FLUSH_TIMEOUT_MS = 1500;

// a window that can be asked: Electron's BrowserWindow, as far as this needs it
export interface FlushableWindow {
  isDestroyed(): boolean;
  webContents: { isLoading(): boolean; isCrashed(): boolean };
}

export interface WindowFlusherOptions<W extends FlushableWindow> {
  // every window there is
  windows: () => W[];
  // sends the window the `app.flush` event with this request's id
  send: (window: W, id: number) => void;
  timeoutMs?: number;
}

export interface WindowFlusher<W extends FlushableWindow> {
  // Resolves once every window (or the one given) has saved what it held, or the time is up.
  // Never rejects.
  flush(only?: W): Promise<void>;
  // the page's answer to the request with this id (the `app.flushed` route); an unknown id, such
  // as one already timed out, is ignored
  flushed(id: number): void;
}

export function createWindowFlusher<W extends FlushableWindow>(
  options: WindowFlusherOptions<W>,
): WindowFlusher<W> {
  const timeoutMs = options.timeoutMs ?? FLUSH_TIMEOUT_MS;
  const waiting = new Map<number, () => void>();
  let nextId = 1;

  const ask = (window: W): Promise<void> => {
    // a page still loading has no editor to save, and one that crashed can't answer
    if (window.isDestroyed() || window.webContents.isLoading() || window.webContents.isCrashed()) {
      return Promise.resolve();
    }
    const id = nextId++;
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      waiting.set(id, done);
      try {
        options.send(window, id);
      } catch {
        done();
      }
    });
  };

  return {
    async flush(only) {
      await Promise.all((only ? [only] : options.windows()).map(ask));
    },
    flushed(id) {
      waiting.get(id)?.();
    },
  };
}
