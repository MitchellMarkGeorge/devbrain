import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWindowFlusher, FLUSH_TIMEOUT_MS } from '@main/runtime/flush';

// Main asks each window to save what is typed before a quit, a close or a reload, and waits for
// its answer, for a moment at most.

interface FakeWindow {
  name: string;
  destroyed: boolean;
  loading: boolean;
  crashed: boolean;
  isDestroyed(): boolean;
  webContents: { isLoading(): boolean; isCrashed(): boolean };
}

function fakeWindow(name: string, state: Partial<FakeWindow> = {}): FakeWindow {
  const win: FakeWindow = {
    name,
    destroyed: false,
    loading: false,
    crashed: false,
    isDestroyed: () => win.destroyed,
    webContents: { isLoading: () => win.loading, isCrashed: () => win.crashed },
    ...state,
  };
  return win;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(windows: FakeWindow[]) {
  const sent: { window: string; id: number }[] = [];
  const flusher = createWindowFlusher<FakeWindow>({
    windows: () => windows,
    send: (window, id) => sent.push({ window: window.name, id }),
  });
  return { flusher, sent };
}

async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  await vi.advanceTimersByTimeAsync(0);
  return done;
}

describe('createWindowFlusher', () => {
  it('asks every window, and waits until each has answered', async () => {
    const { flusher, sent } = setup([fakeWindow('a'), fakeWindow('b')]);

    const flushing = flusher.flush();
    expect(sent.map((request) => request.window)).toEqual(['a', 'b']);
    expect(sent[0].id).not.toBe(sent[1].id);

    flusher.flushed(sent[0].id);
    expect(await settled(flushing)).toBe(false);
    flusher.flushed(sent[1].id);
    expect(await settled(flushing)).toBe(true);
  });

  it('stops waiting for a window that does not answer in time, and ignores a late answer', async () => {
    const { flusher, sent } = setup([fakeWindow('hung')]);

    const flushing = flusher.flush();
    await vi.advanceTimersByTimeAsync(FLUSH_TIMEOUT_MS - 1);
    expect(await settled(flushing)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await settled(flushing)).toBe(true);

    expect(() => flusher.flushed(sent[0].id)).not.toThrow();
    expect(() => flusher.flushed(999)).not.toThrow();
  });

  it('asks nothing of a window that is gone, still loading or crashed', async () => {
    const { flusher, sent } = setup([
      fakeWindow('gone', { destroyed: true }),
      fakeWindow('loading', { loading: true }),
      fakeWindow('crashed', { crashed: true }),
    ]);

    expect(await settled(flusher.flush())).toBe(true);
    expect(sent).toEqual([]);
  });

  it('asks only the window given, and does not wait when it cannot be sent to', async () => {
    const one = fakeWindow('one');
    const { flusher, sent } = setup([one, fakeWindow('other')]);

    const flushing = flusher.flush(one);
    expect(sent.map((request) => request.window)).toEqual(['one']);
    flusher.flushed(sent[0].id);
    expect(await settled(flushing)).toBe(true);

    const failing = createWindowFlusher<FakeWindow>({
      windows: () => [one],
      send: () => {
        throw new Error('Object has been destroyed');
      },
    });
    expect(await settled(failing.flush())).toBe(true);
  });
});
