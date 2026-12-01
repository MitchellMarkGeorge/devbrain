import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { DOWNLOAD_PAGE_URL } from '@common/links';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
} from '@renderer/components';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { ipc, trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useTransfers } from '../hooks/use-transfers';

/** Settings › Data & storage, for every workspace: where DevBrain keeps them (Figma `7158:11416`). */
export function DataStorageSettings() {
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const showError = useMutationErrorToast();
  const { fileManager } = usePlatformWords();
  return (
    <SettingsSection title="Storage">
      <SettingsGroup>
        <SettingsRow
          label="Data folder"
          description="Where DevBrain keeps your workspaces."
          value={settings.devBrainPath}
          control={
            <Button
              onClick={() =>
                ipc.settings.showDataFolder
                  .mutate()
                  .catch((error: unknown) => showError(error, 'Couldn’t show the folder'))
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

/**
 * Settings › Data & storage's About: the version running, and Check for Updates, which opens the
 * website's download page in the browser as Help › Check for Updates… does. DevBrain has no
 * updater and checks nothing itself.
 */
export function AboutSettings() {
  const version = useQuery(trpc.app.version.queryOptions()).data;
  const showError = useMutationErrorToast();
  const openUrl = useMutation(trpc.workspace.openUrl.mutationOptions());
  return (
    <SettingsSection title="About">
      <SettingsGroup>
        <SettingsRow
          label="Version"
          description="Install a newer version from the download page."
          value={version ? `DevBrain ${version}` : undefined}
          control={
            <Button
              onClick={() =>
                openUrl.mutate(
                  { url: DOWNLOAD_PAGE_URL },
                  { onError: (error) => showError(error, 'Couldn’t open the download page') },
                )
              }
            >
              Check for Updates
            </Button>
          }
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

/**
 * Settings › Import & export, under Current workspace: tasks and notes into the open workspace,
 * and out of it (Figma `7158:11416`'s Import & export).
 */
export function ImportExportSettings() {
  // the app menu's File › Import and Export run the same (useTransferCommands)
  const transfers = useTransfers();
  const disabled = transfers.running;
  return (
    <SettingsSection title="Import & export">
      <SettingsGroup>
        <SettingsRow
          label="Import tasks"
          description="From a CSV or JSON file."
          control={
            <Button disabled={disabled} onClick={() => transfers.importTasks()}>
              Choose File
            </Button>
          }
        />
        <SettingsRow
          label="Import notes"
          description="From Markdown files."
          control={
            <Button disabled={disabled} onClick={() => transfers.importNotes()}>
              Choose Files
            </Button>
          }
        />
        <SettingsRow
          label="Export tasks"
          description="Download as CSV or JSON."
          control={
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button disabled={disabled}>Export</Button>} />
              <DropdownMenuContent width="sm" align="end">
                <DropdownMenuItem onClick={() => transfers.exportTasks('csv')}>
                  CSV
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => transfers.exportTasks('json')}>
                  JSON
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          }
        />
        <SettingsRow
          label="Export notes"
          description="Download as Markdown files."
          control={
            <Button disabled={disabled} onClick={() => transfers.exportNotes()}>
              Export
            </Button>
          }
        />
      </SettingsGroup>
    </SettingsSection>
  );
}
