import { useQueryClient } from '@tanstack/react-query';
import type { Project } from '@common/types';
import { ipc, trpc } from '@renderer/ipc';
import { usePageCall } from '@renderer/shared/hooks/use-page-call';
import { RichTextEditor } from '@renderer/editor/RichTextEditor';
import { writeSaveToCache, useEditorAutosave } from '@renderer/shared/hooks/use-autosave';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { isSynced } from '@renderer/features/tasks/api/queries';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import styles from './ProjectPage.module.css';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';

/**
 * A project's description in the rich text editor, saved 500ms after typing stops and at once when
 * it unmounts (as a task's description is). Key it by the project's id, so a save still pending
 * goes to the project it was typed for. A synced project's description is its provider's, and a
 * project in the trash is read-only until it is restored: either is shown read-only, with no table
 * controls or format toolbar, and left out when empty.
 */
export function ProjectDescription({
  project,
  fill = true,
}: {
  project: Project;
  /**
   * reaches the foot of the page, so a click below a short description types in it (the default);
   * `false` when sections follow it, as on a task's page, so it is as tall as its text
   */
  fill?: boolean;
}) {
  const showError = useMutationErrorToast();
  const pageCall = usePageCall();
  const createTask = useCreateTask();
  const readOnly = isSynced(project) || project.archivedAt !== null;
  const queryClient = useQueryClient();
  const { initialValue, editor, onChange } = useEditorAutosave(
    project.description ?? '',
    (markdown) => {
      // a blank description is stored as none
      const description = markdown.trim() === '' ? null : markdown;
      writeSaveToCache(queryClient, trpc.projects.get.queryKey({ id: project.id }), (cached) => ({
        ...cached,
        description,
      }));
      ipc.projects.update
        .mutate({ id: project.id, description }, pageCall)
        .catch((error: unknown) => showError(error, "Couldn't save the description"));
    },
  );
  if (readOnly && !project.description) return null;
  return (
    <RichTextEditor
      entityPill={WorkspaceEntityPill}
      fill={fill}
      className={fill ? undefined : styles.fitted}
      label="Description"
      initialValue={initialValue}
      ref={editor}
      editable={!readOnly}
      placeholder="Add a description…"
      onChange={onChange}
      ownerId={project.id}
      newTaskOptions={{ projectId: project.id }}
      openNewTaskDialog={createTask}
    />
  );
}
