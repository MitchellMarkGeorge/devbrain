import { useQueryClient } from '@tanstack/react-query';
import { FileExclamationPoint, FileQuestionMark } from 'lucide-react';
import { Button, EmptyState, Flex } from '@renderer/components';
import { usePlatformWords } from '@renderer/components/lib/platform';
import { ipc } from '@renderer/ipc';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { noteContentQuery } from '../../api/queries';
import { useNoteActions, type NoteRef } from '../../hooks/use-note-actions';
import type { NoteFileProblemCode } from '../../lib/file-problems';

/**
 * What a note shows in place of its editor when its file can't be read: nothing about it can be
 * edited, so no save can write over what is on disk.
 *
 * - The file is missing (deleted or moved outside DevBrain, or not yet back from a sync): Move to
 *   Trash, or Recreate, which writes an empty file unless one has come back meanwhile, then reads
 *   it again.
 * - Its front matter isn't valid YAML: fix it in another editor, then Try Again. Show in Finder
 *   opens the notes folder at the file.
 *
 * A note in the trash (`editable` false) only says what is wrong. `onTrash` moves the note to the
 * trash as its page does (and leaves it); the trash action alone without it.
 */
export function NoteFileProblem({
  note,
  code,
  editable,
  onTrash,
}: {
  note: NoteRef;
  code: NoteFileProblemCode;
  editable: boolean;
  onTrash?: () => void;
}) {
  const queryClient = useQueryClient();
  const showError = useMutationErrorToast();
  const actions = useNoteActions();
  const { fileManager } = usePlatformWords();
  // the cache holds the failed read; read the file again
  const readAgain = () => queryClient.refetchQueries(noteContentQuery(note.id));

  if (code === 'note_file_missing') {
    return (
      <EmptyState
        placement="inline"
        icon={FileQuestionMark}
        title="This note’s file is missing"
        description="Its Markdown file isn’t in the workspace’s notes folder. If you moved it, put it back. Otherwise, recreate it empty or move the note to the trash."
        data-testid="note-file-missing"
        action={
          editable && (
            <Flex gap="2">
              <Button size="sm" onClick={onTrash ?? (() => void actions.trash([note]))}>
                Move to Trash
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  ipc.notes.recreateFile
                    .mutate({ id: note.id })
                    .then(readAgain)
                    .catch((error: unknown) =>
                      showError(error, 'Couldn’t recreate the note’s file'),
                    )
                }
              >
                Recreate
              </Button>
            </Flex>
          )
        }
      />
    );
  }
  return (
    <EmptyState
      placement="inline"
      icon={FileExclamationPoint}
      title="This note can’t be read"
      description="The front matter at the top of its Markdown file isn’t valid YAML. Fix it in another editor, then try again. Nothing was changed."
      data-testid="note-file-malformed"
      action={
        <Flex gap="2">
          <Button size="sm" onClick={() => actions.showInFolder(note)}>
            Show in {fileManager}
          </Button>
          <Button size="sm" onClick={() => void readAgain()}>
            Try Again
          </Button>
        </Flex>
      }
    />
  );
}
