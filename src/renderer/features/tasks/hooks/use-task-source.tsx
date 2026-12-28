import { LinkState, type Task } from '@common/types';
import { ConfirmDialog, PROVIDER_LABELS, providerOf } from '@renderer/components';
import { ipc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { useModals } from '@renderer/app/modals';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';

/**
 * Where a synced (or detached) task comes from, and what changes that: Detach (after a
 * confirmation: it becomes a local copy) and Reattach (after one too: its provider's fields
 * replace the edits made here).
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
        description={`The task becomes a local copy you can edit here. ${provider} stops updating it, and your edits don't go back to ${provider}. You can reattach it later, which replaces your edits with ${provider}'s.`}
        actionLabel="Detach"
        onConfirm={() => {
          ipc.tasks.detach
            .mutate({ id: task.id })
            .catch((error: unknown) => showError(error, "Couldn't detach the task"));
        }}
      >
        <KeyScope name="dialog" />
      </ConfirmDialog>
    ));

  // Asked first, always: reattaching writes the provider's copy over the task (core's
  // `taskFields`: all but its links, its note and whether it is a favorite), and nothing records
  // whether it was edited while detached.
  const reattach = () =>
    modals.open((props) => (
      <ConfirmDialog
        {...props}
        title={`Reattach to ${provider}?`}
        description={`${provider} updates the task again. Its title, description, status, priority, dates and project are replaced with ${provider}'s, so edits you made to them here are lost. Its links and its note are kept.`}
        actionLabel="Reattach"
        onConfirm={() => {
          ipc.tasks.reattach
            .mutate({ id: task.id })
            .catch((error: unknown) => showError(error, "Couldn't reattach the task"));
        }}
      >
        <KeyScope name="dialog" />
      </ConfirmDialog>
    ));

  return { provider, synced, detached, detach, reattach };
}
