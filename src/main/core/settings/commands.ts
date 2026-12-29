import type { SettingsFile } from '@common/types';
import type { AppScope } from '../scope';
import { getDefaults } from './defaults';
import { getSetting } from './queries';
import type { DotPathValue, DotPaths } from './types';

// what a settings command works with
export type SettingsWrite = Pick<AppScope, 'settingsFile' | 'changes'>;

/**
 * Writes the value at a dot path of the settings file, leaving the others as they are. A write
 * under `settings` is announced, with every setting as it now is; one to the app's state beside
 * them announces nothing.
 */
export function setSetting<P extends DotPaths<SettingsFile>>(
  app: SettingsWrite,
  path: P,
  value: DotPathValue<SettingsFile, P>,
): void {
  app.settingsFile.set(path, value);
  if (path === 'settings' || path.startsWith('settings.')) announceSettings(app);
}

// puts every user setting back to its default; the app's state (the last workspace) is kept
export function resetSettings(app: SettingsWrite & Pick<AppScope, 'rootPath'>): void {
  app.settingsFile.set('settings', getDefaults(app.rootPath).settings);
  announceSettings(app);
}

function announceSettings(app: SettingsWrite): void {
  app.changes.emit({ area: 'settings', type: 'updated', settings: getSetting(app, 'settings') });
}
