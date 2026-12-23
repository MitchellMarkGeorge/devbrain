import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import type { NoteId } from '@common/ids';
import { ipc, trpc } from '@renderer/ipc';
import { RichTextEditor, type RichTextEditorProps } from '@renderer/editor/RichTextEditor';
import { writeSaveToCache, useEditorAutosave } from '@renderer/shared/hooks/use-autosave';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { noteContentQuery } from '../../api/queries';
import { WorkspaceEntityPill } from '@renderer/shared/components/WorkspaceEntityPill';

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
  size,
}: {
  noteId: NoteId;
  onReady?: (editor: Editor) => void;
  editable?: boolean;
  size?: RichTextEditorProps['size'];
}) {
  const content = useQuery(noteContentQuery(noteId));
  if (content.data === undefined) return null;
  return (
    <NoteEditorLoaded
      noteId={noteId}
      content={content.data}
      onReady={onReady}
      editable={editable}
      size={size}
    />
  );
}

function NoteEditorLoaded({
  noteId,
  content,
  onReady,
  editable,
  size,
}: {
  noteId: NoteId;
  content: string;
  onReady?: (editor: Editor) => void;
  editable: boolean;
  size?: RichTextEditorProps['size'];
}) {
  const showError = useMutationErrorToast();
  const createTask = useCreateTask();
  // a task made from the note's text is linked to the note, in its project (the page has read it)
  const projectId = useQuery(trpc.notes.get.queryOptions({ id: noteId })).data?.projectId;
  const queryClient = useQueryClient();
  const { initialValue, editor, onChange } = useEditorAutosave(content, (markdown) => {
    writeSaveToCache(queryClient, noteContentQuery(noteId).queryKey, () => markdown);
    ipc.notes.updateContent
      .mutate({ id: noteId, content: markdown })
      .catch((error: unknown) => showError(error, 'Couldn’t save the note'));
  });
  return (
    <RichTextEditor
      entityPill={WorkspaceEntityPill}
      label="Note"
      fill
      size={size}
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
