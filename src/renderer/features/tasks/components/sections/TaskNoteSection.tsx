import { useMutation, useQuery } from '@tanstack/react-query';
import type { NoteId, TaskId } from '@common/ids';
import type { Task } from '@common/types';
import { DetailSection, TaskNoteCard, useFormat } from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';

export interface TaskNoteSectionProps {
  /** the task, as `tasks.get` returns it */
  task: Task;
  /** its heading's level: 3 in a sheet (the default) */
  headingLevel?: 2 | 3;
}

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

/**
 * The task note (the note whose `linkedTaskId` is the task) as a section of the task's sheet: its
 * `TaskNoteCard` on one line (its title, then "Edited 2h ago"), opening the note on its own page.
 * Left out without a note: "Add task note" is in the sheet's "…" menu. The task's page draws its
 * note as a pill under the title instead (`TaskNotePill`).
 */
export function TaskNoteSection({ task, headingLevel }: TaskNoteSectionProps) {
  const openEntity = useOpenEntity();
  const { formatRelative } = useFormat('minute');
  const notes = useQuery(taskNoteQuery(task.id));
  const note = notes.data?.items[0];
  if (!note) return null;
  return (
    <DetailSection spacing="page" headingLevel={headingLevel} title="Task note">
      <TaskNoteCard
        title={note.title || 'Untitled'}
        updated={`Edited ${formatRelative(note.updatedAt).toLowerCase()}`}
        layout="row"
        density="compact"
        onOpen={() => openEntity({ id: note.id })}
      />
    </DetailSection>
  );
}
