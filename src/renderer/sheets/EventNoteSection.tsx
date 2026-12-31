import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Notes, LinkExisting } from '@renderer/components/ui/icons';
import type { NoteId } from '@common/ids';
import type { Event } from '@common/types';
import {
  AddSlot,
  Button,
  DetailSection,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuList,
  DropdownMenuSearch,
  DropdownMenuTrigger,
  TaskNoteRow,
  useFormat,
} from '@renderer/components';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import type { SheetNavigation } from './types';
import type { SheetEventRef } from '@renderer/features/calendar/lib/occurrence';
import { useNoteActions } from '@renderer/features/notes/hooks/use-note-actions';
import {
  PickerEmpty,
  PickerSearchFilter,
  PickerTitle,
  pickerRows,
  usePickerSearch,
} from '@renderer/features/search/components/picker-search';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import type { WorkspaceApi } from '@renderer/ipc';

/**
 * The note of the instance a ref names (an instance has one at most): of a one-off, of an override,
 * or of one occurrence of a series, never of the whole series.
 */
export function eventNoteQuery({ trpc }: WorkspaceApi, ref: SheetEventRef) {
  return trpc.notes.list.queryOptions({
    filter: { linkedEventId: ref.eventId, linkedEventOriginalStart: ref.originalStart },
    limit: 1,
  });
}

/**
 * The event sheet's Note, as a page's quiet section: the note as the task page draws its task note
 * (its title and when it was edited), opening the note in the sheet (`NoteSheet`, with the occurrence
 * over it), where the occurrence's notes are taken beside the calendar. With none yet: "+ Add a
 * note" starts one named after the event and opens it with the caret in its body, as "Add a task
 * note" does on a task, and "Link" makes an existing note the event's. Each occurrence of a series
 * has its own note: everything here is for the instance `eventRef` names.
 */
export function EventNoteSection({
  event,
  eventRef,
  readOnly = false,
  sheet,
}: {
  event: Pick<Event, 'title'>;
  /** the instance the sheet shows (`eventRefOf`) */
  eventRef: SheetEventRef;
  /** a cancelled occurrence takes no new note: its own, if it has one, is shown, and nothing else */
  readOnly?: boolean;
  /** the sheet it is drawn in: to show a linked item in it, or close it */
  sheet: SheetNavigation;
}) {
  const api = useWorkspaceApi();
  const { trpc } = api;
  const { formatRelative } = useFormat('minute');
  const openEntity = useOpenEntity();
  const showError = useMutationErrorToast("Couldn't add the note");
  const notes = useQuery(eventNoteQuery(api, eventRef));
  const note = notes.data?.items[0];

  // in this sheet where the page's shows notes (the calendar), else on the note's page; the note
  // names its occurrence itself
  const open = (id: NoteId, created = false) =>
    sheet.accepts(id) ? sheet.show(id, { created }) : openEntity({ id });

  // Add a note: the occurrence's note, opened with the caret in its body
  const start = useMutation({
    ...trpc.notes.create.mutationOptions(),
    onSuccess: (created) => open(created.id, true),
    onError: (error) => showError(error),
  });

  if (readOnly && !note) return null;
  return (
    <DetailSection
      spacing="page"
      tone="quiet"
      title="Note"
      action={
        !note && notes.isSuccess && !readOnly ? <LinkNotePicker eventRef={eventRef} /> : undefined
      }
      data-testid="event-note"
    >
      {note ? (
        <TaskNoteRow
          title={note.title || 'Untitled'}
          updated={formatRelative(note.updatedAt)}
          onClick={() => open(note.id)}
        />
      ) : (
        notes.isSuccess && (
          <AddSlot
            disabled={start.isPending}
            onClick={() =>
              start.mutate({
                title: `${event.title} notes`,
                linkedEventId: eventRef.eventId,
                linkedEventOriginalStart: eventRef.originalStart,
              })
            }
          >
            Add a note
          </AddSlot>
        )
      )}
    </DetailSection>
  );
}

/**
 * Link: a note edited lately, or any note matching what is typed, becomes the event's note. A note
 * that is another event's or a task's already is left out: linking it here would take it from there.
 */
function LinkNotePicker({ eventRef }: { eventRef: SheetEventRef }) {
  const [open, setOpen] = useState(false);
  return (
    <PickerSearchFilter>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={
            <Button size="sm" icon={LinkExisting} aria-label="Link an existing note">
              Link
            </Button>
          }
        />
        <DropdownMenuContent width="lg" align="end">
          <DropdownMenuSearch aria-label="Search notes" placeholder="Link a note…" />
          <LinkNoteItems eventRef={eventRef} enabled={open} />
        </DropdownMenuContent>
      </DropdownMenu>
    </PickerSearchFilter>
  );
}

const NOTE_TYPES = ['note'] as const;

// Link's rows: the 50 notes edited last while nothing is typed, else what search finds
function LinkNoteItems({ eventRef, enabled }: { eventRef: SheetEventRef; enabled: boolean }) {
  const { trpc } = useWorkspaceApi();
  const actions = useNoteActions();
  const notes = useQuery({
    ...trpc.notes.list.queryOptions({
      filter: { linkedTo: 'none' },
      sort: { sortBy: 'updatedAt', direction: 'desc' },
      limit: 50,
    }),
    enabled,
  });
  const search = usePickerSearch(NOTE_TYPES, { exclude: { linksTo: ['event', 'task'] } });
  return (
    <>
      <DropdownMenuList>
        {pickerRows(search.results, notes.data?.items ?? []).map((row) => (
          <DropdownMenuItem
            key={row.entity.id}
            icon={Notes}
            label={row.entity.title || 'Untitled'}
            onClick={() =>
              actions.setLink(row.entity, {
                linkedEventId: eventRef.eventId,
                linkedEventOriginalStart: eventRef.originalStart,
              })
            }
          >
            <PickerTitle row={row} title={row.entity.title} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuList>
      <PickerEmpty searching={search.searching}>No notes match</PickerEmpty>
    </>
  );
}
