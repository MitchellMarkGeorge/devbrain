import { useNavigate } from '@tanstack/react-router';
import type { WorkspaceId } from '@common/ids';
import { ConfirmDialog } from '@renderer/components';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { ipc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { useModals } from '@renderer/app/modals';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';

/**
 * Deletes a workspace (`workspaces.delete`), which moves its folder to the OS trash, then goes to
 * onboarding. When there is no trash (`workspace_trash_failed`: the folder and its entry stayed,
 * the workspace closed), asks in a second dialog whether to delete it permanently; DevBrain never
 * does that on its own. Main closes the workspace first, and the window follows that to
 * onboarding (routing.md, "Changes that come from no navigation"); the navigation here covers the
 * window being busy loading when it did. Dialogs are shown with `useModals`, which outlive the page.
 */
export function useDeleteWorkspace({
  unopenable = false,
  onDone,
}: {
  /** a workspace that can't be opened, trashed as it is (the open-error page's Move to Trash) */
  unopenable?: boolean;
  /** where to go once it is deleted; onboarding by default */
  onDone?: () => void;
} = {}): (workspace: { id: WorkspaceId; name: string }) => void {
  const modals = useModals();
  const navigate = useNavigate();
  const showError = useMutationErrorToast('Couldn’t delete the workspace');
  const { computer, trash } = usePlatformWords();

  const done = () => (onDone ? onDone() : navigate({ to: '/onboarding', replace: true }));

  const deletePermanently = (workspace: { id: WorkspaceId; name: string }) =>
    modals.open((props) => (
      <ConfirmDialog
        {...props}
        title={`Delete ${workspace.name} permanently?`}
        description={`DevBrain couldn’t move ${workspace.name} to the ${trash}, so it’s still on ${computer}${unopenable ? '' : ', closed'}. Deleting it permanently removes its folder and everything in it: its tasks, projects, notes and calendars.`}
        irreversible
        actionLabel="Delete Permanently"
        onConfirm={() => {
          ipc.workspaces.delete
            .mutate({ id: workspace.id, permanently: true })
            .then(done)
            .catch((error: unknown) => showError(error));
        }}
      >
        <KeyScope name="dialog" />
      </ConfirmDialog>
    ));

  return (workspace) => {
    ipc.workspaces.delete
      .mutate(unopenable ? { id: workspace.id, unopenable } : { id: workspace.id })
      .then(done)
      .catch((error: unknown) => {
        if (ipcErrorCode(error) === 'workspace_trash_failed') deletePermanently(workspace);
        else showError(error);
      });
  };
}
