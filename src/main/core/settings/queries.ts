import type { SettingsFile } from '@common/types';
import type { AppScope } from '../scope';
import type { DotPathValue, DotPaths } from './types';

/**
 * The value at a dot path of the settings file: one setting ('settings.general.timeFormat'), a
 * group of them ('settings.calendar'), or the app's state beside them ('state.lastWorkspaceId').
 */
export function getSetting<P extends DotPaths<SettingsFile>>(
  app: Pick<AppScope, 'settingsFile'>,
  path: P,
): DotPathValue<SettingsFile, P> {
  return app.settingsFile.get(path) as DotPathValue<SettingsFile, P>;
}
