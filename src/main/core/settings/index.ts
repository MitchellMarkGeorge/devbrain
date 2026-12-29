// The settings area: what other areas, the IPC layer and the runtime import.
export { getSetting } from './queries';
export { resetSettings, setSetting, type SettingsWrite } from './commands';
export { openSettingsFile } from './open';
export type { OpenSettingsStore, SettingsStore } from './store';
export type { DotPathValue, DotPaths, SettingsChange } from './types';
