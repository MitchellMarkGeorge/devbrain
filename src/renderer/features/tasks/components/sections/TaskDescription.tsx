import { useQueryClient } from '@tanstack/react-query';
import type { Task } from '@common/types';
import { ipc, trpc } from '@renderer/ipc';
import { usePageCall } from '@renderer/shared/hooks/use-page-call';
import { RichTextEditor } from '@renderer/editor/RichTextEditor';
import { writeSaveToCache, useEditorAutosave } from '@renderer/shared/hooks/use-autosave';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { isSynced } from '../../api/queries';
import { useCreateTask } from '../../hooks/use-create-task';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';
import { cn } from '@renderer/components';
import styles from './TaskDescription.module.css';

/**
 * A task's description in the rich text editor, saved 500ms after typing stops and at once when it
 * unmounts: on the task page and in the board's sheet. Key it by the task's id, so a save still
 * pending goes to the task it was typed for. A synced task's description is its provider's, and a
 * task in the trash (a Linear issue that left scope too, its link `removed`) is read-only until it
 * is restored: either is shown read-only, with no table controls or format toolbar, and "No
 * description" when it has none, as none can be added.
 */
export function TaskDescription({ task, className }: { task: Task; className?: string }) {
  const showError = useMutationErrorToast();
  const pageCall = usePageCall();
  const createTask = useCreateTask();
  const readOnly = isSynced(task) || task.archivedAt !== null;
  const queryClient = useQueryClient();
  const { initialValue, editor, onChange } = useEditorAutosave(
    task.description ?? '',
    (markdown) => {
      // a blank description is stored as none
      const description = markdown.trim() === '' ? null : markdown;
      writeSaveToCache(queryClient, trpc.tasks.get.queryKey({ id: task.id }), (cached) => ({
        ...cached,
        description,
      }));
      ipc.tasks.update
        .mutate({ id: task.id, description }, pageCall)
        .catch((error: unknown) => showError(error, "Couldn't save the description"));
    },
  );
  if (readOnly && !task.description) {
    return <p className={cn(styles.empty, className)}>No description</p>;
  }
  return (
    <RichTextEditor
      entityPill={WorkspaceEntityPill}
      className={className}
      label="Description"
      initialValue={initialValue}
      ref={editor}
      editable={!readOnly}
      placeholder="Add a description…"
      onChange={onChange}
      ownerId={task.id}
      newTaskOptions={{ projectId: task.projectId }}
      openNewTaskDialog={createTask}
    />
  );
}
