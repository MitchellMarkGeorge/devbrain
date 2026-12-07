import { ConfirmDialog } from '@renderer/components';
import { KeyScope } from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';

/** Why the workspace is being removed: it decides what the dialog says about its folder. */
export type RemoveReason = 'folder_missing' | 'too_new' | 'unreadable';

// the accounts a workspace connected stay connected at their providers: removing can't reach
// them, as that needs the workspace's database open
export const REVOKE_BY_HAND =
  'Its connected accounts weren’t disconnected. To revoke DevBrain’s access, use your Google Account (Security › Third-party access) or Linear (Settings › API).';

function folderCopy(reason: RemoveReason, path: string | null): string {
  const where = path ? ` (${path})` : '';
  switch (reason) {
    case 'folder_missing':
      return 'DevBrain stops listing it. Nothing is deleted: if its folder turns up, add it back with Open Existing Folder….';
    case 'too_new':
      return `DevBrain stops listing it and leaves its folder where it is${where}. Once DevBrain is updated, add it back with Open Existing Folder….`;
    case 'unreadable':
      return `DevBrain stops listing it and leaves its folder where it is${where}, so its notes and data can still be recovered.`;
  }
}

/**
 * Asks before taking a workspace that can't be opened off the list (`workspaces.remove`): what
 * happens to its folder (nothing), and what to revoke by hand. Shown with `useModals`.
 */
export function RemoveWorkspaceDialog({
  name,
  path,
  reason,
  onConfirm,
  ...props
}: ModalProps & {
  name: string | null;
  path: string | null;
  reason: RemoveReason;
  onConfirm: () => void;
}) {
  return (
    <ConfirmDialog
      {...props}
      title={name ? `Remove ${name} from the list?` : 'Remove this workspace from the list?'}
      description={`${folderCopy(reason, path)} ${REVOKE_BY_HAND}`}
      actionLabel="Remove from List"
      onConfirm={onConfirm}
    >
      <KeyScope name="dialog" />
    </ConfirmDialog>
  );
}
