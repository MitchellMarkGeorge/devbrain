import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Add } from '@renderer/components/ui/icons';
import type { TaskId } from '@common/ids';
import type { Note, NoteListItem } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityPill,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import { instanceSummary } from '@renderer/shared/lib/entities';
import { ProjectPill } from '@renderer/features/tasks/components/menus/pickers';
import { NoteTasksPill } from './NoteTasksPill';
import { LinkSubmenu, TaskPickerSubmenu } from '../menus/NoteMenus';
import { noteTasksQuery } from '../../api/queries';
import type { NoteActions } from '../../hooks/use-note-actions';

/**
 * The task or event the note links to, as a pill opening it; nothing while it loads. An event link
 * names its instance: one meeting of a series ("Mitchell / Jesse 1:1", its day after a gap), opened as that
 * meeting, or cancelled.
 */
function LinkPill({ note }: { note: Note }) {
  const openEntity = useOpenEntity();
  const task = useQuery({
    ...trpc.tasks.get.queryOptions({ id: note.linkedTaskId! }),
    enabled: note.linkedTaskId !== null,
  });
  const event = useQuery({
    ...eventInstanceQuery({
      eventId: note.linkedEventId!,
      originalStart: note.linkedEventOriginalStart,
    }),
    enabled: note.linkedEventId !== null,
  });
  if (note.linkedTaskId && task.data) {
    return (
      <EntityPill
        interactive
        entity={{ type: 'task', title: task.data.title, status: task.data.status }}
        onClick={() => openEntity({ id: task.data.id })}
      />
    );
  }
  if (note.linkedEventId && event.data) {
    const link = instanceSummary(event.data, note.linkedEventOriginalStart);
    return (
      <EntityPill
        interactive
        entity={{ type: 'event', ...link }}
        onClick={() => openEntity(link)}
      />
    );
  }
  return null;
}

/**
 * "+ Link": what a note can be linked with. A new task linked to it, or an existing one (any
 * number of tasks point back at a note), then the one event or task the note itself belongs to
 * (Link to ›, or Change link › once it has one).
 */
function AddLinkPill({
  note,
  actions,
  onNewTask,
  onLinkTask,
}: {
  note: Note;
  actions: NoteActions;
  onNewTask: () => void;
  onLinkTask: (id: TaskId) => void;
}) {
  const tasks = useInfiniteQuery(noteTasksQuery(note.id));
  const linked = new Set(
    tasks.data?.pages.flatMap((page) => page.items.map((task) => task.id as string)) ?? [],
  );
  const hasLink = note.linkedTaskId !== null || note.linkedEventId !== null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <EntityPill interactive glyph={Add}>
            Link
          </EntityPill>
        }
      />
      <DropdownMenuContent align="start">
        <DropdownMenuItem icon={Add} onClick={onNewTask}>
          New task linked to this note
        </DropdownMenuItem>
        <TaskPickerSubmenu exclude={linked} onPick={onLinkTask} />
        <DropdownMenuSeparator />
        <LinkSubmenu
          note={note}
          label={hasLink ? 'Change link' : 'Link to'}
          onPick={(link) => actions.setLink(note, link)}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A note's project as a pill (or "+ Add to project"), above its title on its page and sheet. */
export function NoteProjectPill({ note, actions }: { note: NoteListItem; actions: NoteActions }) {
  return (
    <ProjectPill
      value={note.project}
      placeholder="Add to project"
      onChange={(project) => actions.setProject([note], project?.id ?? null)}
    />
  );
}

/**
 * The pills under a note's title (Proposals/Quiet/Notes, "Note"): the task or event it belongs to;
 * its tasks ("3 tasks · 2 in progress", with a ring, opening them in a popover); what mentions it
 * ("Mentioned in 4"); and "+ Link". The note's page and its sheet draw the same row.
 */
export function NotePills({
  note,
  actions,
  onNewTask,
  onLinkTask,
  onOpenTask,
}: {
  /** as `notes.get` reads it */
  note: NoteListItem;
  actions: NoteActions;
  onNewTask: () => void;
  onLinkTask: (id: TaskId) => void;
  onOpenTask: (id: TaskId) => void;
}) {
  return (
    <>
      <LinkPill note={note} />
      <NoteTasksPill
        noteId={note.id}
        onNewTask={onNewTask}
        onLinkTask={onLinkTask}
        onOpenTask={onOpenTask}
      />
      <ItemMentionsPill targetId={note.id} />
      <AddLinkPill note={note} actions={actions} onNewTask={onNewTask} onLinkTask={onLinkTask} />
    </>
  );
}
