import { z } from 'zod';

// The window's size, position and state (maximized, full screen), kept from one launch to the
// next. It belongs to this computer's screens, not to the user's settings or a workspace, so it is
// kept in Electron's userData folder (window-state.json), apart from settings.json and the
// workspace manifests, which can move to another computer with their folders.

/** A rectangle in screen coordinates (DIPs), as Electron's bounds and displays give them. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The design system's smallest window (window-min-width, window-min-height): below it the sidebar
 * rail, the task rows and the week grid stop fitting.
 */
export const MIN_WINDOW_SIZE = { width: 960, height: 640 } as const;

/** The size a window opens at with nothing saved, centred on the primary display. */
export const DEFAULT_WINDOW_SIZE = { width: 1200, height: 800 } as const;

const rectSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const windowStateSchema = z.object({
  // the window's bounds when neither maximized nor full screen (its normal bounds)
  bounds: rectSchema,
  maximized: z.boolean(),
  fullScreen: z.boolean(),
});

export type WindowState = z.infer<typeof windowStateSchema>;

/** Where the state is kept: an electron-store in production, a map in tests. */
export interface WindowStateStore {
  get(key: 'window'): unknown;
  set(key: 'window', value: WindowState): void;
}

/** The saved state, or null when there is none or it is not one (an older or hand-edited file). */
export function loadWindowState(store: WindowStateStore): WindowState | null {
  try {
    return windowStateSchema.safeParse(store.get('window')).data ?? null;
  } catch {
    return null;
  }
}

/** Saves the state; a failed write is passed to `onError` and costs nothing else. */
export function saveWindowState(
  store: WindowStateStore,
  state: WindowState,
  onError?: (error: unknown) => void,
): void {
  try {
    store.set('window', state);
  } catch (error) {
    onError?.(error);
  }
}

function overlap(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

// how far the centre of `a` is from `b` (0 inside it)
function distance(a: Rect, b: Rect): number {
  const cx = a.x + a.width / 2;
  const cy = a.y + a.height / 2;
  const dx = Math.max(b.x - cx, 0, cx - (b.x + b.width));
  const dy = Math.max(b.y - cy, 0, cy - (b.y + b.height));
  return Math.hypot(dx, dy);
}

/**
 * Saved bounds as they can be shown on the displays there are now (each display's work area, as
 * `screen.getAllDisplays()` gives them): on the display the window overlaps most, or, when it
 * overlaps none (a monitor unplugged since), the nearest one. There the window is made no smaller
 * than `min` and no larger than the work area, and moved, if it must be, to lie wholly inside it,
 * so its title bar can always be reached. Null when there is no display.
 */
export function fitBoundsToDisplays(
  bounds: Rect,
  workAreas: readonly Rect[],
  min: { width: number; height: number } = MIN_WINDOW_SIZE,
): Rect | null {
  if (workAreas.length === 0) return null;
  const best = workAreas.reduce((a, b) => {
    const [overlapA, overlapB] = [overlap(bounds, a), overlap(bounds, b)];
    if (overlapA !== overlapB) return overlapB > overlapA ? b : a;
    return distance(bounds, b) < distance(bounds, a) ? b : a;
  });
  // the minimum wins over a work area smaller than it, as BrowserWindow's own minimum does
  const width = Math.max(Math.min(bounds.width, best.width), min.width);
  const height = Math.max(Math.min(bounds.height, best.height), min.height);
  const x = Math.min(Math.max(bounds.x, best.x), best.x + best.width - width);
  const y = Math.min(Math.max(bounds.y, best.y), best.y + best.height - height);
  return {
    x: Math.round(Math.max(x, best.x)),
    y: Math.round(Math.max(y, best.y)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** The parts of a BrowserWindow followed here. */
export interface TrackedWindow {
  on(
    event:
      | 'resize'
      | 'move'
      | 'maximize'
      | 'unmaximize'
      | 'enter-full-screen'
      | 'leave-full-screen'
      | 'close'
      | 'closed',
    listener: () => void,
  ): unknown;
  getNormalBounds(): Rect;
  isMaximized(): boolean;
  isFullScreen(): boolean;
  isDestroyed(): boolean;
}

export const SAVE_DELAY_MS = 500;

/**
 * Saves the window's state as it moves, resizes or changes state, at most once per `delayMs`
 * after the last change, and at once as it closes. Its normal bounds are what is saved, so a
 * maximized or full-screen window restores to the size it had before.
 */
export function trackWindowState(
  win: TrackedWindow,
  save: (state: WindowState) => void,
  delayMs = SAVE_DELAY_MS,
): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const saveNow = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (win.isDestroyed()) return;
    save({
      bounds: win.getNormalBounds(),
      maximized: win.isMaximized(),
      fullScreen: win.isFullScreen(),
    });
  };
  const saveSoon = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(saveNow, delayMs);
  };
  for (const event of [
    'resize',
    'move',
    'maximize',
    'unmaximize',
    'enter-full-screen',
    'leave-full-screen',
  ] as const) {
    win.on(event, saveSoon);
  }
  win.on('close', saveNow);
  win.on('closed', () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  });
}

/**
 * What a new window opens with: the saved bounds fitted to the displays, and whether to maximize
 * it or make it full screen once made (full screen on macOS only, where it is a space of its own).
 * With nothing saved, or no display, the default size, centred.
 */
export function restoredWindow(
  state: WindowState | null,
  workAreas: readonly Rect[],
  platform: NodeJS.Platform,
): {
  bounds: Partial<Rect> & { width: number; height: number };
  maximized: boolean;
  fullScreen: boolean;
} {
  const fitted = state ? fitBoundsToDisplays(state.bounds, workAreas) : null;
  if (!state || !fitted) {
    return { bounds: { ...DEFAULT_WINDOW_SIZE }, maximized: false, fullScreen: false };
  }
  return {
    bounds: fitted,
    maximized: state.maximized,
    fullScreen: platform === 'darwin' && state.fullScreen,
  };
}
