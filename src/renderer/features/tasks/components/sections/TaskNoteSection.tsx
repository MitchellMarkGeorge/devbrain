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
  /** the board's task sheet: the card's pills under its title, and the sheet's spacing */
  compact?: boolean;
  /** opens the note somewhere other than its page: the task page's note sheet */
  onOpenNote?: (id: NoteId) => void;
}

/** A task's note: the one whose `linkedTaskId` is the task. */
export function taskNoteQuery(taskId: TaskId) {
  return trpc.notes.list.queryOptions({ filter: { linkedTaskId: taskId }, limit: 1 });
}

/** The tasks made from a task's note, for its card's summary. */
export function taskNoteTasksQuery(noteId: NoteId | undefined) {
  return trpc.tasks.list.queryOptions({ filter: { noteId }, limit: 50 });
}

/**
 * The task note (the note whose `linkedTaskId` is the task): its `TaskNoteCard`, opening the note
 * (in the task page's sheet, or on its own page), or "+ Add a task note", which creates one named
 * after the task and opens it the same way.
 */
export function TaskNoteSection({ task, compact = false, onOpenNote }: TaskNoteSectionProps) {
  const openEntity = useOpenEntity();
  const showError = useMutationErrorToast();
  const { formatRelative } = useFormat('minute');
  const notes = useQuery(taskNoteQuery(task.id));
  const note = notes.data?.items[0];
  const linked = useQuery({
    ...taskNoteTasksQuery(note?.id),
    enabled: note !== undefined,
  });

  // in the sheet the page gives, else the note's own page
  const open = (id: NoteId) => (onOpenNote ? onOpenNote(id) : openEntity({ id }));

  // Add a task note: named after the task, in its project, opened as the card opens one
  const create = useMutation({
    ...trpc.notes.create.mutationOptions(),
    onSuccess: (created) => open(created.id),
    onError: (error) => showError(error, 'Unable to add a task note'),
  });

  return (
    <DetailSection spacing={compact ? 'sheet' : 'page'} title="Task note">
      {note ? (
        <TaskNoteCard
          title={note.title || 'Untitled'}
          updated={formatRelative(note.updatedAt)}
          project={note.project?.title}
          projectColor={resolveColor(note.project?.color, 'blue')}
          tasksSummary={tasksSummary(linked.data?.items.map((t) => t.status) ?? [])}
          layout={compact ? 'stacked' : 'auto'}
          onOpen={() => open(note.id)}
        />
      ) : (
        notes.isSuccess && (
          <AddSlot
            size={compact ? 'default' : 'lg'}
            disabled={create.isPending}
            onClick={() =>
              create.mutate({ title: task.title, linkedTaskId: task.id, projectId: task.projectId })
            }
          >
            Add a task note
          </AddSlot>
        )
      )}
    </DetailSection>
  );
}
