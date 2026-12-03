import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

describe('loadWindowState and saveWindowState', () => {
  const state: WindowState = {
    bounds: { x: 10, y: 20, width: 1200, height: 800 },
    maximized: false,
    fullScreen: false,
  };
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'window-state-'));
    file = path.join(dir, 'window-state.json');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('reads back what was saved, kept under "window" as before', () => {
    saveWindowState(file, state);
    expect(loadWindowState(file)).toEqual(state);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ window: state });
    // a later save replaces it
    const moved = { ...state, maximized: true };
    saveWindowState(file, moved);
    expect(loadWindowState(file)).toEqual(moved);
  });

  it('reads no file, a damaged one, or a state that is not one, as none', () => {
    expect(loadWindowState(file)).toBeNull();
    for (const content of [
      '',
      '{"window": {"bounds": ',
      'null',
      '"1200x800"',
      JSON.stringify({ window: { bounds: { x: 0, y: 0 } } }),
      JSON.stringify({ window: { ...state, bounds: { ...state.bounds, width: -1 } } }),
      // the state itself, not under "window"
      JSON.stringify(state),
    ]) {
      fs.writeFileSync(file, content);
      expect(loadWindowState(file), content).toBeNull();
    }
    // not a file at all
    expect(loadWindowState(dir)).toBeNull();
  });

  it('passes a failed write to onError, leaving the state saved before', () => {
    saveWindowState(file, state);
    const onError = vi.fn();
    // a folder in the file's place: the write can't replace it
    const blocked = path.join(dir, 'blocked.json');
    fs.mkdirSync(blocked);
    saveWindowState(blocked, state, onError);
    expect(onError).toHaveBeenCalledOnce();
    expect(loadWindowState(file)).toEqual(state);
  });
});

describe('trackWindowState', () => {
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

  it('saves nothing as the window moves, resizes or changes state', () => {
    const win = fakeWindow();
    const save = vi.fn();
    trackWindowState(win, save);
    for (const event of ['move', 'resize', 'maximize', 'enter-full-screen']) win.emit(event);
    expect(save).not.toHaveBeenCalled();
  });

  it('saves its normal bounds and state as it closes, each time', () => {
    const win = fakeWindow();
    const save = vi.fn();
    trackWindowState(win, save);
    win.bounds = { x: 50, y: 40, width: 1300, height: 900 };
    win.emit('close');
    // on macOS a close only hides it: maximized and closed again later
    win.maximized = true;
    win.emit('close');
    expect(save.mock.calls.map(([state]) => state)).toEqual([
      { bounds: { x: 50, y: 40, width: 1300, height: 900 }, maximized: false, fullScreen: false },
      { bounds: { x: 50, y: 40, width: 1300, height: 900 }, maximized: true, fullScreen: false },
    ]);
  });

  it('saves nothing for a window already destroyed', () => {
    const win = fakeWindow();
    const save = vi.fn();
    trackWindowState(win, save);
    win.destroyed = true;
    win.emit('close');
    expect(save).not.toHaveBeenCalled();
  });
});
