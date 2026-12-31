import { useEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import type { Editor } from '@tiptap/react';
import type { TaskId } from '@common/ids';
import type { NoteListItem } from '@common/types';
import {
  EditorTitle,
  Inert,
  PageContent,
  PageFavoriteButton,
  Text,
  useFormat,
  Page,
} from '@renderer/components';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { NotFoundPage } from '@renderer/shared/components/NotFoundPage';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { goBack } from '@renderer/shared/lib/go-back';
import { useHistoryPosition } from '@renderer/shared/hooks/use-history-position';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import { TrashedActions, TrashedStatus } from '@renderer/shared/components/Trashed';
import { useTrashActions } from '@renderer/features/trash/hooks/use-trash-actions';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { useSheet } from '@renderer/sheets/use-sheet';
import { noteRoute } from '../api/route-api';
import { NOTE_PAGE_SHEET_KINDS } from '../api/search';
import { useNoteActions } from '../hooks/use-note-actions';
import { NoteDetailMenu } from '../components/detail/NoteDetailMenu';
import { NoteEditor } from '../components/detail/NoteEditor';
import { NotePills } from '../components/detail/NotePills';
import styles from '../components/detail/NotePage.module.css';
import { NotePageLoading } from './NotePageLoading';
import { LoadError } from '@renderer/shared/components/LoadError';
import { lowerFirst } from '@renderer/components/lib/text';

/**
 * A note's page (`/app/$workspaceId/notes/$noteId`, pages.md "Note page"): the document
 * alone in a 680px column. The title (renamed as it's left), "Edited …", the pills (its project, its
 * link, the tasks made from it, what mentions it, each list in a popover, and "+ Link"), then the
 * body in the rich text editor (saved as you type).
 * A task opens in the task sheet beside the page (`?sheet=tsk_…`). The star and the "…" menu are
 * in the header. A note in the trash (opened
 * from Trash) is shown read-only under a "This note is in the trash" bar until it is restored. The
 * route's loader has the note and its markdown before the first frame; a note deleted while it is
 * open shows not-found.
 */
export function NotePage() {
  const { trpc } = useWorkspaceApi();
  const { noteId } = noteRoute.useParams();
  const note = useQuery(trpc.notes.get.queryOptions({ id: noteId }));
  // a visit to what is there: once it has loaded, not to an id that names nothing
  useRecordView(noteId, note.data !== undefined);
  if (note.data === undefined) {
    // the page's own not-found (gone, or deleted while open), and for any other failure its own
    // error, in its frame, with Retry
    if (note.isError && ipcErrorCode(note.error) === 'not_found') return <NotFoundPage />;
    if (note.isError) {
      return (
        <Page title="Notes">
          <PageContent>
            <LoadError
              title="This note couldn't be loaded"
              onRetry={() => void note.refetch()}
              retrying={note.isFetching}
            />
          </PageContent>
        </Page>
      );
    }
    // read by the loader for a moment at most: until it arrives, the page with its data left out
    return <NotePageLoading />;
  }
  // a new note, a fresh page: the title and body start from it
  return <NotePageContent key={note.data.id} note={note.data} />;
}

function NotePageContent({ note }: { note: NoteListItem }) {
  const { ipc } = useWorkspaceApi();
  const { workspaceId } = noteRoute.useParams();
  const router = useRouter();
  const navigate = useNavigate();
  const { canGoBack } = useHistoryPosition();
  const actions = useNoteActions();
  const createTask = useCreateTask();
  const showError = useMutationErrorToast();
  const trashActions = useTrashActions();
  const { formatRelative } = useFormat('minute');
  const title = useRef<HTMLElement>(null);
  // opened from Trash: shown as it is, read-only, until it's restored
  const trashed = note.archivedAt !== null;

  // a task made from the note, in the sheet beside the page (?sheet=tsk_…)
  const search = noteRoute.useSearch();
  const sheet = useSheet({ id: search.sheet, kinds: NOTE_PAGE_SHEET_KINDS });
  const editor = useRef<Editor | null>(null);

  // a note just created opens with its empty title focused, to name it
  const isNew = useRouterState({ select: (state) => state.location.state.newNote === true });
  useEffect(() => {
    if (isNew) title.current?.focus();
  }, [isNew]);

  function saveTitle(event: FocusEvent<HTMLElement>) {
    const next = (event.currentTarget.textContent ?? '').trim();
    if (next !== note.title) actions.rename(note, next);
  }

  function onTitleKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Enter') {
      // on to the body, as a document's title does
      event.preventDefault();
      event.currentTarget.blur();
      editor.current?.commands.focus('start');
    } else if (event.key === 'Escape') {
      event.currentTarget.textContent = note.title;
      event.currentTarget.blur();
    }
  }

  // the note is going (to the trash, or for good): back where it was opened from, or to Notes;
  // resolves once that page is drawn
  function leave(): Promise<void> {
    if (canGoBack) return goBack(router);
    return navigate({ to: '/app/$workspaceId/notes', params: { workspaceId }, replace: true });
  }

  // To Notes, in this entry's place, as a project's page does. Going back instead can show the
  // note again, now in the trash: a sheet shown and closed beside the page are entries of the page.
  async function trash() {
    if (!(await actions.trash([note]))) return;
    await navigate({ to: '/app/$workspaceId/notes', params: { workspaceId }, replace: true });
  }

  function restore() {
    ipc.archive.restoreNote
      .mutate({ id: note.id })
      .catch((error: unknown) => showError(error, "Couldn't restore the note"));
  }

  // leaves once confirmed, then deletes: nothing on screen asks for the note once it is gone
  function deleteForever() {
    return trashActions.remove({ ...note, entityType: 'notes' }, { leave });
  }

  const newTask = () => createTask({ defaults: { linkedNoteId: note.id } });
  const linkTask = (id: TaskId) =>
    ipc.tasks.updateLinks
      .mutate({ id, linkedNoteId: note.id })
      .catch((error: unknown) => showError(error, "Couldn't link the task"));

  return (
    <Page
      title={note.title || 'Untitled'}
      actions={
        trashed ? (
          <TrashedActions onRestore={restore} onDelete={() => void deleteForever()} />
        ) : (
          <>
            <PageFavoriteButton
              favorite={note.favoritedAt !== null}
              onFavoriteChange={(favorite) => actions.setFavorite([note], favorite)}
            />
            <NoteDetailMenu note={note} actions={actions} onTrash={() => trash()} />
          </>
        )
      }
    >
      <PageContent layout="document" fill data-testid="note-page">
        {/* inert while trashed: shown, not editable; Restore is in the title bar */}
        <Inert
          when={trashed}
          render={<div className={styles.column} />}
          data-trashed={trashed ? '' : undefined}
        >
          <div className={styles.head}>
            <EditorTitle
              size="page"
              // keyed on the title, so a rename elsewhere shows here
              key={note.title}
              ref={title}
              placeholder="Untitled"
              contentEditable={!trashed}
              suppressContentEditableWarning
              spellCheck={false}
              aria-label="Title"
              onBlur={saveTitle}
              onKeyDown={onTitleKey}
            >
              {note.title}
            </EditorTitle>
            {/* a trashed note says so where it says when it was edited */}
            {note.archivedAt ? (
              <TrashedStatus archivedAt={note.archivedAt} className={styles.edited} />
            ) : (
              <Text size="xs" tone="muted" className={styles.edited} data-testid="note-meta">
                Edited {lowerFirst(formatRelative(note.updatedAt))}
              </Text>
            )}
            <div className={styles.pills}>
              <NotePills
                note={note}
                actions={actions}
                onNewTask={newTask}
                onLinkTask={linkTask}
                onOpenTask={sheet.show}
              />
            </div>
          </div>
          <div className={styles.body}>
            <NoteEditor
              key={note.id}
              noteId={note.id}
              editable={!trashed}
              onReady={(ready) => {
                editor.current = ready;
              }}
            />
          </div>
        </Inert>
      </PageContent>
      {sheet.render()}
    </Page>
  );
}
