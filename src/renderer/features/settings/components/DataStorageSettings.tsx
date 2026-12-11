import { useSuspenseQuery } from '@tanstack/react-query';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  Text,
} from '@renderer/components';
import { OpenFolder } from '@renderer/components/ui/icons';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { ipc, trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useTransfers } from '../hooks/use-transfers';
import styles from './SettingsPage.module.css';

/** Settings › Data & storage, for every workspace: where DevBrain keeps them, its path in the row. */
export function DataStorageSettings() {
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const showError = useMutationErrorToast();
  const { fileManager } = usePlatformWords();
  return (
    <SettingsSection title="Storage">
      <SettingsGroup>
        <SettingsRow
          label="Data folder"
          description={
            <Text size="xs" mono className={styles.path}>
              {settings.devBrainPath}
            </Text>
          }
          control={
            <Button
              icon={OpenFolder}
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
 * Settings › Import & export, under Current workspace: tasks and notes into the open workspace,
 * and out of it.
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
              Choose file…
            </Button>
          }
        />
        <SettingsRow
          label="Import notes"
          description="From Markdown files."
          control={
            <Button disabled={disabled} onClick={() => transfers.importNotes()}>
              Choose files…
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
