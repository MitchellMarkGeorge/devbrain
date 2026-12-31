import { type AppSettings, appSettingsSchema, type SettingsFile } from '@common/types';
import {
  getSetting,
  resetSettings,
  setSetting,
  type DotPathValue,
  type DotPaths,
} from '@main/core/settings';
import { appProcedure } from '../procedures';
import { t } from '../trpc';
import { zPathUpdate } from '../zod';

// The user's settings. The app's state beside them in the settings file is main's alone (the
// workspaces routes write lastWorkspaceId, runtime/last-page.ts the last page, the notifications
// routes notificationsChecked).

// a dot path to one setting or a group of them, under `settings`: 'settings.general.timeFormat',
// 'settings.calendar'
type SettingPath = Extract<DotPaths<SettingsFile>, `settings.${string}`>;

// a path with a value of its type
type SettingUpdate = {
  [P in SettingPath]: { path: P; value: DotPathValue<SettingsFile, P> };
}[SettingPath];

// the path picks the schema the value is checked against; a path outside `settings` is refused
const settingUpdateSchema = zPathUpdate<SettingUpdate>(appSettingsSchema, 'settings');

export const settingsRouter = t.router({
  get: appProcedure.query(({ ctx }): AppSettings => getSetting(ctx.app, 'settings')),

  // Replaces the settings with the ones given, checked against core's schema, and returns them.
  // Two quick edits can race here, each sending every setting; prefer `set`.
  update: appProcedure.input(appSettingsSchema).mutation(({ ctx, input }): AppSettings => {
    setSetting(ctx.app, 'settings', input);
    return getSetting(ctx.app, 'settings');
  }),

  // Writes one setting, or one group of them ('settings.calendar'), leaving the others as they
  // are, and returns every setting. The value is checked against the path's part of core's schema.
  set: appProcedure
    .input(settingUpdateSchema)
    .mutation(({ ctx, input: { path, value } }): AppSettings => {
      setSetting(ctx.app, path, value);
      return getSetting(ctx.app, 'settings');
    }),

  // puts every setting back to its default and returns them; the app's state is kept
  reset: appProcedure.mutation(({ ctx }): AppSettings => {
    resetSettings(ctx.app);
    return getSetting(ctx.app, 'settings');
  }),

  // Shows the data folder (the DevBrain folder that is open) in the file manager. The path is the
  // one DevBrain opened, never input, not even the devBrainPath setting the renderer can write
  showDataFolder: appProcedure.mutation(({ ctx }) => ctx.desktop.openFolder(ctx.app.rootPath)),
});
