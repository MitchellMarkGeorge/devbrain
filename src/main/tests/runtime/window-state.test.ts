import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WINDOW_SIZE,
  fitBoundsToDisplays,
  loadWindowState,
  MIN_WINDOW_SIZE,
  type Rect,
  restoredWindow,
  saveWindowState,
  trackWindowState,
  type WindowState,
  type WindowStateStore,
} from '@main/runtime/window-state';

// The window's size and position, kept from one launch to the next: saved bounds fitted to the
// displays there are now, and the state read, written and followed as the window changes.

const LAPTOP: Rect = { x: 0, y: 25, width: 1440, height: 875 };
// a monitor to the laptop's right
const MONITOR: Rect = { x: 1440, y: 0, width: 2560, height: 1415 };

describe('fitBoundsToDisplays', () => {
  it('keeps bounds that lie on a display as they are', () => {
    const bounds = { x: 100, y: 100, width: 1200, height: 800 };
    expect(fitBoundsToDisplays(bounds, [LAPTOP])).toEqual(bounds);
    const onMonitor = { x: 2000, y: 200, width: 1600, height: 1000 };
    expect(fitBoundsToDisplays(onMonitor, [LAPTOP, MONITOR])).toEqual(onMonitor);
  });

  it('moves a window from a display that is gone onto the nearest one', () => {
    // saved on the monitor, which is unplugged now
    const onMonitor = { x: 2000, y: 200, width: 1200, height: 800 };
    // at the laptop's right edge, and up so its bottom fits
    expect(fitBoundsToDisplays(onMonitor, [LAPTOP])).toEqual({
      x: 240,
      y: 100,
      width: 1200,
      height: 800,
    });
    // far to the left of anything
    expect(fitBoundsToDisplays({ x: -5000, y: 50, width: 1000, height: 700 }, [LAPTOP])).toEqual({
      x: 0,
      y: 50,
      width: 1000,
      height: 700,
    });
  });

  it('puts a window that hangs off the edge wholly on the display it overlaps most', () => {
    // its title bar above the work area, and its right side past the laptop's edge
    expect(
      fitBoundsToDisplays({ x: 1000, y: -100, width: 1200, height: 800 }, [LAPTOP, MONITOR]),
    ).toEqual({ x: 1440, y: 0, width: 1200, height: 800 });
    expect(fitBoundsToDisplays({ x: 600, y: 0, width: 1200, height: 800 }, [LAPTOP])).toEqual({
      x: 240,
      y: 25,
      width: 1200,
      height: 800,
    });
  });

  it('shrinks a window larger than its display, but never below the smallest window', () => {
    const big = { x: 0, y: 0, width: 2400, height: 1400 };
    expect(fitBoundsToDisplays(big, [LAPTOP])).toEqual({ ...LAPTOP });
    const small = { x: 0, y: 0, width: 800, height: 600 };
    expect(fitBoundsToDisplays(small, [LAPTOP])).toEqual({
      x: 0,
      y: 25,
      width: MIN_WINDOW_SIZE.width,
      height: MIN_WINDOW_SIZE.height,
    });
    // a display smaller than the smallest window: the minimum wins, at the display's corner
    const tiny = { x: 0, y: 0, width: 800, height: 600 };
    expect(fitBoundsToDisplays(big, [tiny])).toEqual({
      x: 0,
      y: 0,
      width: MIN_WINDOW_SIZE.width,
      height: MIN_WINDOW_SIZE.height,
    });
  });

  it('is null with no display', () => {
    expect(fitBoundsToDisplays({ x: 0, y: 0, width: 1200, height: 800 }, [])).toBeNull();
  });
});

describe('restoredWindow', () => {
  const saved: WindowState = {
    bounds: { x: 100, y: 100, width: 1300, height: 780 },
    maximized: true,
    fullScreen: true,
  };

  it('opens at the default size, centred, with nothing saved', () => {
    expect(restoredWindow(null, [LAPTOP], 'darwin')).toEqual({
      bounds: { ...DEFAULT_WINDOW_SIZE },
      maximized: false,
      fullScreen: false,
    });
    expect(restoredWindow(saved, [], 'darwin').bounds).toEqual({ ...DEFAULT_WINDOW_SIZE });
  });

  it('restores the bounds, maximized, and full screen on macOS only', () => {
    expect(restoredWindow(saved, [LAPTOP], 'darwin')).toEqual({
      bounds: saved.bounds,
      maximized: true,
      fullScreen: true,
    });
    expect(restoredWindow(saved, [LAPTOP], 'win32')).toMatchObject({
      maximized: true,
      fullScreen: false,
    });
  });
});

function mapStore(initial?: unknown): WindowStateStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  if (initial !== undefined) data.set('window', initial);
  return { data, get: (key) => data.get(key), set: (key, value) => void data.set(key, value) };
}

describe('loadWindowState and saveWindowState', () => {
  const state: WindowState = {
    bounds: { x: 10, y: 20, width: 1200, height: 800 },
    maximized: false,
    fullScreen: false,
  };

  it('reads back what was saved', () => {
    const store = mapStore();
    saveWindowState(store, state);
    expect(loadWindowState(store)).toEqual(state);
  });

  it('reads nothing saved, or a state that is not one, as none', () => {
    expect(loadWindowState(mapStore())).toBeNull();
    expect(loadWindowState(mapStore({ bounds: { x: 0, y: 0 } }))).toBeNull();
    expect(loadWindowState(mapStore({ ...state, bounds: { ...state.bounds, width: -1 } }))).toBe(
      null,
    );
    expect(loadWindowState(mapStore('1200x800'))).toBeNull();
    const throwing: WindowStateStore = {
      get: () => {
        throw new Error('unreadable');
      },
      set: () => {},
    };
    expect(loadWindowState(throwing)).toBeNull();
  });

  it('passes a failed write to onError', () => {
    const error = new Error('read-only');
    const onError = vi.fn();
    saveWindowState(
      {
        get: () => undefined,
        set: () => {
          throw error;
        },
      },
      state,
      onError,
    );
    expect(onError).toHaveBeenCalledWith(error);
  });
});

describe('trackWindowState', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function fakeWindow() {
    const emitter = new EventEmitter();
    const win = {
      bounds: { x: 0, y: 0, width: 1200, height: 800 },
      maximized: false,
      fullScreen: false,
      destroyed: false,
      on: (event: string, listener: () => void) => emitter.on(event, listener),
      emit: (event: string) => emitter.emit(event),
      getNormalBounds() {
        return { ...this.bounds };
      },
      isMaximized() {
        return this.maximized;
      },
      isFullScreen() {
        return this.fullScreen;
      },
      isDestroyed() {
        return this.destroyed;
      },
    };
    return win;
  }

  it('saves once the window has stopped moving or resizing', () => {
    const win = fakeWindow();
    const save = vi.fn();
    trackWindowState(win, save, 500);
    win.bounds = { x: 50, y: 0, width: 1200, height: 800 };
    win.emit('move');
    vi.advanceTimersByTime(300);
    win.bounds = { x: 50, y: 0, width: 1300, height: 900 };
    win.emit('resize');
    vi.advanceTimersByTime(300);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({
      bounds: { x: 50, y: 0, width: 1300, height: 900 },
      maximized: false,
      fullScreen: false,
    });
  });

  it('saves the normal bounds with the state when maximized or made full screen', () => {
    const win = fakeWindow();
    const save = vi.fn();
    trackWindowState(win, save, 500);
    win.maximized = true;
    win.emit('maximize');
    vi.advanceTimersByTime(500);
    win.fullScreen = true;
    win.emit('enter-full-screen');
    vi.advanceTimersByTime(500);
    expect(save.mock.calls.map(([state]) => state)).toEqual([
      { bounds: win.bounds, maximized: true, fullScreen: false },
      { bounds: win.bounds, maximized: true, fullScreen: true },
    ]);
  });

  it('saves at once as the window closes, and nothing after it has gone', () => {
    const win = fakeWindow();
    const save = vi.fn();
    trackWindowState(win, save, 500);
    win.bounds = { x: 5, y: 5, width: 1000, height: 700 };
    win.emit('resize');
    win.emit('close');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].bounds).toEqual({ x: 5, y: 5, width: 1000, height: 700 });

    win.emit('move');
    win.destroyed = true;
    win.emit('closed');
    vi.advanceTimersByTime(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
