import { useMutation } from '@tanstack/react-query';
import type { NoteId, TaskId } from '@common/ids';
import type { Task } from '@common/types';
import { trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';

/** A task's note: the one whose `linkedTaskId` is the task. */
export function taskNoteQuery(taskId: TaskId) {
  return trpc.notes.list.queryOptions({ filter: { linkedTaskId: taskId }, limit: 1 });
}

/**
 * Adds a task note: one named after the task, in its project, then opens it: on its own page, or
 * with `open` (the task page's, which shows it in the sheet beside the task).
 */
export function useAddTaskNote(
  task: Pick<Task, 'id' | 'title' | 'projectId'>,
  open?: (target: { id: NoteId }) => void,
) {
  const appOpen = useOpenEntity();
  const openEntity = open ?? appOpen;
  const showError = useMutationErrorToast();
  const create = useMutation({
    ...trpc.notes.create.mutationOptions(),
    onSuccess: (created) => openEntity({ id: created.id }),
    onError: (error) => showError(error, 'Unable to add a task note'),
  });
  return {
    add: () =>
      create.mutate({ title: task.title, linkedTaskId: task.id, projectId: task.projectId }),
    pending: create.isPending,
  };
}
