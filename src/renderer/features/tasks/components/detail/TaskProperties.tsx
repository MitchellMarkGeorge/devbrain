import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  Calendar,
  PullRequest,
  Edit,
  Add,
  Repeat,
  Close,
  PromoteSubtask,
} from '@renderer/components/ui/icons';
import type { EventId } from '@common/ids';
import { fromDateString } from '@common/dates';
import { safeUrlSchema } from '@common/safe-url';
import {
  LinkState,
  TaskPriority,
  type EventInstance,
  type Task,
  type TaskListItem,
  type TaskSummary,
  type OriginalStart,
} from '@common/types';
import {
  DatePicker,
  DateRange,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityPill,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PRIORITY_LABELS,
  PriorityIcon,
  PropertyRow,
  PropertyValue,
  PROVIDER_LABELS,
  resolveColor,
  SplitPill,
  SplitPillChevron,
  providerOf,
  StatusIcon,
  SyncedBadge,
  TASK_ADD_ITEMS,
  TASK_STATUS_LABELS,
  dueTone,
  useFormat,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { eventInstanceQuery } from '@renderer/shared/api/events';
import { instanceSummary } from '@renderer/shared/lib/entities';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { DatePill, PriorityPill, ProjectPill, StatusPill } from '../menus/pickers';
import { isSynced, listedEvent, listedNote, patchTaskInCaches } from '../../api/queries';
import {
  TaskLinkPicker,
  TaskParentPicker,
  usePickerCandidates,
  type TaskLink,
} from './TaskLinkPicker';
import type { TaskActions } from '../../hooks/use-task-actions';
import { ScheduledPill } from './ScheduledPill';
import { useScheduleTime } from '../../hooks/use-schedule-time';
import { originalStartToDate, originalStartOf } from '@common/original-starts';

/** A short name for a pull request's URL: "#123" for GitHub's `/pull/123`, else its host and path. */
export function pullRequestLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const number = /\/pull\/(\d+)/.exec(parsed.pathname)?.[1];
    if (number) return `${parsed.pathname.split('/')[2] ?? ''}#${number}`;
    return `${parsed.host}${parsed.pathname}`.replace(/\/$/, '');
  } catch {
    return url;
  }
}

/** Sets a task's event or note link (`tasks.updateLinks`, which replaces both). */
export function useSetTaskLink(task: Pick<Task, 'id'>) {
  const showError = useMutationErrorToast();
  const queryClient = useQueryClient();
  // optimistic: the pill changes as the picker closes, and changes back if the write fails.
  // Settles once the write has, either way
  return (link: TaskLink): Promise<void> => {
    const links =
      link === null
        ? { linkedEventId: null, linkedNoteId: null }
        : 'linkedEventId' in link
          ? {
              linkedEventId: link.linkedEventId,
              linkedEventOriginalStart: link.linkedEventOriginalStart,
              linkedNoteId: null,
            }
          : { linkedEventId: null, linkedNoteId: link.linkedNoteId };
    return (async () => {
      const rollback = await patchTaskInCaches(queryClient, [task.id], links);
      try {
        await ipc.tasks.updateLinks.mutate({ id: task.id, ...links });
      } catch (error) {
        rollback();
        showError(error, 'Couldn’t change the link');
      }
    })();
  };
}

/** Makes the task a subtask of another (`tasks.demote`). */
export function useMakeSubtask(task: Pick<Task, 'id'>) {
  const showError = useMutationErrorToast();
  return (parentTaskId: Task['id']) =>
    ipc.tasks.demote
      .mutate({ id: task.id, parentTaskId })
      .catch((error: unknown) => showError(error, 'Couldn’t make it a subtask'));
}

/**
 * Whether the task can be linked to an event or note: core refuses a local subtask, which takes
 * its parent's (`tasks.updateLinks`); a synced subtask carries its provider's.
 */
export function canLinkTask(task: Pick<Task, 'parentTaskId' | 'external'>): boolean {
  return task.parentTaskId === null || isSynced(task);
}

// an event a picker listed, as the instance a link to it names, to draw while
// `events.getInstance` loads: a series at the meeting picked
function listedInstance(
  queryClient: QueryClient,
  id: EventId,
  originalStart: OriginalStart | null,
): EventInstance | undefined {
  const event = listedEvent(queryClient, id);
  if (!event) return undefined;
  // the time it is shown at: an all-day one from the start of its day here
  const start = originalStartToDate(
    (event.recurrenceRule && originalStart) || originalStartOf(event),
  );
  const length =
    originalStartToDate(event.endDate ?? event.endAt).getTime() -
    originalStartToDate(originalStartOf(event)).getTime();
  const end = new Date(start.getTime() + length);
  return { event, start, end, cancelled: false };
}

// the linked event or note, as a pill opening a menu: open it, change it, remove it
export function LinkPill({
  task,
  onOpen,
  prefix,
}: {
  task: Task;
  /** quiet words before it, on a page's links line: "Linked to" */
  prefix?: ReactNode;
  /** opens the linked item: in the app's place for it by default (`useOpenEntity`) */
  onOpen?: (entity: Parameters<ReturnType<typeof useOpenEntity>>[0]) => void;
}) {
  const appOpen = useOpenEntity();
  const openEntity = onOpen ?? appOpen;
  const setLink = useSetTaskLink(task);
  const queryClient = useQueryClient();
  const [changing, setChanging] = useState(false);
  // The one just picked, until its write settles: shown in the same render that closes the
  // picker (the cache's optimistic patch reaches the task a tick later), drawn from the picker's
  // list while it loads
  const [picked, setPicked] = useState<TaskLink | undefined>(undefined);
  const linkedEventId =
    picked === undefined
      ? task.linkedEventId
      : picked && 'linkedEventId' in picked
        ? picked.linkedEventId
        : null;
  const linkedEventOriginalStart =
    picked === undefined
      ? task.linkedEventOriginalStart
      : picked && 'linkedEventId' in picked
        ? (picked.linkedEventOriginalStart ?? null)
        : null;
  const linkedNoteId =
    picked === undefined
      ? task.linkedNoteId
      : picked && 'linkedNoteId' in picked
        ? picked.linkedNoteId
        : null;
  // the instance the link names: one meeting of a series, or a one-off
  const event = useQuery({
    ...eventInstanceQuery({ eventId: linkedEventId!, originalStart: linkedEventOriginalStart }),
    enabled: linkedEventId !== null,
    placeholderData: () => listedInstance(queryClient, linkedEventId!, linkedEventOriginalStart),
  });
  const eventLink = event.data && instanceSummary(event.data, linkedEventOriginalStart);
  const note = useQuery({
    ...trpc.notes.get.queryOptions({ id: linkedNoteId! }),
    enabled: linkedNoteId !== null,
    placeholderData: () => listedNote(queryClient, linkedNoteId!),
  });
  const open = () =>
    eventLink ? openEntity(eventLink) : note.data && openEntity({ id: note.data.id });
  const pill = eventLink ? (
    <EntityPill
      interactive
      prefix={prefix}
      entity={{ type: 'event', ...eventLink }}
      onClick={open}
    />
  ) : note.data && note.data.archivedAt === null ? (
    // notes.get reads a note in the trash too; a link to one isn't shown, as before
    <EntityPill
      interactive
      prefix={prefix}
      entity={{ type: 'note', title: note.data.title || 'Untitled' }}
      onClick={open}
    />
  ) : null;
  if (!pill) return null;
  const kind = eventLink ? 'event' : 'note';
  const chevron = (
    <SplitPillChevron
      aria-label={kind === 'event' ? 'Change linked event' : 'Change linked note'}
    />
  );
  return (
    <SplitPill aria-label={kind === 'event' ? 'Linked event' : 'Linked note'}>
      {pill}
      {changing ? (
        <TaskLinkPicker
          task={task}
          kinds={[kind]}
          open
          onOpenChange={(open) => !open && setChanging(false)}
          trigger={chevron}
          onPick={(link) => {
            setChanging(false);
            setPicked(link);
            setLink(link).finally(() => setPicked(undefined));
          }}
        />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger render={chevron} />
          <DropdownMenuContent align="start">
            <DropdownMenuItem icon={Repeat} onClick={() => setChanging(true)}>
              {kind === 'event' ? 'Change linked event…' : 'Change linked note…'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem icon={Close} onClick={() => setLink(null)}>
              Remove link
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </SplitPill>
  );
}

/**
 * A subtask's parent: the pill opens it; the chevron (a local subtask's) changes the parent or
 * makes the task top-level. A synced subtask's parent is its provider's: the pill alone.
 */
export function ParentPill({
  task,
  parent,
  readOnly,
  prefix,
}: {
  task: Pick<Task, 'id'>;
  /** quiet words before it, on a page's links line: "Subtask of" */
  prefix?: ReactNode;
  parent: TaskSummary;
  readOnly: boolean;
}) {
  const openEntity = useOpenEntity();
  const showError = useMutationErrorToast();
  const makeSubtask = useMakeSubtask(task);
  const [changing, setChanging] = useState(false);
  const pill = (
    <EntityPill
      interactive
      prefix={prefix}
      entity={{ type: 'parent', title: parent.title, status: parent.status }}
      onClick={() => openEntity({ id: parent.id })}
    />
  );
  if (readOnly) return pill;
  const chevron = <SplitPillChevron aria-label="Change parent task" />;
  return (
    <SplitPill aria-label="Parent task">
      {pill}
      {changing ? (
        <TaskParentPicker
          taskId={task.id}
          open
          onOpenChange={(open) => !open && setChanging(false)}
          trigger={chevron}
          onPick={(parentId) => {
            setChanging(false);
            makeSubtask(parentId);
          }}
        />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger render={chevron} />
          <DropdownMenuContent align="start">
            <DropdownMenuItem icon={Repeat} onClick={() => setChanging(true)}>
              Change parent task…
            </DropdownMenuItem>
            <DropdownMenuItem
              icon={PromoteSubtask}
              onClick={() =>
                ipc.tasks.promote
                  .mutate({ id: task.id })
                  .catch((error: unknown) => showError(error, 'Couldn’t make it a top-level task'))
              }
            >
              Make top-level task
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </SplitPill>
  );
}

// the pull request: a pill opening a menu (open, edit, remove), or the URL field while editing
export function PullRequestPill({
  task,
  editing,
  onEditingChange,
  readOnly,
  prefix,
}: {
  task: Task;
  /** quiet words before it, on a page's links line: "Pull request" */
  prefix?: ReactNode;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  readOnly: boolean;
}) {
  const showError = useMutationErrorToast();
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  const [text, setText] = useState(task.pullRequestUrl ?? '');
  const [invalid, setInvalid] = useState(false);
  const save = (url: string | null) =>
    ipc.tasks.update
      .mutate({ id: task.id, pullRequestUrl: url })
      .catch((error: unknown) => showError(error, 'Couldn’t save the pull request'));

  const pill = (
    <EntityPill interactive glyph={PullRequest}>
      {task.pullRequestUrl ? pullRequestLabel(task.pullRequestUrl) : 'Pull request'}
    </EntityPill>
  );

  if (editing) {
    const submit = () => {
      const url = text.trim();
      if (url === '') {
        if (task.pullRequestUrl) save(null);
        onEditingChange(false);
        return;
      }
      if (!safeUrlSchema.safeParse(url).success) {
        setInvalid(true);
        return;
      }
      save(url);
      onEditingChange(false);
    };
    return (
      <Popover open onOpenChange={(open) => !open && onEditingChange(false)}>
        <PopoverTrigger render={pill} />
        <PopoverContent align="start">
          <Input
            autoFocus
            aria-label="Pull request URL"
            aria-invalid={invalid || undefined}
            placeholder="https://github.com/…/pull/123"
            value={text}
            onChange={(event) => {
              setText(event.currentTarget.value);
              setInvalid(false);
            }}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
            }}
          />
        </PopoverContent>
      </Popover>
    );
  }
  if (!task.pullRequestUrl) return null;
  const url = task.pullRequestUrl;
  const open = (
    <EntityPill interactive prefix={prefix} glyph={PullRequest} onClick={() => openUrl({ url })}>
      {pullRequestLabel(url)}
    </EntityPill>
  );
  if (readOnly) return open;
  return (
    <SplitPill aria-label="Pull request">
      {open}
      <DropdownMenu>
        <DropdownMenuTrigger render={<SplitPillChevron aria-label="Change pull request" />} />
        <DropdownMenuContent align="start">
          <DropdownMenuItem icon={Edit} onClick={() => onEditingChange(true)}>
            Edit link…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={Close} onClick={() => save(null)}>
            Remove pull request
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SplitPill>
  );
}

export interface TaskPropertiesProps {
  /** as `tasks.get` reads it: with its project, which its pill draws */
  task: TaskListItem;
  /** the task's parent, for a subtask */
  parent: TaskSummary | null;
  actions: TaskActions;
  /** the picker opened for a property being added ("+ Add", or the page's "…" menu) */
  adding: AddingProperty;
  onAddingChange: (adding: AddingProperty) => void;
}

/**
 * A property being added from "+ Add" (or the page's "…" menu): its picker opens in place, on the
 * line it belongs to, until something is picked or it is dismissed.
 */
export type AddingProperty =
  | 'priority'
  | 'due'
  | 'start'
  | 'project'
  | 'parent'
  | 'event'
  | 'pull-request'
  | null;

/**
 * The pill rows under a task's title (`PropertyRow`). The first line is what the task is: its
 * status, then only what is set (priority, the dates, the project, the time scheduled), then
 * "+ Add" for the rest. The second, led by "Linked", is what it connects to: where it comes from
 * (the synced badge), the event or note it links to, its parent and its pull request. What can be
 * opened and changed is a `SplitPill`: the pill opens it, the chevron changes it.
 *
 * The link and the parent say what they are ("Linked to", "Subtask of"), as their glyphs alone
 * don't; the pull request's glyph and "repo#123" do. Time not yet scheduled is in "+ Add" too.
 *
 * A synced task's status, priority and due date are its provider's: words with no capsule
 * (`PropertyValue`), as nothing here changes them. Its project and parent are pills that open them;
 * the time scheduled and its link are DevBrain's and stay editable, and its "+ Add" offers only
 * those. A local subtask takes its parent's links, so it offers none.
 */
export function TaskProperties({
  task,
  parent,
  actions,
  adding,
  onAddingChange: setAdding,
}: TaskPropertiesProps) {
  const { now, formatDate, formatRelative } = useFormat('minute');
  const openEntity = useOpenEntity();
  const setLink = useSetTaskLink(task);
  const makeSubtask = useMakeSubtask(task);
  // the pickers (Link to, Make subtask of) open with their rows, never empty first
  usePickerCandidates(true);
  const synced = isSynced(task);
  const external = task.external ?? null;
  const detached = external?.state === LinkState.DETACHED;
  // in the trash its time is off the calendar, until it is restored
  const trashed = task.archivedAt !== null;
  const tasks = [task];
  const tone = dueTone(task.status, task.dueDate, now);
  const scheduleTime = useScheduleTime();
  // whether any time is scheduled for it (the pill reads the same list): if not, "+ Add" offers it
  const scheduled =
    (useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId: task.id })).data?.length ?? 0) > 0;
  const dueToneOf = tone === 'today' || tone === 'overdue' ? tone : undefined;
  // a picker opened from "+ Add" closes: the property shows if something was picked
  const closeAdding = (open: boolean) => !open && setAdding(null);
  const project = task.project;
  const projectEntity = project && {
    type: 'project' as const,
    title: project.title,
    color: resolveColor(project.color, 'blue') ?? 'blue',
  };

  const properties = synced ? (
    <>
      <PropertyValue glyph={<StatusIcon status={task.status} size={12} />}>
        {external?.statusLabel ?? TASK_STATUS_LABELS[task.status]}
      </PropertyValue>
      {task.priority !== TaskPriority.NONE && (
        <PropertyValue glyph={<PriorityIcon priority={task.priority} size={12} />}>
          {external?.priorityLabel ?? PRIORITY_LABELS[task.priority]}
        </PropertyValue>
      )}
      {task.dueDate && (
        <PropertyValue
          glyph={Calendar}
          tone={dueToneOf}
          aria-label={`Due ${formatDate(task.dueDate)}`}
        >
          {formatDate(task.dueDate)}
        </PropertyValue>
      )}
      {project && projectEntity && (
        <EntityPill
          interactive
          entity={projectEntity}
          onClick={() => openEntity({ id: project.id })}
        />
      )}
      {/* its fields are its provider's; the time scheduled for it is DevBrain's */}
      {!trashed && <ScheduledPill task={task} hideUnscheduled />}
    </>
  ) : (
    <>
      <StatusPill value={task.status} onChange={(status) => actions.setStatus(tasks, status)} />
      {(task.priority !== TaskPriority.NONE || adding === 'priority') && (
        <PriorityPill
          value={task.priority}
          onChange={(priority) => actions.setPriority(tasks, priority)}
          defaultOpen={adding === 'priority'}
          onOpenChange={closeAdding}
        />
      )}
      {(task.dueDate || task.startDate) && (
        <DateRange
          start={task.startDate ? formatDate(task.startDate) : undefined}
          due={task.dueDate ? formatDate(task.dueDate) : 'Due date'}
          dueTone={dueToneOf}
          startPrompt={false}
          duePicker={
            <DatePicker
              today={now}
              value={task.dueDate ? fromDateString(task.dueDate) : undefined}
              onChange={(date) => actions.setDueDate(tasks, date ?? null)}
              onClear={task.dueDate ? () => actions.setDueDate(tasks, null) : undefined}
            />
          }
          startPicker={
            <DatePicker
              today={now}
              value={task.startDate ? fromDateString(task.startDate) : undefined}
              onChange={(date) => actions.setStartDate(task, date ?? null)}
              onClear={task.startDate ? () => actions.setStartDate(task, null) : undefined}
            />
          }
        />
      )}
      {adding === 'due' && !task.dueDate && (
        <DatePill
          value={null}
          placeholder="Due date"
          defaultOpen
          onOpenChange={closeAdding}
          onChange={(date) => actions.setDueDate(tasks, date)}
        />
      )}
      {adding === 'start' && !task.startDate && (
        <DatePill
          value={null}
          placeholder="Start date"
          defaultOpen
          onOpenChange={closeAdding}
          onChange={(date) => actions.setStartDate(task, date)}
        />
      )}
      {project && projectEntity ? (
        <SplitPill aria-label="Project">
          <EntityPill
            interactive
            entity={projectEntity}
            onClick={() => openEntity({ id: project.id })}
          />
          <ProjectPill
            value={project}
            onChange={(next) => actions.setProject(tasks, next?.id ?? null)}
            trigger={<SplitPillChevron aria-label="Change project" />}
          />
        </SplitPill>
      ) : (
        adding === 'project' && (
          <ProjectPill
            value={null}
            defaultOpen
            onOpenChange={closeAdding}
            onChange={(next) => actions.setProject(tasks, next?.id ?? null)}
          />
        )
      )}
      {!trashed && <ScheduledPill task={task} hideUnscheduled />}
    </>
  );

  const linked = task.linkedEventId !== null || task.linkedNoteId !== null;
  // a synced task's fields are its provider's: "+ Add" offers only what is DevBrain's (its time
  // and its link)
  const own = !synced;
  const addItems = TASK_ADD_ITEMS.filter(
    (item) =>
      (item.key === 'priority' && own && task.priority === TaskPriority.NONE) ||
      (item.key === 'due' && own && !task.dueDate) ||
      (item.key === 'start' && own && !task.startDate) ||
      (item.key === 'project' && own && !project) ||
      (item.key === 'schedule' && !trashed && !scheduled) ||
      (item.key === 'parent' && own && !parent) ||
      (item.key === 'event' && !linked && canLinkTask(task)) ||
      (item.key === 'pull-request' && own && !task.pullRequestUrl),
  ).map((item) => (item.key === 'event' ? { ...item, label: 'Event or note' } : item));

  const links = (
    <>
      {external && (
        <SyncedBadge
          state={detached ? 'detached' : 'synced'}
          provider={providerOf(external)}
          detail={external.key || undefined}
        >
          {detached ? 'Detached from ' : ''}
          {PROVIDER_LABELS[providerOf(external) ?? 'linear']}
        </SyncedBadge>
      )}
      {linked && <LinkPill task={task} prefix="Linked to" />}
      {adding === 'event' && !linked && (
        <TaskLinkPicker
          task={task}
          open
          onOpenChange={closeAdding}
          trigger={
            <EntityPill interactive glyph={Add}>
              Link to event or note
            </EntityPill>
          }
          onPick={(link) => {
            setAdding(null);
            setLink(link);
          }}
        />
      )}
      {parent && <ParentPill task={task} parent={parent} readOnly={synced} prefix="Subtask of" />}
      {adding === 'parent' && !parent && (
        <TaskParentPicker
          taskId={task.id}
          open
          onOpenChange={closeAdding}
          trigger={
            <EntityPill interactive glyph={Add}>
              Parent task
            </EntityPill>
          }
          onPick={(parentId) => {
            setAdding(null);
            makeSubtask(parentId);
          }}
        />
      )}
      {(task.pullRequestUrl || adding === 'pull-request') && (
        <PullRequestPill
          key={task.pullRequestUrl ?? ''}
          task={task}
          readOnly={synced}
          editing={adding === 'pull-request'}
          onEditingChange={(editing) => setAdding(editing ? 'pull-request' : null)}
        />
      )}
    </>
  );

  const note = external
    ? detached
      ? 'Edits stay in DevBrain'
      : `Synced ${formatRelative(external.lastSyncedAt).toLowerCase()}`
    : undefined;

  // no links, no second line (its label alone would say nothing)
  const hasLinks =
    external !== null ||
    linked ||
    parent !== null ||
    task.pullRequestUrl !== null ||
    adding === 'event' ||
    adding === 'parent' ||
    adding === 'pull-request';

  return (
    <PropertyRow
      properties={properties}
      links={hasLinks ? links : undefined}
      note={note}
      addItems={addItems}
      onAdd={(key) =>
        // time is scheduled in its own dialog; the rest open their pickers in place
        key === 'schedule' ? scheduleTime(task.id) : setAdding(key as AddingProperty)
      }
    />
  );
}
