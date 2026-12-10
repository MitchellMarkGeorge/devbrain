import { useRef, useState, type KeyboardEvent } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import type { TaskId } from '@common/ids';
import { OpenIn, Search, TodoList } from '@renderer/components/ui/icons';
import {
  Button,
  CalendarAgenda,
  CalendarAgendaItem,
  Input,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  SourcePill,
  providerOf,
  useCalendarDragSource,
  useFormat,
} from '@renderer/components';
import { matchingTasks, toScheduleGroups } from '../../lib/planning';
import type { DayRange } from '../../lib/range';
import { useToSchedule } from '../../hooks/use-to-schedule';
import styles from './ToSchedule.module.css';

export interface ToScheduleProps {
  /** the days the grid shows: what is due in them is listed too */
  shown: DayRange;
  /** the grid's span: "the week" or "the day", in the foot's hint */
  view: 'week' | 'day';
  /** a row clicked (or ↵ on it): the task's sheet */
  onOpenTask: (id: TaskId) => void;
  /** the label left out (a narrow header): the icon and the count */
  compact?: boolean;
}

/**
 * "To schedule n" (Proposals/Quiet/Calendar): a header button whose popover lists every open task
 * waiting for time, by when it's due, with a search. A row is dragged onto the grid, which gives
 * the task an hour where it's let go (the page's `onDrop`): the popover fades out while the drag is
 * on, so the grid under it takes the row, and comes back after the drop without closing. A click
 * on a row opens the task.
 */
export function ToSchedule({ shown, view, onOpenTask, compact = false }: ToScheduleProps) {
  const { now: today } = useFormat();
  const tasks = useToSchedule(today, shown);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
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
          onDragChange={setDragging}
          onOpenTask={(id) => {
            setOpen(false);
            onOpenTask(id);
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

/** The popover's content: its title and count, the search, the groups, and the foot. */
function ToScheduleList({
  shown,
  view,
  onDragChange,
  onOpenTask,
}: Pick<ToScheduleProps, 'shown' | 'view' | 'onOpenTask'> & {
  onDragChange: (dragging: boolean) => void;
}) {
  const { now: today } = useFormat();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const tasks = useToSchedule(today, shown);
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useCalendarDragSource(list, true, onDragChange);
  const groups = toScheduleGroups(matchingTasks(tasks ?? [], query), today);
  return (
    <>
      <PopoverTitle className={styles.title}>
        To schedule
        {tasks && <span className={styles.count}>{tasks.length}</span>}
      </PopoverTitle>
      <Input
        variant="bare"
        icon={Search}
        placeholder="Search tasks"
        aria-label="Search tasks"
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      <div ref={list} className={styles.list} data-testid="calendar-to-schedule">
        {groups.map((group) => (
          <CalendarAgenda
            key={group.title}
            title={group.title}
            count={group.tasks.length}
            tone={group.title === 'Overdue' ? 'overdue' : undefined}
          >
            {group.tasks.map(({ task, due }) => {
              const key = task.external?.key;
              const provider = task.external && providerOf(task.external);
              return (
                <CalendarAgendaItem
                  key={task.id}
                  task={task}
                  due={due}
                  detailKind={group.title === 'Overdue' ? 'overdue' : undefined}
                  pill={
                    key &&
                    provider && (
                      <SourcePill provider={provider} size="sm">
                        {key}
                      </SourcePill>
                    )
                  }
                  dragId={task.id}
                  {...activate(() => onOpenTask(task.id))}
                />
              );
            })}
          </CalendarAgenda>
        ))}
        {tasks && groups.length === 0 && (
          <p className={styles.empty}>
            {query.trim() ? 'No tasks match' : 'Nothing waiting for time'}
          </p>
        )}
      </div>
      <div className={styles.foot}>
        <span className={styles.hint}>Drag a task onto {`the ${view}`} to give it a time.</span>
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
