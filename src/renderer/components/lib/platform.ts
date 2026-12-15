import { createContext, useCallback, useContext } from 'react';

/**
 * The platform the window runs on, as far as the page cares: who draws the window controls
 * (src/main/runtime/window-chrome.ts) and how keys are named.
 *
 * - `macos`: the system draws the traffic lights over the page's top left; keys read ⌘, ⇧, ⌥.
 * - `windows`: Windows draws minimise, maximise and close over the page's top right, and the page
 *   draws a menu button for the menu bar it doesn't show; keys read Ctrl, Shift, Alt.
 * - `linux`: the system frame draws the title bar and menu bar above the page; keys as Windows.
 */
export type Platform = 'macos' | 'windows' | 'linux';

/** Node's `process.platform` as a `Platform`: anything but macOS and Windows keeps a system frame. */
export function platformFromNode(nodePlatform: string): Platform {
  if (nodePlatform === 'darwin') return 'macos';
  if (nodePlatform === 'win32') return 'windows';
  return 'linux';
}

/**
 * This page's platform, from the preload's bridge. Without a bridge (Storybook, tests) it is
 * macOS, which the designs are drawn for; stories pick another with `WindowFrameProvider`.
 */
export function detectPlatform(): Platform {
  const nodePlatform = window.ipcBridge?.platform;
  return nodePlatform ? platformFromNode(nodePlatform) : 'macos';
}

/**
 * Who draws the window controls: `system`, in the app, where the system draws them and the page
 * only keeps their space; `drawn`, where the page paints stand-ins (stories, mock-ups).
 */
export type WindowControls = 'system' | 'drawn';

/** The window around the page, as the title bar, the shell and key names need it. */
export interface WindowFrame {
  platform: Platform;
  controls: WindowControls;
  /**
   * Pops up the app menu at a point in the window (CSS pixels from its top left): the Windows
   * title bar's menu button, as Windows shows no menu bar there. The app calls `app.showMenu`.
   */
  onOpenAppMenu?: (at: { x: number; y: number }) => void;
}

const WindowFrameContext = createContext<WindowFrame>({
  platform: detectPlatform(),
  controls: 'system',
});

/**
 * Sets the window frame for a subtree: the app's root (with `onOpenAppMenu`), and stories, which
 * pick a platform and draw the controls. Without one, the platform is detected and the system
 * draws the controls.
 */
export const WindowFrameProvider = WindowFrameContext.Provider;

export function useWindowFrame(): WindowFrame {
  return useContext(WindowFrameContext);
}

export function usePlatform(): Platform {
  return useWindowFrame().platform;
}

/**
 * How the UI names the platform's things, as the menu bar does (src/main/runtime/menu.ts):
 * `fileManager` for "Show in Finder" ("Explorer" on Windows, "File Manager" on Linux) and
 * `computer` for where DevBrain keeps data ("this Mac", "this PC", "this computer").
 */
export interface PlatformWords {
  fileManager: 'Finder' | 'Explorer' | 'File Manager';
  computer: 'this Mac' | 'this PC' | 'this computer';
}

export function platformWords(platform: Platform): PlatformWords {
  if (platform === 'macos') return { fileManager: 'Finder', computer: 'this Mac' };
  if (platform === 'windows') return { fileManager: 'Explorer', computer: 'this PC' };
  return { fileManager: 'File Manager', computer: 'this computer' };
}

/** `platformWords` for this subtree's platform. */
export function usePlatformWords(): PlatformWords {
  return platformWords(usePlatform());
}

// macOS's modifier glyphs, in the order Windows and Linux write them: Ctrl+Alt+Shift+key
const MODIFIERS: [glyph: string, name: string][] = [
  ['⌘', 'Ctrl'],
  ['⌃', 'Ctrl'],
  ['⌥', 'Alt'],
  ['⇧', 'Shift'],
];
// keys whose glyph only macOS uses, named as the key caps on other keyboards
const KEY_NAMES: Record<string, string> = { '↵': 'Enter', '⌫': 'Backspace', '⌦': 'Delete' };

/**
 * Keys written as on macOS ("⌘K", "⌘⇧X", "⇧2", "⌘↵"), named for `platform`: on Windows and Linux
 * "Ctrl+K", "Ctrl+Shift+X", "Shift+2", "Ctrl+Enter". Only a chord with a modifier changes, so a
 * lone key ("↵", "f") or a sequence ("g t") reads the same everywhere. ⌘ is Ctrl because the app's
 * shortcuts are bound to Mod, which is Ctrl off macOS.
 */
export function formatKeys(keys: string, platform: Platform): string {
  if (platform === 'macos') return keys;
  const names = MODIFIERS.filter(([glyph]) => keys.includes(glyph)).map(([, name]) => name);
  if (names.length === 0) return keys;
  let key = keys;
  for (const [glyph] of MODIFIERS) key = key.split(glyph).join('');
  const parts = [...new Set(names)];
  if (key !== '') parts.push(KEY_NAMES[key] ?? key);
  return parts.join('+');
}

// the names `aria-keyshortcuts` gives the modifiers (WAI-ARIA's, from the UI Events spec)
const ARIA_MODIFIERS: [glyph: string, mac: string, other: string][] = [
  ['⌘', 'Meta', 'Control'],
  ['⌃', 'Control', 'Control'],
  ['⌥', 'Alt', 'Alt'],
  ['⇧', 'Shift', 'Shift'],
];
const ARIA_KEYS: Record<string, string> = {
  '↵': 'Enter',
  '⌫': 'Backspace',
  '⌦': 'Delete',
  '↑': 'ArrowUp',
  '↓': 'ArrowDown',
  '←': 'ArrowLeft',
  '→': 'ArrowRight',
  Esc: 'Escape',
};
// the modifiers and keys as Windows and Linux write them ("Ctrl+Backspace"), as `aria-keyshortcuts`
// names them
const ARIA_NAMES: Record<string, string> = {
  Ctrl: 'Control',
  Cmd: 'Meta',
  Option: 'Alt',
  Del: 'Delete',
  ...ARIA_KEYS,
};

/**
 * Keys written as on macOS ("⌘K", "⌘⇧X") as `aria-keyshortcuts` names them for `platform`:
 * "Meta+K" on macOS and "Control+K" elsewhere, as ⌘ is Mod (Ctrl off macOS), like `formatKeys`.
 * Keys already named for Windows and Linux ("Ctrl+Backspace", what `formatKeys` gives there) are
 * named too. A sequence ("G T": one key, then the other) has no `aria-keyshortcuts` form, as a
 * space there separates alternatives: it gives `undefined`.
 */
export function ariaKeyShortcuts(keys: string, platform: Platform): string | undefined {
  const trimmed = keys.trim();
  if (trimmed === '' || /\s/.test(trimmed)) return undefined;
  // "Ctrl+Shift+K": named parts joined by "+" (a lone "+" key is a key, not a join)
  if (/[A-Za-z]\+./.test(trimmed)) {
    return trimmed
      .split('+')
      .map((part) => ARIA_NAMES[part] ?? part)
      .join('+');
  }
  const parts = ARIA_MODIFIERS.filter(([glyph]) => trimmed.includes(glyph)).map(([, mac, other]) =>
    platform === 'macos' ? mac : other,
  );
  let key = trimmed;
  for (const [glyph] of ARIA_MODIFIERS) key = key.split(glyph).join('');
  if (key !== '') parts.push(ARIA_KEYS[key] ?? key);
  return [...new Set(parts)].join('+');
}

/** `ariaKeyShortcuts` for this subtree's platform, for a text shortcut; `undefined` otherwise. */
export function useAriaKeyShortcuts(): (keys: unknown) => string | undefined {
  const platform = usePlatform();
  return useCallback(
    (keys: unknown) => (typeof keys === 'string' ? ariaKeyShortcuts(keys, platform) : undefined),
    [platform],
  );
}

/** `formatKeys` for this subtree's platform. */
export function useFormatKeys(): (keys: string) => string {
  const platform = usePlatform();
  return useCallback((keys: string) => formatKeys(keys, platform), [platform]);
}
