import { useState, type FocusEvent, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { AppSettings, WorkspaceInfo } from '@common/types';
import {
  Button,
  ConfirmDialog,
  Input,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  SwatchPicker,
  Text,
  ThemePicker,
  toast,
} from '@renderer/components';
import { usePlatform, usePlatformWords } from '@renderer/components/lib/platform';
import { ipc, trpc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { useModals } from '@renderer/app/modals';
import { SWATCH_HEX, swatchOf } from '@renderer/shared/lib/workspace/colors';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { OpenFolder } from '@renderer/components/ui/icons';
import { SettingSelect, SettingSwitch, SettingToggle, type Option } from './controls';
import { useSetSetting } from '../hooks/use-set-setting';
import styles from './SettingsPage.module.css';
import { useSettings } from '@renderer/shared/hooks/use-settings';
import { useOpenWorkspace } from '@renderer/shared/hooks/use-open-workspace';
import { useSetWorkspaceSetting } from '@renderer/shared/hooks/use-set-workspace-setting';

type General = AppSettings['general'];

const START_PAGES: readonly Option<General['defaultLandingPage']>[] = [
  { value: 'home', label: 'Home' },
  { value: 'tasks', label: 'Tasks' },
  { value: 'projects', label: 'Projects' },
  { value: 'notes', label: 'Notes' },
  { value: 'calendar', label: 'Calendar' },
];
const TIME_FORMATS: readonly Option<General['timeFormat']>[] = [
  { value: '12', label: '12 hour' },
  { value: '24', label: '24 hour' },
];

/** The open workspace's name and colour, saved with `workspaces.update`, and its folder. */
function WorkspaceSection({ workspace }: { workspace: WorkspaceInfo }) {
  const showError = useMutationErrorToast('Couldn’t change the workspace');
  const showFolderError = useMutationErrorToast();
  const { fileManager } = usePlatformWords();
  const update = useMutation(
    trpc.workspaces.update.mutationOptions({ onError: (e) => showError(e) }),
  );
  // the colour being saved shows at once
  const color = swatchOf(
    update.isPending && update.variables.color ? update.variables.color : workspace.color,
  );
  const [name, setName] = useState(workspace.name);
  const [shownName, setShownName] = useState(workspace.name);
  // a rename from elsewhere (the workspace menu) shows here
  if (workspace.name !== shownName) {
    setShownName(workspace.name);
    setName(workspace.name);
  }

  const saveName = (event: FocusEvent<HTMLInputElement>) => {
    const next = event.currentTarget.value.trim();
    if (next === '' || next === workspace.name) {
      setName(workspace.name);
      return;
    }
    update.mutate({ id: workspace.id, name: next });
  };

  return (
    <SettingsSection title="Workspace">
      <SettingsGroup>
        <SettingsRow
          label="Name"
          description="Shown in the sidebar and the window’s title."
          control={
            <Input
              aria-label="Workspace name"
              value={name}
              style={{ width: 220 }}
              onChange={(event) => setName(event.currentTarget.value)}
              onBlur={saveName}
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                  setName(workspace.name);
                  event.currentTarget.blur();
                }
              }}
            />
          }
        />
        <SettingsRow
          label="Colour"
          description="Colours the workspace’s tile."
          control={
            <SwatchPicker
              aria-label="Workspace colour"
              value={color}
              onValueChange={(swatch) =>
                update.mutate({ id: workspace.id, color: SWATCH_HEX[swatch] })
              }
            />
          }
        />
        <SettingsRow
          label="Folder"
          description={
            <Text size="xs" mono className={styles.path}>
              {workspace.path}
            </Text>
          }
          control={
            <Button
              icon={OpenFolder}
              onClick={() =>
                ipc.workspace.showInFolder
                  .mutate()
                  .catch((error: unknown) => showFolderError(error, 'Couldn’t show the folder'))
              }
            >
              Show in {fileManager}
            </Button>
          }
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

/** Delete: the workspace, after asking for its name. */
function DangerZone({ workspace }: { workspace: WorkspaceInfo }) {
  const modals = useModals();
  const navigate = useNavigate();
  const showError = useMutationErrorToast();
  const { computer } = usePlatformWords();

  const deleteWorkspace = () =>
    modals.open((props) => (
      <ConfirmDialog
        {...props}
        title="Delete workspace?"
        description={`Everything in ${workspace.name} is deleted from ${computer}: its tasks, projects, notes, calendars and connected accounts.`}
        irreversible
        actionLabel="Delete workspace"
        confirmText={workspace.name}
        onConfirm={() => {
          ipc.workspaces.delete
            .mutate({ id: workspace.id })
            // main closes the workspace first, and the window follows that to onboarding
            // (routing.md, "Changes that come from no navigation"); this covers the window
            // being busy loading when it did
            .then(() => navigate({ to: '/onboarding', replace: true }))
            .catch((error: unknown) => showError(error, 'Couldn’t delete the workspace'));
        }}
      >
        <KeyScope name="dialog" />
      </ConfirmDialog>
    ));

  return (
    <SettingsSection title="Delete">
      <SettingsGroup>
        <SettingsRow
          danger
          label="Delete workspace"
          description={`Deletes its tasks, notes and projects from ${computer}. This can’t be undone.`}
          control={
            <Button variant="destructive" onClick={deleteWorkspace}>
              Delete workspace…
            </Button>
          }
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

/**
 * Calendar, in the workspace's General: of its tasks, whether the calendar shows only the time
 * scheduled for them (`calendar.onlyScheduledTasks`, kept in the workspace's manifest). Whether it
 * shows tasks at all is the calendar's own Filter ("Tasks"), changed while looking at it.
 */
function WorkspaceCalendarSection({ workspace }: { workspace: WorkspaceInfo }) {
  const setSetting = useSetWorkspaceSetting();
  return (
    <SettingsSection title="Calendar">
      <SettingsGroup>
        <SettingsRow
          label="Only scheduled tasks"
          description="Show a task only where you’ve scheduled time for it, not on the day it’s due."
          control={
            <SettingSwitch
              label="Only scheduled tasks"
              checked={workspace.settings.calendar.onlyScheduledTasks}
              onChange={(value) => void setSetting({ path: 'calendar.onlyScheduledTasks', value })}
            />
          }
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

/**
 * Settings › General, under Current workspace: the open workspace's name, colour and folder, which
 * of its tasks its calendar shows, and deleting it (pages.md "Settings", General).
 */
export function WorkspaceSettings() {
  const workspace = useOpenWorkspace();
  if (!workspace) return null;
  return (
    <>
      <WorkspaceSection workspace={workspace} />
      <WorkspaceCalendarSection workspace={workspace} />
      <DangerZone workspace={workspace} />
    </>
  );
}

/**
 * Settings › Preferences, for every workspace: the theme and time format, what DevBrain opens to,
 * and the confirmations (pages.md "Settings", Preferences).
 */
export function PreferencesSettings() {
  const settings = useSettings();
  const set = useSetSetting();
  const { general } = settings;
  // Electron keeps login items on macOS and Windows only (src/main/runtime/login-item.ts)
  const platform = usePlatform();
  const canLaunchAtLogin = platform !== 'linux';
  return (
    <>
      <SettingsSection title="Appearance">
        <SettingsGroup>
          <SettingsRow
            stacked
            label="Theme"
            description="Pick one, or follow your system."
            control={
              <ThemePicker
                value={settings.theme}
                onValueChange={(value) => set({ path: 'settings.theme', value })}
              />
            }
          />
          <SettingsRow
            label="Time format"
            description="Used for times across DevBrain."
            control={
              <SettingToggle
                label="Time format"
                value={general.timeFormat}
                options={TIME_FORMATS}
                onChange={(value) => set({ path: 'settings.general.timeFormat', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Opening">
        <SettingsGroup>
          <SettingsRow
            label="Start page"
            description="The page DevBrain opens to."
            control={
              <SettingSelect
                label="Start page"
                value={general.defaultLandingPage}
                options={START_PAGES}
                onChange={(value) => set({ path: 'settings.general.defaultLandingPage', value })}
              />
            }
          />
          <SettingsRow
            label="Reopen last page"
            description="Open where you left off instead of the start page."
            control={
              <SettingSwitch
                label="Reopen last page"
                checked={general.openToLastPage}
                onChange={(value) => set({ path: 'settings.general.openToLastPage', value })}
              />
            }
          />
          {canLaunchAtLogin && (
            <SettingsRow
              label="Launch at login"
              description="Open DevBrain when you log in."
              control={
                <SettingSwitch
                  label="Launch at login"
                  checked={general.launchOnStartup}
                  onChange={(value) => set({ path: 'settings.general.launchOnStartup', value })}
                />
              }
            />
          )}
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Confirmations">
        <SettingsGroup>
          <SettingsRow
            label="Ask before moving to trash"
            description="Confirm before a task, project or note goes to the trash."
            control={
              <SettingSwitch
                label="Ask before moving to trash"
                checked={general.confirmBeforeArchiving}
                onChange={(value) =>
                  set({ path: 'settings.general.confirmBeforeArchiving', value })
                }
              />
            }
          />
          <SettingsRow
            label="Ask before deleting forever"
            description="Confirm before deleting from the trash."
            control={
              <SettingSwitch
                label="Ask before deleting forever"
                checked={general.confirmBeforeDeleting}
                onChange={(value) => set({ path: 'settings.general.confirmBeforeDeleting', value })}
              />
            }
          />
        </SettingsGroup>
      </SettingsSection>
    </>
  );
}

/** Reset settings: every workspace's settings back to their defaults, after asking. */
export function ResetSettingsSection() {
  const modals = useModals();
  const queryClient = useQueryClient();
  const showError = useMutationErrorToast();
  const resetSettings = () =>
    modals.open((props) => (
      <ConfirmDialog
        {...props}
        title="Reset settings?"
        description="Every setting goes back to its default. Your workspaces and everything in them are kept."
        actionLabel="Reset settings"
        onConfirm={() => {
          ipc.settings.reset
            .mutate()
            .then((settings) => {
              queryClient.setQueryData(trpc.settings.get.queryKey(), settings);
              toast({ tone: 'success', title: 'Settings reset' });
            })
            .catch((error: unknown) => showError(error, 'Couldn’t reset the settings'));
        }}
      >
        <KeyScope name="dialog" />
      </ConfirmDialog>
    ));

  return (
    <SettingsSection title="Reset">
      <SettingsGroup>
        <SettingsRow
          label="Reset settings"
          description="Puts every setting back to its default, in every workspace. Your data is kept."
          control={<Button onClick={resetSettings}>Reset settings…</Button>}
        />
      </SettingsGroup>
    </SettingsSection>
  );
}
