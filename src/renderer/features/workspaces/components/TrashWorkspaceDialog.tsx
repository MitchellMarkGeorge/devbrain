import { ConfirmDialog } from '@renderer/components';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { KeyScope } from '@renderer/keyboard';
import type { ModalProps } from '@renderer/app/modals';
import { REVOKE_BY_HAND } from './RemoveWorkspaceDialog';

/** Why the workspace can't be opened: a newer DevBrain migrated it, or its data can't be read. */
export type UnopenableReason = 'too_new' | 'unreadable';

/**
 * Asks before moving a workspace that can't be opened to the OS trash (`workspaces.delete` with
 * `unopenable`): its folder goes to the Trash or Recycle Bin as it is, and its connected accounts
 * are left for the user to revoke by hand. For one a newer DevBrain migrated, it says that Remove
 * from List keeps it for an update. Shown with `useModals`.
 */
export function TrashWorkspaceDialog({
  name,
  reason,
  onConfirm,
  ...props
}: ModalProps & {
  name: string | null;
  reason: UnopenableReason;
  onConfirm: () => void;
}) {
  const { computer, trash } = usePlatformWords();
  const what =
    reason === 'too_new'
      ? `A newer DevBrain can still open it: to keep it for then, choose Remove from List instead.`
      : `You can restore it from there until you empty the ${trash}.`;
  return (
    <ConfirmDialog
      {...props}
      title={name ? `Move ${name} to the ${trash}?` : `Move this workspace to the ${trash}?`}
      description={`DevBrain stops listing it and moves its folder, with its notes and data, to the ${trash} on ${computer}. ${what} ${REVOKE_BY_HAND}`}
      actionLabel={`Move to ${trash}`}
      onConfirm={onConfirm}
    >
      <KeyScope name="dialog" />
    </ConfirmDialog>
  );
}
