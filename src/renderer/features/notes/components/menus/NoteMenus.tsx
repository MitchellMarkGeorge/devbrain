import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { None, Code, LinkTo, Open, Favorite, Delete } from '@renderer/components/ui/icons';
import type { EventId, TaskId } from '@common/ids';
import type { Note, OriginalStart } from '@common/types';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuList,
  DropdownMenuSearch,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  isClosed,
  StatusIcon,
  useFormat,
} from '@renderer/components';
import { originalStartKey } from '@common/original-starts';
import { trpc } from '@renderer/ipc';
import { useCommandShortcut } from '@renderer/keyboard';
import {
  PickerEmpty,
  PickerSearchFilter,
  PickerTitle,
  pickerRows,
  usePickerSearch,
} from '@renderer/features/search/components/picker-search';
import { ProjectSubmenu } from '@renderer/features/tasks/components/menus/TaskMenus';
import { isSynced } from '@renderer/features/tasks/api/queries';
import { EventLinkGroup } from '@renderer/features/calendar/components/link/EventLinkGroup';
import { useEventLinkRows } from '@renderer/features/calendar/hooks/use-event-link-rows';
import type { NoteActions, NoteLink } from '../../hooks/use-note-actions';

// The notes pages' menus (Figma `7175:29569`, `7527:51820`, `7424:42259`), built from
// DropdownMenu parts, so they work in a DropdownMenu and a ContextMenu alike.

/**
 * The tasks a note can link to, or be linked from, while nothing is typed: open tasks, the 100
 * changed last. A search's matches leave out closed tasks too.
 */
const linkTasksQuery = () =>
  trpc.tasks.list.queryOptions({
    filter: { excludeClosed: true },
    sort: { sortBy: 'updatedAt', direction: 'desc' },
    limit: 100,
  });

const TASK_TYPES = ['task'] as const;

// an instance of an event, as text to look up: two links to one instance have the same key
const instanceKey = (eventId: EventId, originalStart: OriginalStart) =>
  `${eventId}:${originalStartKey(originalStart)}`;

/**
 * Link to › a meeting (the last week's and the next four's, each with its day) or a task (open, the
 * 100 changed last), or any event or open task matching what is typed; "Remove link" when the note
 * has one. A meeting or task that has a note already, this one included, is left out, as each takes
 * one; nothing is listed until those are known. Inside a `PickerSearchFilter`.
 */
export function NoteLinkItems({
  note,
  onPick,
}: {
  note: Pick<Note, 'linkedEventId' | 'linkedTaskId'>;
  onPick: (link: NoteLink) => void;
}) {
  const { formatDate } = useFormat();
  const events = useEventLinkRows();
  const tasks = useQuery(linkTasksQuery());
  const taskSearch = usePickerSearch(TASK_TYPES);
  const noted = useQuery(trpc.notes.notedItems.queryOptions());
  const notedEvents = new Set(
    noted.data?.events.map(({ eventId, originalStart }) => instanceKey(eventId, originalStart)),
  );
  const notedTasks = new Set(noted.data?.taskIds);
  const eventRows = noted.isPending
    ? []
    : events.rows.filter(
        ({ link }) =>
          !notedEvents.has(instanceKey(link.linkedEventId, link.linkedEventOriginalStart)),
      );
  const taskRows = noted.isPending
    ? []
    : pickerRows(taskSearch.results, tasks.data?.items ?? []).filter(
        ({ entity }) => !isClosed(entity.status) && !notedTasks.has(entity.id),
      );
  const linked = note.linkedEventId !== null || note.linkedTaskId !== null;
  return (
    <>
      <DropdownMenuSearch
        aria-label="Search events and tasks"
        placeholder="Link to an event or task…"
      />
      <DropdownMenuList>
        <EventLinkGroup rows={eventRows} onPick={onPick} />
        {taskRows.length > 0 && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Tasks</DropdownMenuLabel>
            {taskRows.map((row) => (
              <DropdownMenuItem
                key={row.entity.id}
                icon={<StatusIcon status={row.entity.status} />}
                label={row.entity.title}
                shortcut={row.entity.dueDate ? formatDate(row.entity.dueDate) : undefined}
                onClick={() => onPick({ linkedTaskId: row.entity.id })}
              >
                <PickerTitle row={row} title={row.entity.title} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        )}
      </DropdownMenuList>
      <PickerEmpty searching={events.searching || taskSearch.searching || noted.isPending}>
        Nothing matches
      </PickerEmpty>
      {linked && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={None} onClick={() => onPick(null)}>
            Remove link
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

/** Link to › (the "…" menu) or Change link › (a row's menu) */
export function LinkSubmenu({
  note,
  label = 'Link to',
  onPick,
}: {
  note: Pick<Note, 'linkedEventId' | 'linkedTaskId'>;
  label?: ReactNode;
  onPick: (link: NoteLink) => void;
}) {
  return (
    <PickerSearchFilter>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger icon={LinkTo}>{label}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent width="xl">
          <NoteLinkItems note={note} onPick={onPick} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </PickerSearchFilter>
  );
}

/**
 * The open tasks a note can be linked from, loaded or matching what is typed, leaving out those
 * already linked, to this note or to anything else (a task has one link, which picking it would
 * replace), and local subtasks (a subtask takes its links from its parent). Inside a
 * `PickerSearchFilter`.
 */
export function TaskPickerItems({
  exclude,
  onPick,
}: {
  /** the tasks already linked */
  exclude: ReadonlySet<string>;
  onPick: (id: TaskId) => void;
}) {
  const { formatDate } = useFormat();
  const tasks = useQuery(linkTasksQuery());
  const search = usePickerSearch(TASK_TYPES);
  const candidates = pickerRows(search.results, tasks.data?.items ?? []).filter(
    ({ entity }) =>
      !exclude.has(entity.id) &&
      entity.linkedEventId === null &&
      entity.linkedNoteId === null &&
      !isClosed(entity.status) &&
      (entity.parentTaskId === null || isSynced(entity)),
  );
  return (
    <>
      <DropdownMenuSearch aria-label="Search tasks" placeholder="Link a task…" />
      <DropdownMenuList>
        {candidates.map((row) => (
          <DropdownMenuItem
            key={row.entity.id}
            icon={<StatusIcon status={row.entity.status} />}
            label={row.entity.title}
            shortcut={row.entity.dueDate ? formatDate(row.entity.dueDate) : undefined}
            onClick={() => onPick(row.entity.id)}
          >
            <PickerTitle row={row} title={row.entity.title} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuList>
      <PickerEmpty searching={search.searching}>No tasks match</PickerEmpty>
    </>
  );
}

/** "Link existing task ›": the task picker as a submenu. */
export function TaskPickerSubmenu({
  exclude,
  onPick,
}: {
  exclude: ReadonlySet<string>;
  onPick: (id: TaskId) => void;
}) {
  return (
    <PickerSearchFilter>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger icon={LinkTo}>Link existing task</DropdownMenuSubTrigger>
        <DropdownMenuSubContent width="lg">
          <TaskPickerItems exclude={exclude} onPick={onPick} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </PickerSearchFilter>
  );
}

/** The note a menu acts on: a row's `NoteListItem`, or the page's `Note`. */
export type MenuNote = Pick<
  Note,
  'id' | 'title' | 'favoritedAt' | 'projectId' | 'linkedEventId' | 'linkedTaskId'
>;

/**
 * A note's row menu (right-click on a row or card, Figma `7175:29569`): Open note, Favorite,
 * Change link ›, Change project ›, Copy as Markdown, Move to trash.
 */
export function NoteMenuItems({
  note,
  actions,
  onOpen,
}: {
  note: MenuNote;
  actions: NoteActions;
  onOpen: () => void;
}) {
  const favoriteKeys = useCommandShortcut('row.favorite', { as: 'menu' });
  const trashKeys = useCommandShortcut('row.trash', { as: 'menu' });
  return (
    <>
      <DropdownMenuItem icon={Open} shortcut="↵" onClick={onOpen}>
        Open note
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={Favorite}
        shortcut={favoriteKeys}
        onClick={() => actions.toggleFavorite([note])}
      >
        {note.favoritedAt ? 'Unfavorite' : 'Favorite'}
      </DropdownMenuItem>
      <LinkSubmenu note={note} label="Change link" onPick={(link) => actions.setLink(note, link)} />
      <ProjectSubmenu
        projectId={note.projectId}
        label="Change project"
        onPick={(projectId) => actions.setProject([note], projectId)}
      />
      <DropdownMenuItem icon={Code} onClick={() => actions.copyAsMarkdown(note)}>
        Copy as Markdown
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={Delete}
        shortcut={trashKeys}
        variant="destructive"
        onClick={() => actions.trash([note])}
      >
        Move to trash
      </DropdownMenuItem>
    </>
  );
}
