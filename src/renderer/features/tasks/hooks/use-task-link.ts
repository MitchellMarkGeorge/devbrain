import { useQueryClient } from '@tanstack/react-query';
import { type Task } from '@common/types';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { patchTaskInCaches } from '../api/queries';
import { type TaskLink } from '../components/detail/TaskLinkPicker';

/** Sets a task's event or note link (`tasks.updateLinks`, which replaces both). */
export function useSetTaskLink(task: Pick<Task, 'id'>) {
  const { ipc } = useWorkspaceApi();
  const showError = useMutationErrorToast();
  const queryClient = useQueryClient();
  // optimistic: the pill changes as the picker closes, and changes back if the write fails.
  // Settles once the write has, either way
  return (link: TaskLink): Promise<void> => {
    const links =
      link === null
        ? { linkedEventId: null, linkedNoteId: null }
        : 'linkedEventId' in link
          ? {
              linkedEventId: link.linkedEventId,
              linkedEventOriginalStart: link.linkedEventOriginalStart,
              linkedNoteId: null,
            }
          : { linkedEventId: null, linkedNoteId: link.linkedNoteId };
    return (async () => {
      const rollback = await patchTaskInCaches(queryClient, [task.id], links);
      try {
        await ipc.tasks.updateLinks.mutate({ id: task.id, ...links });
      } catch (error) {
        rollback();
        showError(error, "Couldn't change the link");
      }
    })();
  };
}

/** Makes the task a subtask of another (`tasks.demote`). */
export function useMakeSubtask(task: Pick<Task, 'id'>) {
  const { ipc } = useWorkspaceApi();
  const showError = useMutationErrorToast();
  return (parentTaskId: Task['id']) =>
    ipc.tasks.demote
      .mutate({ id: task.id, parentTaskId })
      .catch((error: unknown) => showError(error, "Couldn't make it a subtask"));
}
