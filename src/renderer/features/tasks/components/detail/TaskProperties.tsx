import { type ComponentProps, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calendar, Add, Projects, Repeat, Time } from '@renderer/components/ui/icons';
import {
  LinkState,
  TaskPriority,
  type DateString,
  type TaskListItem,
  type TaskSummary,
} from '@common/types';
import {
  EntityPill,
  IconButton,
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
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { PriorityPill, ProjectPill, StatusPill } from '../menus/pickers';
import { TaskDatesPopover } from './TaskDatesPicker';
import { isSynced } from '../../api/queries';
import { TaskLinkPicker, TaskParentPicker } from './TaskLinkPicker';
import { usePickerCandidates } from '../../hooks/use-picker-candidates';
import type { TaskActions } from '../../hooks/use-task-actions';
import { ScheduledPill } from './ScheduledPill';
import { useScheduleTime } from '../../hooks/use-schedule-time';
import { useAddTaskNote } from '../../hooks/use-add-task-note';
import { taskNoteQuery } from '../../api/queries';
import { TaskNotePill } from './TaskNotePill';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import { mentionsQuery } from '@renderer/shared/api/mentions';
import { useMakeSubtask, useSetTaskLink } from '../../hooks/use-task-link';
import { LinkPill } from './LinkPill';
import { ParentPill } from './ParentPill';
import { PullRequestPill } from './PullRequestPill';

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
  const api = useWorkspaceApi();
  const { trpc } = api;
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
  const taskNote = useQuery(taskNoteQuery(api, task.id));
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
  const api = useWorkspaceApi();
  const pills = useTaskPills(props);
  // whether anything mentions it (its pill reads the same list): if so, the links group is drawn
  const mentioned = (useQuery(mentionsQuery(api, props.task.id)).data?.length ?? 0) > 0;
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
