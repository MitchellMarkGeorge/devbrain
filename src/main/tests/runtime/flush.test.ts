import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWindowFlusher, FLUSH_TIMEOUT_MS, type FlushableWindow } from '@main/runtime/flush';

// Main asks the window to save what is typed before a quit, a close or a reload, and waits for
// its answer, for a moment at most.

function fakeWindow(state: { destroyed?: boolean; loading?: boolean; crashed?: boolean } = {}) {
  const send = vi.fn<FlushableWindow['webContents']['send']>();
  const window: FlushableWindow = {
    isDestroyed: () => state.destroyed ?? false,
    webContents: {
      isLoading: () => state.loading ?? false,
      isCrashed: () => state.crashed ?? false,
      send,
    },
  };
  return { window, send };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  await vi.advanceTimersByTimeAsync(0);
  return done;
}

describe('createWindowFlusher', () => {
  it('asks the window, and waits until it has answered', async () => {
    const { window, send } = fakeWindow();
    const flusher = createWindowFlusher({ window: () => window });

    const flushing = flusher.flush();
    expect(send).toHaveBeenCalledExactlyOnceWith('ipc-event:app.flush', null);
    expect(await settled(flushing)).toBe(false);

    flusher.flushed();
    expect(await settled(flushing)).toBe(true);
  });

  it('asks once when asked again while it waits, and again afterwards', async () => {
    const { window, send } = fakeWindow();
    const flusher = createWindowFlusher({ window: () => window });

    const first = flusher.flush();
    const second = flusher.flush();
    expect(send).toHaveBeenCalledOnce();
    flusher.flushed();
    expect(await settled(first)).toBe(true);
    expect(await settled(second)).toBe(true);

    void flusher.flush();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('stops waiting for a window that does not answer in time, and ignores a late answer', async () => {
    const { window } = fakeWindow();
    const flusher = createWindowFlusher({ window: () => window });

    const flushing = flusher.flush();
    await vi.advanceTimersByTimeAsync(FLUSH_TIMEOUT_MS - 1);
    expect(await settled(flushing)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await settled(flushing)).toBe(true);

    expect(() => flusher.flushed()).not.toThrow();
  });

  it('asks nothing when there is no window, or it is gone, still loading or crashed', async () => {
    expect(await settled(createWindowFlusher({ window: () => null }).flush())).toBe(true);
    for (const state of [{ destroyed: true }, { loading: true }, { crashed: true }]) {
      const { window, send } = fakeWindow(state);
      expect(await settled(createWindowFlusher({ window: () => window }).flush())).toBe(true);
      expect(send).not.toHaveBeenCalled();
    }
  });

  it('does not wait when the window cannot be sent to', async () => {
    const { window, send } = fakeWindow();
    send.mockImplementation(() => {
      throw new Error('Object has been destroyed');
    });
    expect(await settled(createWindowFlusher({ window: () => window }).flush())).toBe(true);
  });
});
