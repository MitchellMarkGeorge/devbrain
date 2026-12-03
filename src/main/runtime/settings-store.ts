import Store from 'electron-store';
import type { OpenSettingsStore } from '@main/core';
import type { SettingsFile } from '@common/types';
import type { WindowState, WindowStateStore } from './window-state';

// the DevBrain folder's settings.json, through electron-store
export const openElectronSettingsStore: OpenSettingsStore = (rootPath, defaults) =>
  new Store<SettingsFile>({ name: 'settings', cwd: rootPath, defaults });

// this computer's window state (window-state.ts), in Electron's userData folder: never in the
// DevBrain folder, which can move to another computer
export const openElectronWindowStateStore = (): WindowStateStore =>
  new Store<{ window?: WindowState }>({ name: 'window-state' });
