import { useQuery } from '@tanstack/react-query';
import { Button, SettingsGroup, SettingsRow, SettingsSection } from '@renderer/components';
import { useFormat } from '@renderer/components/lib/format';
import { trpc } from '@renderer/ipc';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useSettings } from '@renderer/shared/hooks/use-settings';
import { SettingSwitch } from './controls';
import { useSetSetting } from '../hooks/use-set-setting';
import { useUpdateActions } from '../hooks/use-updates';
import { updateStatusLine } from '../lib/update-status';

/**
 * Settings › Preferences' Updates: whether DevBrain looks for new versions on its own, and the
 * version running, with where the last check or download has got to and the button that acts on
 * it (Check for updates, Restart to update, or Download for a copy that doesn't install its own).
 */
export function UpdateSettings() {
  const settings = useSettings();
  const set = useSetSetting();
  const act = useUpdateActions();
  const format = useFormat('minute');
  const updates = useQuery(trpc.updates.state.queryOptions());
  const state = updates.data;
  const line = state
    ? updateStatusLine(
        state,
        state.checkedAt === null ? null : format.formatTime(new Date(state.checkedAt)),
      )
    : null;
  // a copy that installs its own downloads them too; one that doesn't only says there is one
  const installs = state?.mode !== 'notify';
  return (
    <SettingsSection title="Updates">
      <SettingsGroup>
        {state?.mode !== 'none' && (
          <SettingsRow
            label="Update automatically"
            description={
              installs
                ? 'Look for a new version when DevBrain opens and every few hours, and download it.'
                : 'Look for a new version when DevBrain opens and every few hours.'
            }
            control={
              <SettingSwitch
                label="Update automatically"
                checked={settings.general.automaticUpdates}
                onChange={(value) => set({ path: 'settings.general.automaticUpdates', value })}
              />
            }
          />
        )}
        {updates.isError ? (
          <LoadError
            title="Couldn’t read the version"
            description="Something went wrong reading DevBrain’s update state."
            onRetry={() => void updates.refetch()}
          />
        ) : (
          <SettingsRow
            label={state ? `Version ${state.currentVersion}` : 'Version'}
            description={line?.text ?? undefined}
            control={
              line?.action ? (
                <Button
                  disabled={line.action.disabled}
                  onClick={() => line.action && act(line.action.kind)}
                >
                  {line.action.label}
                </Button>
              ) : undefined
            }
          />
        )}
      </SettingsGroup>
    </SettingsSection>
  );
}
