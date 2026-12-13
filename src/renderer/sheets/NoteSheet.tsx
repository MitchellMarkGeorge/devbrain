import { useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import { ChevronLeft } from '@renderer/components/ui/icons';
import type { NoteId } from '@common/ids';
import type { Note, NoteListItem } from '@common/types';
import { originalStartParam } from '@renderer/shared/lib/sheet';
import {
  Button,
  SheetBody,
  SheetDivider,
  SheetHeader,
  SheetItemHead,
  SheetItemTitle,
  Skeleton,
  Stack,
  Text,
  useFormat,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import type { SheetNavigation } from './types';
import { EventStrip } from './EventStrip';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import type { TaskId } from '@common/ids';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { NoteEditor } from '@renderer/features/notes/components/detail/NoteEditor';
import { NotePills, NoteProjectPill } from '@renderer/features/notes/components/detail/NotePills';
import { noteContentQuery } from '@renderer/features/notes/api/queries';
import { wordCount, wordsLabel } from '@renderer/features/notes/lib/words';
import { useNoteActions } from '@renderer/features/notes/hooks/use-note-actions';
import styles from './NoteSheet.module.css';

export interface NoteSheetProps {
  noteId: NoteId;
  /** the note was just started from this sheet (an event's "+ Add a note"): the caret goes in its body */
  created?: boolean;
  /** the sheet it is drawn in: to show a linked item in it, or close it */
  sheet: SheetNavigation;
}

/**
 * A note in the sheet beside a page (`?sheet=nte_…`): a task page's task note, and on the
 * calendar an event's note (Figma `7410:34948`). As on the note's page: its project, its title,
 * "Edited … · n words", its pills, and its body in the rich text editor, saved as it's typed; its
 * ⤢ opens that page.
 *
 * The note of an event is the same sheet with the occurrence over it: a strip naming the event (how
 * soon, its times and place, Join), "Type / for blocks" and "Notes save as you type" under the body,
 * and, where the page's sheet shows events (the calendar), "‹ Event" back to the event. Both name
 * the instance the note's own link names (one occurrence of a series), however the note was opened.
 */
export function NoteSheet({ noteId, created = false, sheet }: NoteSheetProps) {
  const openEntity = useOpenEntity();
  const query = useQuery(trpc.notes.get.queryOptions({ id: noteId }));
  const note = query.data && query.data.archivedAt === null ? query.data : undefined;
  const eventId = note?.linkedEventId ?? null;

  return (
    <>
      <SheetHeader onOpenAsPage={query.data ? () => openEntity({ id: noteId }) : undefined}>
        {note?.linkedEventId && sheet.accepts(note.linkedEventId) ? (
          <BackToEvent note={note} sheet={sheet} />
        ) : (
          'Note'
        )}
      </SheetHeader>
      <SheetBody>
        {note ? (
          <NoteSheetBody key={note.id} note={note} created={created} sheet={sheet} />
        ) : query.isError || query.data ? (
          <Text tone="muted">
            {query.data || ipcErrorCode(query.error) === 'not_found'
              ? 'This note was deleted, or moved to the trash.'
              : 'This note couldn’t be loaded.'}
          </Text>
        ) : (
          <Stack gap="3" aria-busy>
            <Skeleton height={20} width="70%" />
            <Skeleton height={16} width="40%" />
            <Skeleton height={16} width="90%" />
          </Stack>
        )}
      </SheetBody>
      {eventId && (
        <div className={styles.footer}>
          <span>Type / for blocks</span>
          <span>Notes save as you type</span>
        </div>
      )}
    </>
  );
}

/**
 * "‹ Event": the instance the note is for, in the same sheet: an override by its own id, an
 * unedited occurrence as its series at its start (`originalStart`), a one-off by its id. Until the
 * instance has loaded it opens the note's event and start as they are stored.
 */
function BackToEvent({ note, sheet }: { note: Note; sheet: SheetNavigation }) {
  const eventId = note.linkedEventId!;
  const originalStart = note.linkedEventOriginalStart;
  const instance = useQuery(eventInstanceQuery({ eventId, originalStart })).data;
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
  const save = () => {
    const next = title.trim();
    if (next !== note.title) actions.rename(note, next);
  };
  return (
    <SheetItemTitle>
      <input
        className={styles.titleInput}
        aria-label="Title"
        placeholder="Untitled"
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        onBlur={save}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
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

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * The sheet's body for a loaded note, in step with its page: its project, the title, "Edited … ·
 * n words", the same pills as the page (its link, its tasks, what mentions it, "+ Link"), then the
 * body. A task opens in this sheet where the page's sheet shows tasks, else at its page.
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
  const actions = useNoteActions();
  const openEntity = useOpenEntity();
  const createTask = useCreateTask();
  const showError = useMutationErrorToast();
  const { formatRelative } = useFormat('minute');
  const content = useQuery(noteContentQuery(note.id));
  const words = content.data === undefined ? undefined : wordCount(content.data);
  const openTask = (id: TaskId) => (sheet.accepts(id) ? sheet.show(id) : openEntity({ id }));
  const linkTask = (id: TaskId) =>
    ipc.tasks.updateLinks
      .mutate({ id, linkedNoteId: note.id })
      .catch((error: unknown) => showError(error, 'Couldn’t link the task'));
  return (
    <>
      <div className={styles.project}>
        <NoteProjectPill note={note} actions={actions} />
      </div>
      <SheetItemHead>
        <SheetTitle key={note.title} note={note} />
        <Text size="xs" tone="muted" data-testid="note-meta">
          Edited {lowerFirst(formatRelative(note.updatedAt))}
          {words !== undefined && ` · ${wordsLabel(words)}`}
        </Text>
      </SheetItemHead>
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
        />
      </div>
      <SheetDivider />
      <div className={styles.body}>
        <NoteEditor
          noteId={note.id}
          // a note just started takes the caret at once
          onReady={created ? (editor: Editor) => editor.commands.focus('end') : undefined}
        />
      </div>
    </>
  );
}
