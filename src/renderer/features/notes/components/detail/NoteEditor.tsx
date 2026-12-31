import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import type { NoteId } from '@common/ids';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { RichTextEditor } from '@renderer/editor/RichTextEditor';
import { writeSaveToCache, useEditorAutosave } from '@renderer/shared/hooks/use-autosave';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { noteContentQuery } from '../../api/queries';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';
import { LoadError } from '@renderer/shared/components/LoadError';

/**
 * A note's body in the rich text editor: its markdown from `notes.readContent` (primed by the
 * route's loader), saved through `notes.updateContent` 500ms after typing stops, and at once on
 * leaving the page, on the window losing focus and on a workspace switch. Each save writes the
 * markdown into the query's cache, and nothing refetches it, so a save never reads the file back
 * and the note opened again shows its latest save (`noteContentQuery`).
 * Key it by the note's id, so a save still pending goes to the note it was typed for. Not
 * `editable`, it only shows the note (one in the trash).
 */
export function NoteEditor({
  noteId,
  onReady,
  editable = true,
}: {
  noteId: NoteId;
  onReady?: (editor: Editor) => void;
  editable?: boolean;
}) {
  const content = useQuery(noteContentQuery(useWorkspaceApi(), noteId));
  if (content.data === undefined) {
    // The note's file couldn't be read (moved or removed outside DevBrain, its front matter
    // broken): said where its text would be, with Retry, as any failed read. With nothing drawn
    // the note looked empty, and couldn't be typed in.
    return content.isError ? (
      <LoadError
        placement="inline"
        title="This note's text couldn't be loaded"
        description="Its file couldn't be read. The note's other details are as they were."
        onRetry={() => void content.refetch()}
        retrying={content.isFetching}
      />
    ) : null;
  }
  return (
    <NoteEditorLoaded
      noteId={noteId}
      content={content.data}
      onReady={onReady}
      editable={editable}
    />
  );
}

function NoteEditorLoaded({
  noteId,
  content,
  onReady,
  editable,
}: {
  noteId: NoteId;
  content: string;
  onReady?: (editor: Editor) => void;
  editable: boolean;
}) {
  const showError = useMutationErrorToast();
  const api = useWorkspaceApi();
  const { trpc, ipc } = api;
  const createTask = useCreateTask();
  // a task made from the note's text is linked to the note, in its project (the page has read it)
  const projectId = useQuery(trpc.notes.get.queryOptions({ id: noteId })).data?.projectId;
  const queryClient = useQueryClient();
  const { initialValue, editor, onChange } = useEditorAutosave(content, (markdown) => {
    writeSaveToCache(queryClient, noteContentQuery(api, noteId).queryKey, () => markdown);
    ipc.notes.updateContent
      .mutate({ id: noteId, content: markdown })
      .catch((error: unknown) => showError(error, "Couldn't save the note"));
  });
  return (
    <RichTextEditor
      entityPill={WorkspaceEntityPill}
      label="Note"
      fill
      initialValue={initialValue}
      ref={editor}
      onChange={onChange}
      onReady={onReady}
      editable={editable}
      ownerId={noteId}
      newTaskOptions={{ projectId, linkedNoteId: noteId }}
      openNewTaskDialog={createTask}
    />
  );
}
