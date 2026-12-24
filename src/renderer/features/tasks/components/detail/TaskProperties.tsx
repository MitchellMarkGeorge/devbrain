import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  Calendar,
  PullRequest,
  Edit,
  Add,
  Projects,
  Repeat,
  Close,
  Open,
  PromoteSubtask,
  Time,
} from '@renderer/components/ui/icons';
import type { EventId } from '@common/ids';
import { safeUrlSchema } from '@common/safe-url';
import {
  LinkState,
  TaskPriority,
  type DateString,
  type EventInstance,
  type Task,
  type TaskListItem,
  type TaskSummary,
  type OriginalStart,
} from '@common/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityPill,
  IconButton,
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
import { PriorityPill, ProjectPill, StatusPill } from '../menus/pickers';
import { TaskDatesPopover } from './TaskDatesPicker';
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
import { taskNoteQuery, useAddTaskNote } from '../sections/TaskNoteSection';
import { TaskNotePill } from './TaskNotePill';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import { mentionsQuery } from '@renderer/shared/api/mentions';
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
  menu = false,
  changing: changingProp,
  onChangingChange,
}: {
  task: Task;
  /**
   * `true` (a sheet, which has no "…" menu): a click opens a menu (Open, Change, Remove). `false`
   * (a page): a click opens the item, and the page's "…" menu changes it (`changing`)
   */
  menu?: boolean;
  /** the picker to change it, open: the page's "…" menu asked for it */
  changing?: boolean;
  onChangingChange?: (changing: boolean) => void;
  /** quiet words before it, among a page's links: "Linked to" */
  prefix?: ReactNode;
  /** opens the linked item: in the app's place for it by default (`useOpenEntity`) */
  onOpen?: (entity: Parameters<ReturnType<typeof useOpenEntity>>[0]) => void;
}) {
  const appOpen = useOpenEntity();
  const openEntity = onOpen ?? appOpen;
  const setLink = useSetTaskLink(task);
  const queryClient = useQueryClient();
  const [ownChanging, setOwnChanging] = useState(false);
  const changing = changingProp ?? ownChanging;
  const setChanging = (next: boolean) => {
    setOwnChanging(next);
    onChangingChange?.(next);
  };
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
      onClick={menu ? undefined : open}
    />
  ) : note.data && note.data.archivedAt === null ? (
    // notes.get reads a note in the trash too; a link to one isn't shown, as before
    <EntityPill
      interactive
      prefix={prefix}
      entity={{ type: 'note', title: note.data.title || 'Untitled' }}
      onClick={menu ? undefined : open}
    />
  ) : null;
  if (!pill) {
    // A link with nothing to draw (its note is in the trash) can still be changed: "Change link"
    // opens the picker on a pill of its own, where it was a dead end with no pill to open it on.
    if (!changing) return null;
    return (
      <TaskLinkPicker
        task={task}
        open
        onOpenChange={(open) => !open && setChanging(false)}
        trigger={
          <EntityPill interactive glyph={Add}>
            Link to event or note
          </EntityPill>
        }
        onPick={(link) => {
          setChanging(false);
          setPicked(link);
          setLink(link).finally(() => setPicked(undefined));
        }}
      />
    );
  }
  const kind = eventLink ? 'event' : 'note';
  if (changing) {
    return (
      <TaskLinkPicker
        task={task}
        kinds={[kind]}
        open
        onOpenChange={(open) => !open && setChanging(false)}
        trigger={pill}
        onPick={(link) => {
          setChanging(false);
          setPicked(link);
          setLink(link).finally(() => setPicked(undefined));
        }}
      />
    );
  }
  if (!menu) return pill;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent align="start">
        <DropdownMenuItem icon={Open} onClick={open}>
          {kind === 'event' ? 'Open event' : 'Open note'}
        </DropdownMenuItem>
        <DropdownMenuItem icon={Repeat} onClick={() => setChanging(true)}>
          Change link…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={Close} onClick={() => setLink(null)}>
          Remove link
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A subtask's parent, as a pill that opens it. `changing` (the page's "…" menu) puts the parent
 * picker on it; `menu` (a sheet, which has no "…" menu) makes a click open a menu: Open, Change
 * parent task…, Make top-level task. A synced subtask's parent is its provider's: the pill alone.
 */
export function ParentPill({
  task,
  parent,
  readOnly,
  prefix,
  menu = false,
  changing = false,
  onChangingChange,
  onOpen,
}: {
  task: Pick<Task, 'id'>;
  /** quiet words before it, among a page's links: "Subtask of" */
  prefix?: ReactNode;
  parent: TaskSummary;
  readOnly: boolean;
  menu?: boolean;
  changing?: boolean;
  onChangingChange?: (changing: boolean) => void;
  /** opens the parent: in the sheet, where it shows tasks; left out, its page */
  onOpen?: (target: Parameters<ReturnType<typeof useOpenEntity>>[0]) => void;
}) {
  const appOpen = useOpenEntity();
  const openEntity = onOpen ?? appOpen;
  const showError = useMutationErrorToast();
  const makeSubtask = useMakeSubtask(task);
  const [ownChanging, setOwnChanging] = useState(false);
  const isChanging = changing || ownChanging;
  const setChanging = (next: boolean) => {
    setOwnChanging(next);
    onChangingChange?.(next);
  };
  const open = () => openEntity({ id: parent.id });
  const pill = (
    <EntityPill
      interactive
      prefix={prefix}
      entity={{ type: 'parent', title: parent.title, status: parent.status }}
      onClick={menu ? undefined : open}
    />
  );
  if (readOnly) return <EntityPill {...pill.props} onClick={open} />;
  if (isChanging) {
    return (
      <TaskParentPicker
        taskId={task.id}
        open
        onOpenChange={(next) => !next && setChanging(false)}
        trigger={pill}
        onPick={(parentId) => {
          setChanging(false);
          makeSubtask(parentId);
        }}
      />
    );
  }
  if (!menu) return pill;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent align="start">
        <DropdownMenuItem icon={Open} onClick={open}>
          Open parent task
        </DropdownMenuItem>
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
  );
}

// the pull request: a pill opening a menu (open, edit, remove), or the URL field while editing
export function PullRequestPill({
  task,
  editing,
  onEditingChange,
  readOnly,
  prefix,
  menu = false,
}: {
  task: Task;
  /** quiet words before it, among a page's links: "Pull request" */
  prefix?: ReactNode;
  /**
   * `true` (a sheet, which has no "…" menu): a click opens a menu (Open, Edit, Remove). `false` (a
   * page): a click opens the pull request; the page's "…" menu edits or removes it
   */
  menu?: boolean;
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
        <PopoverContent align="start" aria-label="Pull request">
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
  if (readOnly || !menu) return open;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={pill} />
      <DropdownMenuContent align="start">
        <DropdownMenuItem icon={Open} onClick={() => openUrl({ url })}>
          Open pull request
        </DropdownMenuItem>
        <DropdownMenuItem icon={Edit} onClick={() => onEditingChange(true)}>
          Edit link…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={Close} onClick={() => save(null)}>
          Remove pull request
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
  /**
   * the time scheduled the task's sheet was opened at (the calendar's `tbk_…` sheet): its pill
   * names it, with its Unschedule
   */
  scheduledAt?: ComponentProps<typeof ScheduledPill>['selected'];
  /**
   * opens what the task links to, or its parent: the sheet's own, where its page shows that kind;
   * left out, their pages
   */
  onOpen?: (target: Parameters<ReturnType<typeof useOpenEntity>>[0]) => void;
  /** the time scheduled without its weekday: the page's rail, whose value column is narrow */
  shortScheduled?: boolean;
  /**
   * the page's rail, which names no rows: the two dates are one value ("Dec 15 → Dec 18", a due
   * date alone "Dec 18", a start alone "Starts Dec 15"), and the two every task has keep their
   * row while unset, as a quiet offer that opens its picker in place ("No priority", "Add
   * dates"), as the project does in its own section ("Add project"). Everything else unset comes from `railAddItems`, the rail's one "+ Add". A set
   * project, link or pull request opens on a click, as everywhere, and `change` says which of them
   * the rail may put a change button beside. Nothing is offered in the trash, nor a synced task's
   * own fields.
   */
  inline?: boolean;
  /**
   * the dates' picker with one month, not two: the task's sheet, which two months are wider than
   */
  compactDates?: boolean;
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
 * Each of a task's properties as the pill a page draws it with, or null where it isn't drawn: what
 * `TaskProperties` (the pill rows under the title) and `TaskRail` (the rail beside the content) lay
 * out. Only what is set is a pill; a property being added from "+ Add" (`adding`) is drawn with its
 * picker open until it is picked or dismissed. A synced task's own fields are words
 * (`PropertyValue`). The project, the link, the parent and the pull request open on a click; the
 * page's "…" menu changes them, putting their pickers on their pills (`adding`). A synced task's
 * "+ Add" offers only what is DevBrain's (its time and its link). A subtask's link is its own, set
 * and changed as any task's.
 */
export function useTaskPills({
  task,
  parent,
  actions,
  adding,
  onAddingChange: setAdding,
  scheduledAt,
  onOpen,
  shortScheduled = false,
  inline = false,
  compactDates = false,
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
  // its task note: while it has none, "+ Add" offers one (the page shows no empty section)
  const taskNote = useQuery(taskNoteQuery(task.id));
  const addTaskNote = useAddTaskNote(task, onOpen);
  // whether any time is scheduled for it (the pill reads the same list): if not, "+ Add" offers it
  const scheduled =
    (useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId: task.id })).data?.length ?? 0) > 0;
  const dueToneOf = tone === 'today' || tone === 'overdue' ? tone : undefined;
  // a picker opened from "+ Add" closes: the property shows if something was picked
  const closeAdding = (open: boolean) => !open && setAdding(null);
  // the rail keeps a row for an unset priority, unset dates and no project; the pill rows leave
  // them to "+ Add"
  const offered = inline && !trashed;
  // a synced task's own value, which DevBrain can't change: in the rail a plain value, its glyph and
  // words; among the pill rows (the narrow page, the sheet) a pill as a local task's is, that does
  // nothing when clicked (a `span`, with no hover or press)
  const readOnly = ({
    glyph,
    tone,
    empty = false,
    children,
    ...label
  }: {
    glyph: ComponentProps<typeof PropertyValue>['glyph'];
    tone?: 'today' | 'overdue';
    empty?: boolean;
    children: ReactNode;
    'aria-label'?: string;
  }) =>
    inline ? (
      <PropertyValue glyph={glyph} tone={tone} empty={empty} {...label}>
        {children}
      </PropertyValue>
    ) : (
      <EntityPill
        interactive={false}
        glyph={glyph}
        tone={tone}
        data-empty={empty ? '' : undefined}
        {...label}
      >
        {children}
      </EntityPill>
    );
  // a synced task's field its provider leaves unset, which DevBrain can't set: said in quiet words
  // ("No priority"), in the rail where a local task's offer is, and among the pill rows (the
  // narrow page, the sheet), where nothing could add it. Not in the trash: only what is set
  const unset = (label: string, glyph: ComponentProps<typeof PropertyValue>['glyph']) =>
    !trashed && readOnly({ glyph, empty: true, children: label });
  const project = task.project;
  const projectEntity = project && {
    type: 'project' as const,
    title: project.title,
    color: resolveColor(project.color, 'blue') ?? 'blue',
  };

  const status = synced ? (
    readOnly({
      glyph: <StatusIcon status={task.status} size={12} decorative />,
      children: external?.statusLabel ?? TASK_STATUS_LABELS[task.status],
    })
  ) : (
    <StatusPill value={task.status} onChange={(next) => actions.setStatus(tasks, next)} />
  );

  const priority = synced
    ? task.priority !== TaskPriority.NONE
      ? readOnly({
          glyph: <PriorityIcon priority={task.priority} size={12} decorative />,
          children: external?.priorityLabel ?? PRIORITY_LABELS[task.priority],
        })
      : unset('No priority', <PriorityIcon priority={TaskPriority.NONE} size={12} decorative />)
    : (task.priority !== TaskPriority.NONE || adding === 'priority' || offered) && (
        <PriorityPill
          key={adding === 'priority' ? 'adding' : 'priority'}
          value={task.priority}
          onChange={(next) => actions.setPriority(tasks, next)}
          defaultOpen={adding === 'priority'}
          onOpenChange={closeAdding}
        />
      );

  // each date on its own (the rail's rows); the pill rows draw the two as one DateRange
  const dateValue = (date: DateString, label: string, dateTone?: 'today' | 'overdue') =>
    readOnly({
      glyph: Calendar,
      tone: dateTone,
      'aria-label': `${label} ${formatDate(date)}`,
      // the rail names no rows: a start date says it is one; a date alone is the due date
      children: inline && label !== 'Due' ? `${label} ${formatDate(date)}` : formatDate(date),
    });
  // either date opens the one range picker for both, on the end that was clicked
  const datePill = (end: 'start' | 'due', date: DateString | null, placeholder: string) => (
    <TaskDatesPopover
      // opened from the page's "…" menu, or "+ Add": mounted again, open
      key={adding === end ? 'adding' : end}
      task={task}
      actions={actions}
      compact={compactDates}
      end={end}
      defaultOpen={adding === end}
      onOpenChange={closeAdding}
      trigger={
        <EntityPill
          interactive
          glyph={date || adding === end ? Calendar : Add}
          tone={date && end === 'due' ? dueToneOf : undefined}
          aria-label={date ? `${placeholder}, ${formatDate(date)}` : placeholder}
          data-empty={date ? undefined : ''}
        >
          {date ? formatDate(date) : offered ? `Add ${placeholder.toLowerCase()}` : placeholder}
        </EntityPill>
      }
    />
  );
  const start = synced
    ? task.startDate && dateValue(task.startDate, 'Starts')
    : (task.startDate || adding === 'start' || offered) &&
      datePill('start', task.startDate, 'Start date');
  const due = synced
    ? task.dueDate && dateValue(task.dueDate, 'Due', dueToneOf)
    : (task.dueDate || adding === 'due' || offered) && datePill('due', task.dueDate, 'Due date');
  // the pill rows draw the two as one pill, "Jun 15 → Jun 24", opening the same picker
  const range = [task.startDate, task.dueDate].flatMap((date) => (date ? formatDate(date) : []));
  // with neither date, the pill is there only while one is being added: it names that one
  const emptyDates = adding === 'start' ? 'Start date' : 'Due date';
  const dates = synced ? (
    range.length === 0 ? (
      unset('No dates', Calendar)
    ) : inline ? (
      // the rail's rows: each date its own value
      <>
        {start}
        {due}
      </>
    ) : (
      // the pill rows: one pill, as a local task's, "Jun 15 → Jun 24"
      readOnly({
        glyph: Calendar,
        tone: task.dueDate ? dueToneOf : undefined,
        'aria-label':
          task.startDate && task.dueDate
            ? `Dates, ${range.join(' to ')}`
            : `${task.dueDate ? 'Due date' : 'Start date'}, ${range[0]}`,
        children: task.startDate && !task.dueDate ? `Starts ${range[0]}` : range.join(' → '),
      })
    )
  ) : (
    (range.length > 0 || adding === 'due' || adding === 'start' || offered) && (
      <TaskDatesPopover
        // a date added from "+ Add" opens it on that end
        key={adding === 'due' || adding === 'start' ? adding : 'dates'}
        task={task}
        actions={actions}
        compact={compactDates}
        end={adding === 'start' ? 'start' : 'due'}
        defaultOpen={adding === 'due' || adding === 'start'}
        onOpenChange={closeAdding}
        trigger={
          <EntityPill
            interactive
            glyph={Calendar}
            tone={task.dueDate ? dueToneOf : undefined}
            data-empty={range.length === 0 && offered ? '' : undefined}
            aria-label={
              range.length === 0
                ? emptyDates
                : task.startDate && task.dueDate
                  ? `Dates, ${range.join(' to ')}`
                  : `${task.dueDate ? 'Due date' : 'Start date'}, ${range[0]}`
            }
          >
            {range.length === 0
              ? offered && adding !== 'due' && adding !== 'start'
                ? 'Add dates'
                : emptyDates
              : task.startDate && !task.dueDate
                ? `Starts ${range[0]}`
                : range.join(' → ')}
          </EntityPill>
        }
      />
    )
  );

  // the project opens on a click; the page's "…" menu changes it (`adding === 'project'`), which
  // puts its picker on the pill
  const projectPill =
    !synced && (adding === 'project' || (offered && !project)) ? (
      <ProjectPill
        key={adding === 'project' ? 'adding' : 'project'}
        value={project}
        placeholder={offered ? 'Add project' : undefined}
        placeholderGlyph={offered && adding !== 'project' ? Projects : undefined}
        defaultOpen={adding === 'project'}
        onOpenChange={closeAdding}
        onChange={(next) => actions.setProject(tasks, next?.id ?? null)}
      />
    ) : project && projectEntity ? (
      <EntityPill
        interactive
        entity={projectEntity}
        onClick={() => openEntity({ id: project.id })}
      />
    ) : (
      synced && unset('No project', Projects)
    );

  // its fields are its provider's; the time scheduled for it is DevBrain's
  const scheduledPill = scheduledAt ? (
    <ScheduledPill task={task} selected={scheduledAt} />
  ) : (
    !trashed &&
    (scheduled ? (
      <ScheduledPill
        task={task}
        hideUnscheduled
        short={shortScheduled}
        // beside the dates' calendar, a clock says it is a time
        glyph={inline ? Time : undefined}
      />
    ) : null)
  );

  const linked = task.linkedEventId !== null || task.linkedNoteId !== null;
  // a synced task's fields are its provider's: "+ Add" offers only what is DevBrain's (its time
  // and its link)
  const own = !synced;
  // in the trash nothing changes until it is restored: nothing to add
  const addItems = trashed
    ? []
    : TASK_ADD_ITEMS.filter(
        (item) =>
          (item.key === 'priority' && own && task.priority === TaskPriority.NONE) ||
          (item.key === 'due' && own && !task.dueDate) ||
          (item.key === 'start' && own && !task.startDate) ||
          (item.key === 'project' && own && !project) ||
          (item.key === 'schedule' && !trashed && !scheduled) ||
          (item.key === 'parent' && own && !parent) ||
          (item.key === 'event' && !linked) ||
          (item.key === 'pull-request' && own && !task.pullRequestUrl) ||
          (item.key === 'task-note' && taskNote.isSuccess && taskNote.data.items.length === 0),
      ).map((item) => (item.key === 'event' ? { ...item, label: 'Event or note' } : item));
  // time is scheduled in its own dialog and a task note opens once it is made; the rest open their
  // pickers in place
  const onAdd = (key: string) =>
    key === 'schedule'
      ? scheduleTime(task.id)
      : key === 'task-note'
        ? addTaskNote.add()
        : setAdding(key as AddingProperty);

  const syncedBadge = external && (
    <SyncedBadge
      state={detached ? 'detached' : 'synced'}
      provider={providerOf(external)}
      detail={external.key || undefined}
    >
      {detached ? 'Detached from ' : ''}
      {PROVIDER_LABELS[providerOf(external) ?? 'linear']}
    </SyncedBadge>
  );

  /** the link, with "Linked to" where its glyph alone must say it (the pill rows) */
  const link = (prefix?: string) =>
    linked ? (
      <LinkPill
        task={task}
        prefix={prefix}
        onOpen={onOpen}
        changing={adding === 'event'}
        onChangingChange={(changing) => setAdding(changing ? 'event' : null)}
      />
    ) : (
      adding === 'event' && (
        <TaskLinkPicker
          task={task}
          open
          onOpenChange={(open) => setAdding(open ? 'event' : null)}
          trigger={
            <EntityPill interactive glyph={Add}>
              Link to event or note
            </EntityPill>
          }
          onPick={(next) => {
            setAdding(null);
            setLink(next);
          }}
        />
      )
    );

  const parentPill = parent ? (
    <ParentPill
      task={task}
      parent={parent}
      readOnly={synced}
      prefix="Subtask of"
      onOpen={onOpen}
      changing={adding === 'parent'}
      onChangingChange={(changing) => setAdding(changing ? 'parent' : null)}
    />
  ) : (
    adding === 'parent' && (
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
    )
  );

  const pullRequest =
    task.pullRequestUrl || adding === 'pull-request' ? (
      <PullRequestPill
        key={task.pullRequestUrl ?? ''}
        task={task}
        readOnly={synced}
        editing={adding === 'pull-request'}
        onEditingChange={(editing) => setAdding(editing ? 'pull-request' : null)}
      />
    ) : null;

  const note = external
    ? detached
      ? 'Edits stay in DevBrain'
      : `Synced ${formatRelative(external.lastSyncedAt).toLowerCase()}`
    : undefined;

  return {
    synced,
    external,
    detached,
    /** when it last synced, as words ("3 min ago") */
    syncedAgo: external ? formatRelative(external.lastSyncedAt) : undefined,
    /** what it links to, for a row's name: "Event", "Note", or "Link" while one is being added */
    linkKind: task.linkedEventId ? 'Event' : task.linkedNoteId ? 'Note' : 'Link',
    status,
    priority: priority || null,
    start: start || null,
    due: due || null,
    dates,
    project: projectPill || null,
    scheduled: scheduledPill || null,
    syncedBadge,
    link,
    hasLink: linked || adding === 'event',
    parent: parentPill || null,
    pullRequest: pullRequest || null,
    note,
    /** whether it has a task note: the pill row ends its links with its pill */
    hasTaskNote: (taskNote.data?.items.length ?? 0) > 0,
    addItems,
    /** what the rail's "+ Add" adds: all that is unset but the priority, the dates and the
     *  project, which keep their rows */
    railAddItems: addItems.filter(
      (item) => !['priority', 'due', 'start', 'project'].includes(item.key),
    ),
    onAdd,
    /**
     * what a row may change beside its value (the rail): each opens that
     * property's picker on its pill, as the page's "…" menu does; left out where there is nothing
     * to change
     */
    change: {
      project: !trashed && !synced && project ? () => setAdding('project') : undefined,
      link: !trashed && linked ? () => setAdding('event') : undefined,
      pullRequest:
        !trashed && !synced && task.pullRequestUrl ? () => setAdding('pull-request') : undefined,
    },
  };
}

/**
 * The button after a value that opens on a click, which changes it (`PropertyField`'s `action`): its
 * glyph in a circle, the rail's. Nothing where the value can't be changed.
 */
export function PropertyChange({
  onChange,
  label,
  icon = Repeat,
}: {
  onChange: (() => void) | undefined;
  /** what it does: "Change project", "Edit pull request" */
  label: string;
  icon?: ComponentProps<typeof IconButton>['icon'];
}) {
  return onChange ? <IconButton size="sm" icon={icon} label={label} onClick={onChange} /> : null;
}

/**
 * The pill row under a task's title (`PropertyRow`), where the page is too narrow for its rail.
 * One row that wraps. First what the task is: its status, then only what is set (priority, the
 * dates as one pill, the project, the time scheduled). Then, on the same line where there is
 * room, what it connects to: where it comes from (the synced badge), the event or note it links to ("Linked
 * to") and its pull request, whose glyph and "repo#123" say what it is, then its task note ("Task
 * note") and what mentions it ("2 mentions"), which the wide page draws under its title. "+ Add" ends
 * the row, for the rest. A subtask's parent is under the title (`TaskParentLine`), not here.
 */
export function TaskProperties(props: TaskPropertiesProps) {
  const pills = useTaskPills(props);
  // whether anything mentions it (its pill reads the same list): if so, the links group is drawn
  const mentioned = (useQuery(mentionsQuery(props.task.id)).data?.length ?? 0) > 0;
  const links = (
    <>
      {pills.syncedBadge}
      {pills.link('Linked to')}
      {pills.pullRequest}
      <TaskNotePill taskId={props.task.id} onOpen={props.onOpen} />
      <ItemMentionsPill targetId={props.task.id} />
    </>
  );
  // no links, no links group
  const hasLinks =
    pills.external !== null ||
    pills.hasLink ||
    pills.pullRequest !== null ||
    pills.hasTaskNote ||
    mentioned;
  return (
    <PropertyRow
      properties={
        <>
          {pills.status}
          {pills.priority}
          {pills.dates}
          {pills.project}
          {pills.scheduled}
        </>
      }
      links={hasLinks ? links : undefined}
      note={pills.note}
      addItems={pills.addItems}
      onAdd={pills.onAdd}
    />
  );
}
