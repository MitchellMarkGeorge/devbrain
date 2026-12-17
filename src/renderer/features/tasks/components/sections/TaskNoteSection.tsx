import { useMutation, useQuery } from '@tanstack/react-query';
import type { NoteId, TaskId } from '@common/ids';
import type { Task } from '@common/types';
import {
  AddSlot,
  DetailSection,
  resolveColor,
  TaskNoteCard,
  useFormat,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { tasksSummary } from '@renderer/features/notes/api/queries';

export interface TaskNoteSectionProps {
  /** the task, as `tasks.get` returns it */
  task: Task;
  /**
   * the board's task sheet: the note as a `TaskNoteCard` (its pills under its title), or "+ Add a
   * task note". Without it (the task page), the card on one line (its title, then when it was
   * edited), and nothing while there is no note: "Task note" is in the page's "+ Add" and "…" menus
   */
  compact?: boolean;
  /** its heading's level: 2 on the task page, under its title (an h1); 3 in a sheet */
  headingLevel?: 2 | 3;
}

/** A task's note: the one whose `linkedTaskId` is the task. */
export function taskNoteQuery(taskId: TaskId) {
  return trpc.notes.list.queryOptions({ filter: { linkedTaskId: taskId }, limit: 1 });
}

/** The tasks made from a task's note, for its card's summary. */
export function taskNoteTasksQuery(noteId: NoteId | undefined) {
  return trpc.tasks.list.queryOptions({ filter: { noteId }, limit: 50 });
}

/** Adds a task note: one named after the task, in its project, then opens it on its own page. */
export function useAddTaskNote(task: Pick<Task, 'id' | 'title' | 'projectId'>) {
  const openEntity = useOpenEntity();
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
 * The task note (the note whose `linkedTaskId` is the task), opening the note on its own page. On
 * the task page its `TaskNoteCard` on one line (its title, then "Edited 2h ago"), left out
 * without a note; in the task sheet the card with its pills, or "+ Add a task note".
 */
export function TaskNoteSection({ task, compact = false, headingLevel }: TaskNoteSectionProps) {
  const openEntity = useOpenEntity();
  const { formatRelative } = useFormat('minute');
  const notes = useQuery(taskNoteQuery(task.id));
  const note = notes.data?.items[0];
  const linked = useQuery({
    ...taskNoteTasksQuery(note?.id),
    enabled: compact && note !== undefined,
  });
  const addNote = useAddTaskNote(task);

  if (!compact) {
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

  return (
    <DetailSection spacing="sheet" headingLevel={headingLevel} title="Task note">
      {note ? (
        <TaskNoteCard
          title={note.title || 'Untitled'}
          updated={formatRelative(note.updatedAt)}
          project={note.project?.title}
          projectColor={resolveColor(note.project?.color, 'blue')}
          tasksSummary={tasksSummary(linked.data?.items.map((t) => t.status) ?? [])}
          layout="stacked"
          onOpen={() => openEntity({ id: note.id })}
        />
      ) : (
        notes.isSuccess && (
          <AddSlot disabled={addNote.pending} onClick={addNote.add}>
            Add a task note
          </AddSlot>
        )
      )}
    </DetailSection>
  );
}
