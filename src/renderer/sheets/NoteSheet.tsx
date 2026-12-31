import { SheetGone } from './SheetGone';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import { ChevronLeft } from '@renderer/components/ui/icons';
import type { NoteId } from '@common/ids';
import type { Note, NoteListItem } from '@common/types';
import { originalStartParam } from '@renderer/shared/lib/sheet';
import {
  Button,
  Inert,
  SheetBody,
  SheetDivider,
  SheetHeader,
  SheetItemHead,
  SheetItemTitle,
  SheetItemTitleInput,
  Text,
  useFormat,
} from '@renderer/components';
import { SheetBodySkeleton } from './SheetBodySkeleton';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import type { SheetNavigation } from './types';
import { EventStrip } from './EventStrip';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import type { TaskId } from '@common/ids';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { NoteEditor } from '@renderer/features/notes/components/detail/NoteEditor';
import { NoteDetailMenu } from '@renderer/features/notes/components/detail/NoteDetailMenu';
import { useTrashActions } from '@renderer/features/trash/hooks/use-trash-actions';
import { TrashedActions, TrashedStatus } from '@renderer/shared/components/Trashed';
import { NotePills } from '@renderer/features/notes/components/detail/NotePills';
import { useNoteActions } from '@renderer/features/notes/hooks/use-note-actions';
import styles from './NoteSheet.module.css';
import { lowerFirst } from '@renderer/components/lib/text';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

export interface NoteSheetProps {
  noteId: NoteId;
  /** the note was just started from this sheet (an event's "+ Add a note"): the caret goes in its body */
  created?: boolean;
  /** the sheet it is drawn in: to show a linked item in it, or close it */
  sheet: SheetNavigation;
}

/**
 * A note in the sheet beside a page (`?sheet=nte_…`): a task page's task note, and on the
 * calendar an event's note (Figma `7410:34948`). As on the note's page: its title, "Edited …",
 * its pills (its project first), and its body in the rich text editor, saved as it's typed; its
 * ⤢ opens that page.
 *
 * The note of an event is the same sheet with the occurrence over it: a strip naming the event (how
 * soon, its times and place, Join) and, where the page's sheet shows events (the calendar),
 * "‹ Event" back to the event. Both name the instance the note's own link names (one occurrence of
 * a series), however the note was opened.
 *
 * The header's "…" is the note page's menu, with Favorite first. A note in the trash is
 * shown as its page shows it: "Trashed …" under the title, the rest read-only, and Delete forever
 * and Restore in the header.
 */
export function NoteSheet({ noteId, created = false, sheet }: NoteSheetProps) {
  const { trpc } = useWorkspaceApi();
  const openEntity = useOpenEntity();
  const query = useQuery(trpc.notes.get.queryOptions({ id: noteId }));
  const note = query.data;
  useRecordView(noteId, note !== undefined);
  const eventId = note?.linkedEventId ?? null;
  const backToEvent = eventId !== null && sheet.accepts(eventId);

  return (
    <>
      <SheetHeader
        actions={note && <NoteSheetActions note={note} sheet={sheet} />}
        onOpenAsPage={query.data ? () => openEntity({ id: noteId }) : undefined}
      >
        {backToEvent && note ? <BackToEvent note={note} sheet={sheet} /> : 'Note'}
      </SheetHeader>
      <SheetBody>
        {note ? (
          <NoteSheetBody key={note.id} note={note} created={created} sheet={sheet} />
        ) : query.isError ? (
          ipcErrorCode(query.error) === 'not_found' ? (
            <SheetGone noun="note" onClose={() => sheet.close()} />
          ) : (
            // as a page's failed read: why, and Retry, which reads the note again
            <LoadError
              placement="inline"
              title="This note couldn't be loaded"
              onRetry={() => void query.refetch()}
              retrying={query.isFetching}
            />
          )
        ) : (
          <SheetBodySkeleton note />
        )}
      </SheetBody>
    </>
  );
}

/**
 * The header's actions: the note page's "…" menu, with Favorite first; for a note in the
 * trash, Delete forever (its entry replaced: it is gone) and Restore.
 */
function NoteSheetActions({ note, sheet }: { note: NoteListItem; sheet: SheetNavigation }) {
  const { ipc } = useWorkspaceApi();
  const actions = useNoteActions();
  const trashActions = useTrashActions();
  const showError = useMutationErrorToast();
  if (note.archivedAt !== null) {
    const restore = () =>
      ipc.archive.restoreNote
        .mutate({ id: note.id })
        .catch((error: unknown) => showError(error, "Couldn't restore the note"));
    const deleteForever = async () => {
      if (await trashActions.remove({ ...note, entityType: 'notes' })) {
        sheet.close({ replace: true });
      }
    };
    return <TrashedActions onRestore={restore} onDelete={() => void deleteForever()} />;
  }
  return (
    <NoteDetailMenu
      note={note}
      actions={actions}
      favorite
      pageKeys={false}
      // to the trash, then closed: Back shows it again, in the trash, as its page would
      onTrash={() => void actions.trash([note]).then((done) => done && sheet.close())}
    />
  );
}

/**
 * "‹ Event": the instance the note is for, in the same sheet: an override by its own id, an
 * unedited occurrence as its series at its start (`originalStart`), a one-off by its id. Until the
 * instance has loaded it opens the note's event and start as they are stored.
 */
function BackToEvent({ note, sheet }: { note: Note; sheet: SheetNavigation }) {
  const api = useWorkspaceApi();
  const eventId = note.linkedEventId!;
  const originalStart = note.linkedEventOriginalStart;
  const instance = useQuery(eventInstanceQuery(api, { eventId, originalStart })).data;
  const show = () => {
    const event = instance?.event;
    if (event && event.id !== eventId) return sheet.show(event.id);
    const series = event ? event.recurrenceRule !== null : true;
    sheet.show(eventId, {
      originalStart: series && originalStart ? originalStartParam(originalStart) : undefined,
    });
  };
  return (
    <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={show}>
      Event
    </Button>
  );
}

// the title, edited in place: saved on Enter or when it loses focus
function SheetTitle({ note }: { note: Note }) {
  const actions = useNoteActions();
  const [title, setTitle] = useState(note.title);
  // one in the trash is read-only until it is restored
  if (note.archivedAt !== null) return <SheetItemTitle>{note.title || 'Untitled'}</SheetItemTitle>;
  const save = () => {
    const next = title.trim();
    if (next !== note.title) actions.rename(note, next);
  };
  return (
    <SheetItemTitle>
      <SheetItemTitleInput
        aria-label="Title"
        placeholder="Untitled"
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        onBlur={save}
        onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape' && title !== note.title) {
            event.stopPropagation();
            setTitle(note.title);
          }
        }}
      />
    </SheetItemTitle>
  );
}

/**
 * The sheet's body for a loaded note, in step with its page: the title, "Edited …", the same pills
 * as the page (its project, its link, its tasks, what mentions it, "+ Link"), then the body. A task opens in this sheet where the page's sheet shows tasks, else at its page.
 */
function NoteSheetBody({
  note,
  created,
  sheet,
}: {
  note: NoteListItem;
  created: boolean;
  sheet: SheetNavigation;
}) {
  const { ipc } = useWorkspaceApi();
  const actions = useNoteActions();
  const openEntity = useOpenEntity();
  const createTask = useCreateTask();
  const showError = useMutationErrorToast();
  const { formatRelative } = useFormat('minute');
  const openTask = (id: TaskId) => (sheet.accepts(id) ? sheet.show(id) : openEntity({ id }));
  const linkTask = (id: TaskId) =>
    ipc.tasks.updateLinks
      .mutate({ id, linkedNoteId: note.id })
      .catch((error: unknown) => showError(error, "Couldn't link the task"));
  return (
    <>
      <SheetItemHead>
        <SheetTitle key={note.title} note={note} />
        {/* a trashed note says so where it says when it was edited */}
        {note.archivedAt ? (
          <TrashedStatus archivedAt={note.archivedAt} />
        ) : (
          <Text size="xs" tone="muted" data-testid="note-meta">
            Edited {lowerFirst(formatRelative(note.updatedAt))}
          </Text>
        )}
      </SheetItemHead>
      {/* inert while trashed: shown, not editable; Restore is in the header */}
      <Inert when={note.archivedAt !== null} data-trashed={note.archivedAt ? '' : undefined}>
        {note.linkedEventId && (
          <EventStrip
            eventRef={{
              eventId: note.linkedEventId,
              originalStart: note.linkedEventOriginalStart,
            }}
          />
        )}
        <div className={styles.pills}>
          <NotePills
            note={note}
            actions={actions}
            onNewTask={() => createTask({ defaults: { linkedNoteId: note.id } })}
            onLinkTask={linkTask}
            onOpenTask={openTask}
            // the meeting's card above already shows the event the note is for
            eventShown={note.linkedEventId !== null}
          />
        </div>
        <SheetDivider />
        <div className={styles.body}>
          <NoteEditor
            noteId={note.id}
            editable={note.archivedAt === null}
            // a note just started takes the caret at once
            onReady={created ? (editor: Editor) => editor.commands.focus('end') : undefined}
          />
        </div>
      </Inert>
    </>
  );
}
