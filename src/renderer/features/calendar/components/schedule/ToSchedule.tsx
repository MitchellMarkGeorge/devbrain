import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus, type TaskListItem } from '@common/types';
import {
  Calendar,
  ChevronDown,
  Notes,
  OpenIn,
  ParentTask,
  Scheduled,
  Search,
  TodoList,
} from '@renderer/components/ui/icons';
import {
  Button,
  CalendarAgenda,
  CalendarAgendaItem,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Icon,
  Input,
  PRIORITY_LABELS,
  PriorityIcon,
  ProgressRing,
  SwatchDot,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ScrollArea,
  cn,
  SourcePill,
  providerOf,
  useCalendarDragSource,
  useFormat,
} from '@renderer/components';
import { DateTime } from 'luxon';
import { trpc } from '@renderer/ipc';
import { useDebouncedValue } from '@renderer/shared/hooks/use-debounced-value';
import { SEARCH_DEBOUNCE_MS } from '@renderer/features/search/components/SearchDialog';
import { toScheduleGroups, type ToScheduleGrouping, type ToScheduleRow } from '../../lib/planning';
import type { DayRange } from '../../lib/range';
import { useToSchedule } from '../../hooks/use-to-schedule';
import styles from './ToSchedule.module.css';

export interface ToScheduleProps {
  /** the days the grid shows: what is due in them is listed too */
  shown: DayRange;
  /** the grid's span: "the week" or "the day", in the foot's hint */
  view: 'week' | 'day';
  /** a row clicked (or ↵ on it): the task's card, beside the button (the popover closes) */
  onOpenTask: (id: TaskId, anchor: Element) => void;
  /** the label left out (a narrow header): the icon and the count */
  compact?: boolean;
}

/**
 * "To schedule n" (pages.md "Calendar (week)"): a header button whose popover lists every open task
 * waiting for time, by when it's due, with the app's task search (any open task it finds). A row is dragged onto the grid, which gives
 * the task an hour where it's let go (the page's `onDrop`): the popover fades out while the drag is
 * on, so the grid under it takes the row, and comes back after the drop without closing. A click
 * on a row opens the task.
 */
export function ToSchedule({ shown, view, onOpenTask, compact = false }: ToScheduleProps) {
  const { now: today } = useFormat();
  const tasks = useToSchedule(today, shown);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  // how the list is grouped: kept while the page is, as the popover opens and closes
  const [grouping, setGrouping] = useState<ToScheduleGrouping>('due');
  const button = useRef<HTMLButtonElement>(null);
  return (
    <Popover
      open={open}
      // nothing a drag does closes it: it is let go of outside, on the grid
      onOpenChange={(next) => (next || !dragging) && setOpen(next)}
      modal={false}
    >
      <PopoverTrigger
        render={
          <Button
            ref={button}
            icon={TodoList}
            aria-label={compact ? 'To schedule' : undefined}
            data-testid="calendar-to-schedule-button"
          >
            {!compact && 'To schedule'}
            {tasks && <span className={styles.count}>{tasks.length}</span>}
          </Button>
        }
      />
      <PopoverContent
        size="auto"
        align="end"
        className={styles.popover}
        data-dragging={dragging ? '' : undefined}
        aria-label="To schedule"
      >
        <ToScheduleList
          shown={shown}
          view={view}
          grouping={grouping}
          onGroupingChange={setGrouping}
          onDragChange={setDragging}
          onOpenTask={(id) => {
            setOpen(false);
            if (button.current) onOpenTask(id, button.current);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

// a row opens on a click, and on Enter or Space while focused
function activate(open: () => void) {
  return {
    onClick: open,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    },
  };
}

/** The popover's content: the search, the groups, and the foot (the button names it and counts). */
function ToScheduleList({
  shown,
  view,
  grouping,
  onGroupingChange,
  onDragChange,
  onOpenTask,
}: Pick<ToScheduleProps, 'shown' | 'view'> & {
  grouping: ToScheduleGrouping;
  onGroupingChange: (grouping: ToScheduleGrouping) => void;
  onOpenTask: (id: TaskId) => void;
  onDragChange: (dragging: boolean) => void;
}) {
  const { now: today } = useFormat();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const tasks = useToSchedule(today, shown);
  const [query, setQuery] = useState('');
  const searched = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const found = useFoundTasks(searched);
  const list = useRef<HTMLDivElement>(null);
  useCalendarDragSource(list, true, onDragChange);
  // a search lists every open task it finds, waiting or not, by when it's due as the rest
  const listed = searched ? found : tasks;
  const groups = toScheduleGroups(listed ?? [], today, grouping);
  return (
    <>
      <div className={styles.top}>
        <div className={styles.search}>
          <Input
            variant="bare"
            icon={Search}
            placeholder="Search tasks"
            aria-label="Search tasks"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        <GroupingMenu value={grouping} onChange={onGroupingChange} />
      </div>
      {/* the groups scroll in the room left, the scrollbar over them, taking no width */}
      <ScrollArea
        ref={list}
        className={styles.list}
        contentClassName={styles.groups}
        data-testid="calendar-to-schedule"
      >
        {groups.map((group) => (
          <CalendarAgenda
            key={group.key}
            title={group.title}
            count={group.tasks.length}
            tone={group.tone}
          >
            {group.tasks.map((row) => (
              <ToScheduleItem
                key={row.task.id}
                row={row}
                grouping={grouping}
                onOpen={() => onOpenTask(row.task.id)}
              />
            ))}
          </CalendarAgenda>
        ))}
        {listed && groups.length === 0 && (
          <p className={styles.empty}>{searched ? 'No tasks match' : 'Nothing waiting for time'}</p>
        )}
      </ScrollArea>
      <div className={styles.foot}>
        <span className={styles.hint}>
          Drag a task onto {`the ${view}`}, or press Enter on one, to give it a time.
        </span>
        <Button
          variant="ghost"
          size="sm"
          trailingIcon={OpenIn}
          render={<Link to="/app/$workspaceId/tasks" params={{ workspaceId }} />}
          nativeButton={false}
        >
          All tasks
        </Button>
      </div>
    </>
  );
}

/**
 * The open tasks the app's search finds for `query` (title, description and provider key, as ⌘K
 * finds them), best first: any open task, waiting for time or not, since one may want more.
 * Completed and cancelled ones are left out. Undefined while nothing is searched or the first
 * answer is on its way; a new search keeps the last answer drawn until its own arrives.
 */
function useFoundTasks(query: string): TaskListItem[] | undefined {
  const results = useQuery({
    ...trpc.search.search.queryOptions({ query, entityType: ['task'], limit: 50 }),
    enabled: query !== '',
    placeholderData: keepPreviousData,
  }).data;
  if (!query || !results) return undefined;
  return results.flatMap((result) =>
    result.entityType === 'task' &&
    result.entity.status !== TaskStatus.COMPLETED &&
    result.entity.status !== TaskStatus.CANCELLED
      ? [result.entity]
      : [],
  );
}

const GROUPINGS: { value: ToScheduleGrouping; label: string }[] = [
  { value: 'due', label: 'Due date' },
  { value: 'project', label: 'Project' },
  { value: 'priority', label: 'Priority' },
];

/** "Group: Due date ⌄", after the search: by when tasks are due, their project or priority. */
function GroupingMenu({
  value,
  onChange,
}: {
  value: ToScheduleGrouping;
  onChange: (grouping: ToScheduleGrouping) => void;
}) {
  const label = GROUPINGS.find((grouping) => grouping.value === value)?.label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            trailingIcon={ChevronDown}
            aria-label={`Group by: ${label}`}
            className={styles.grouping}
          >
            {label}
          </Button>
        }
      />
      <DropdownMenuContent align="end" width="sm">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as ToScheduleGrouping)}
        >
          {GROUPINGS.map((grouping) => (
            <DropdownMenuRadioItem key={grouping.value} value={grouping.value}>
              {grouping.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A task's compact card: its status, title (two lines at most) and due date, then its key and what
 * tells it apart on one line. Dragged onto the grid, it is scheduled; clicked, its card opens.
 */
function ToScheduleItem({
  row,
  grouping,
  onOpen,
}: {
  row: ToScheduleRow;
  grouping: ToScheduleGrouping;
  onOpen: () => void;
}) {
  const { task, due, tone } = row;
  const { formatTime } = useFormat();
  const key = task.external?.key;
  const provider = task.external && providerOf(task.external);
  return (
    <CalendarAgendaItem
      task={task}
      due={due}
      detailKind={tone}
      pill={
        key &&
        provider && (
          <SourcePill provider={provider} size="sm">
            {key}
          </SourcePill>
        )
      }
      meta={metaOf(task, grouping, formatTime)}
      card
      dragId={task.id}
      {...activate(onOpen)}
    />
  );
}

// how many parts the second line shows
const META_PARTS = 2;

/**
 * What tells a task apart, on its row's second line: the first two it has of its project (unless
 * grouped by it), a high priority (unless grouped by it), its parent, its subtasks done, the
 * meeting or note it's for, and time already scheduled for it. Two at most, so the line cuts one
 * part at the card's end rather than squeezing every part to "…". Null when it has none of them.
 */
function metaOf(
  task: TaskListItem,
  grouping: ToScheduleGrouping,
  formatTime: (date: Date) => string,
): ReactNode {
  const parts = [
    grouping !== 'project' && task.project && (
      <span key="project" className={cn(styles.metaPart, styles.metaKeep)}>
        <SwatchDot color={task.project.color ?? 'blue'} />
        <span className={styles.metaText}>{task.project.title}</span>
      </span>
    ),
    grouping !== 'priority' && task.priority === TaskPriority.HIGH && (
      <span key="priority" className={styles.metaPart}>
        <PriorityIcon priority={task.priority} size={12} />
        {PRIORITY_LABELS[task.priority]}
      </span>
    ),
    task.parentTask && (
      <span key="parent" className={styles.metaPart}>
        <Icon icon={ParentTask} size={12} />
        <span className={styles.metaText}>{task.parentTask.title}</span>
      </span>
    ),
    task.subtaskProgress && (
      <span key="subtasks" className={styles.metaPart}>
        <ProgressRing
          value={task.subtaskProgress.completed}
          total={task.subtaskProgress.total}
          size={12}
        />
        {task.subtaskProgress.completed}/{task.subtaskProgress.total}
      </span>
    ),
    task.link && (
      <span key="link" className={styles.metaPart}>
        <Icon icon={task.link.type === 'event' ? Calendar : Notes} size={12} />
        <span className={styles.metaText}>{task.link.title}</span>
      </span>
    ),
    task.scheduled && (
      <span key="scheduled" className={styles.metaPart}>
        <Icon icon={Scheduled} size={12} />
        {DateTime.fromJSDate(task.scheduled.startAt).toFormat('ccc')}{' '}
        {formatTime(task.scheduled.startAt)}
        {task.scheduled.more > 0 && ` +${task.scheduled.more}`}
      </span>
    ),
  ]
    .filter(Boolean)
    .slice(0, META_PARTS);
  return parts.length > 0 ? <>{parts}</> : null;
}
