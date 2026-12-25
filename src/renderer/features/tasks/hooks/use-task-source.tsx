import { LinkState, type Task } from '@common/types';
import { ConfirmDialog, PROVIDER_LABELS, providerOf, toast } from '@renderer/components';
import { ipc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { useModals } from '@renderer/app/modals';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';

/**
 * Where a synced (or detached) task comes from, and what changes that: Detach (after a
 * confirmation: it becomes a local copy) and Reattach (its provider's fields replace the edits).
 * The page's "…" menu and its rail's source card both offer them.
 */
export function useTaskSource(task: Task) {
  const modals = useModals();
  const showError = useMutationErrorToast();
  const external = task.external ?? null;
  const provider = external ? PROVIDER_LABELS[providerOf(external) ?? 'linear'] : '';
  const synced = external?.state === LinkState.SYNCED;
  const detached = external?.state === LinkState.DETACHED;

  const detach = () =>
    modals.open((props) => (
      <ConfirmDialog
        {...props}
        title={`Detach from ${provider}?`}
        description={`The task becomes a local copy you can edit here. ${provider} stops updating it, and your edits don’t go back to ${provider}. You can reattach it later, which replaces your edits with ${provider}’s.`}
        actionLabel="Detach"
        onConfirm={() => {
          ipc.tasks.detach
            .mutate({ id: task.id })
            .then(() => toast({ tone: 'success', title: `Detached from ${provider}` }))
            .catch((error: unknown) => showError(error, 'Couldn’t detach the task'));
        }}
      >
        <KeyScope name="dialog" />
      </ConfirmDialog>
    ));

  const reattach = () =>
    ipc.tasks.reattach
      .mutate({ id: task.id })
      .then(() => toast({ tone: 'success', title: `Reattached to ${provider}` }))
      .catch((error: unknown) => showError(error, 'Couldn’t reattach the task'));

  return { provider, synced, detached, detach, reattach };
}
