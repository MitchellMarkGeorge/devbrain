import { type ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LinkTo, None, Notes } from '@renderer/components/ui/icons';
import type { NoteId, TaskId } from '@common/ids';
import type { Task, TaskListItem } from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuList,
  DropdownMenuSearch,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  isClosed,
  StatusIcon,
  useFormat,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { isSynced } from '../../api/queries';
import {
  PickerEmpty,
  PickerTitle,
  pickerRows,
  PickerSearchFilter,
  usePickerSearch,
} from '@renderer/features/search/components/picker-search';
import { linkMeetingsQuery } from '@renderer/shared/api/events';
import { EventLinkGroup } from '@renderer/features/calendar/components/link/EventLinkGroup';
import { useEventLinkRows } from '@renderer/features/calendar/hooks/use-event-link-rows';
import type { EventLink } from '@renderer/shared/lib/calendar/link-occurrences';

// The pickers a task page opens from its properties and its "…" menu (Figma `7424:38759`,
// `7424:39461`): a searchable menu of notes and events to link the task to, and of tasks to make
// it a subtask of.

/**
 * What the task links to: one instance of an event (an EventRef: the event and its original
 * start) or a note, never both.
 */
export type TaskLink = EventLink | { linkedNoteId: NoteId } | null;

/** The notes Link to › offers: the 50 edited last. */
const linkNotesQuery = () =>
  trpc.notes.list.queryOptions({ sort: { sortBy: 'updatedAt', direction: 'desc' }, limit: 50 });
/**
 * The tasks Make subtask of › offers while nothing is typed: open local top-level tasks, the 100
 * changed last. A search's matches are narrowed the same way (`canBeParent`).
 */
const parentTasksQuery = () =>
  trpc.tasks.list.queryOptions({
    filter: { excludeSubtasks: true, excludeClosed: true, origin: 'local' },
    sort: { sortBy: 'updatedAt', direction: 'desc' },
    limit: 100,
  });

/**
 * Loads what the task pickers list while the task is shown, so a picker opens with its rows
 * rather than empty and then growing as they arrive. Call it where the pickers can open.
 */
export function usePickerCandidates(enabled: boolean) {
  const { now } = useFormat();
  useQuery({ ...linkMeetingsQuery(now), enabled });
  useQuery({ ...linkNotesQuery(), enabled });
  useQuery({ ...parentTasksQuery(), enabled });
}

interface PickerShellProps {
  trigger: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Link to › a meeting (the last week's and the next four's, each with its day) or a note (the 50 edited last), or any
 * event or note matching what is typed; "Remove link" when the task has one.
 */
export function TaskLinkPicker({
  task,
  kinds = ['event', 'note'],
  onPick,
  trigger,
  open,
  onOpenChange,
}: PickerShellProps & {
  task: Pick<Task, 'linkedEventId' | 'linkedNoteId'>;
  /** which kinds to offer; both by default */
  kinds?: readonly ('event' | 'note')[];
  onPick: (link: TaskLink) => void;
}) {
  return (
    <PickerSearchFilter>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger render={trigger} />
        <DropdownMenuContent width="xl" align="start">
          <DropdownMenuSearch aria-label="Search events and notes" placeholder="Link to…" />
          <LinkItems kinds={kinds} enabled={open !== false} onPick={onPick} />
          {(task.linkedEventId !== null || task.linkedNoteId !== null) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={None} onClick={() => onPick(null)}>
                Remove link
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </PickerSearchFilter>
  );
}

/**
 * Link to › (Change link › when the task has one) as a submenu: a row's menu. The same rows as
 * `TaskLinkPicker`, read as the submenu opens.
 */
export function TaskLinkSubmenu({
  task,
  onPick,
}: {
  task: Pick<Task, 'linkedEventId' | 'linkedNoteId'>;
  onPick: (link: TaskLink) => void;
}) {
  const linked = task.linkedEventId !== null || task.linkedNoteId !== null;
  return (
    <PickerSearchFilter>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger icon={LinkTo}>
          {linked ? 'Change link' : 'Link to'}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent width="xl">
          <DropdownMenuSearch aria-label="Search events and notes" placeholder="Link to…" />
          <LinkItems kinds={['event', 'note']} enabled onPick={onPick} />
          {linked && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={None} onClick={() => onPick(null)}>
                Remove link
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </PickerSearchFilter>
  );
}

// Link to›'s rows: the loaded events and notes while nothing is typed, else what search finds
function LinkItems({
  kinds,
  enabled,
  onPick,
}: {
  kinds: readonly ('event' | 'note')[];
  enabled: boolean;
  onPick: (link: TaskLink) => void;
}) {
  const offersEvents = kinds.includes('event');
  const offersNotes = kinds.includes('note');
  const events = useEventLinkRows({ offered: offersEvents, load: enabled });
  const notes = useQuery({ ...linkNotesQuery(), enabled: enabled && offersNotes });
  const noteSearch = usePickerSearch(NOTE_TYPES, { enabled: offersNotes });
  const shownNotes = offersNotes ? pickerRows(noteSearch.results, notes.data?.items ?? []) : [];

  return (
    <>
      <DropdownMenuList>
        <EventLinkGroup rows={events.rows} onPick={onPick} />
        {shownNotes.length > 0 && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Notes</DropdownMenuLabel>
            {shownNotes.map((row) => (
              <DropdownMenuItem
                key={row.entity.id}
                icon={Notes}
                label={row.entity.title || 'Untitled'}
                onClick={() => onPick({ linkedNoteId: row.entity.id })}
              >
                <PickerTitle row={row} title={row.entity.title} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        )}
      </DropdownMenuList>
      <PickerEmpty searching={events.searching || noteSearch.searching}>
        Nothing matches
      </PickerEmpty>
    </>
  );
}

const NOTE_TYPES = ['note'] as const;
const TASK_TYPES = ['task'] as const;

/**
 * Whether a task can be made the parent: an open, top-level, local one. A synced task takes no
 * subtasks of the user's, and only a top-level task is offered, so the task's own subtasks never
 * are.
 */
function canBeParent(task: TaskListItem): boolean {
  return task.parentTaskId === null && !isClosed(task.status) && !isSynced(task);
}

/**
 * Make subtask of › an open, local, top-level task other than this one: the 100 changed last, or
 * every such task matching what is typed.
 */
export function TaskParentPicker({
  taskId,
  onPick,
  trigger,
  open,
  onOpenChange,
}: PickerShellProps & { taskId: TaskId; onPick: (parentId: TaskId) => void }) {
  return (
    <PickerSearchFilter>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger render={trigger} />
        <DropdownMenuContent width="lg" align="start">
          <DropdownMenuSearch aria-label="Search tasks" placeholder="Make subtask of…" />
          <ParentItems taskId={taskId} enabled={open !== false} onPick={onPick} />
        </DropdownMenuContent>
      </DropdownMenu>
    </PickerSearchFilter>
  );
}

// Make subtask of›'s rows: the loaded tasks while nothing is typed, else what search finds
function ParentItems({
  taskId,
  enabled,
  onPick,
}: {
  taskId: TaskId;
  enabled: boolean;
  onPick: (parentId: TaskId) => void;
}) {
  const tasks = useQuery({ ...parentTasksQuery(), enabled });
  const search = usePickerSearch(TASK_TYPES);
  const candidates = pickerRows(search.results, tasks.data?.items ?? []).filter(
    ({ entity }) => entity.id !== taskId && canBeParent(entity),
  );
  return (
    <>
      <DropdownMenuList>
        {candidates.map((row) => (
          <DropdownMenuItem
            key={row.entity.id}
            icon={<StatusIcon status={row.entity.status} />}
            label={row.entity.title}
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
