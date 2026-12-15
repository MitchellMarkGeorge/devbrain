import { useMemo, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Close, Scheduled } from '@renderer/components/ui/icons';
import type { TaskId, TimeBlockId } from '@common/ids';
import type { Task, TimeBlock } from '@common/types';
import {
  Button,
  CalendarView,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  Icon,
  IconButton,
  SourcePill,
  StatusIcon,
  durationText,
  providerOf,
  useFormat,
  type CalendarViewChange,
  type CalendarViewSelection,
} from '@renderer/components';
import type { ModalProps } from '@renderer/app/modals';
import { ipc, trpc } from '@renderer/ipc';
import { KeyScope } from '@renderer/keyboard';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useCalendarItems } from '../../hooks/use-calendar-items';
import { useMoveTask } from '../../hooks/use-move-task';
import { usePendingMoves, withPendingMoves } from '../../hooks/use-pending-moves';
import { rangeOptionsOf, stepDate, visibleRange } from '../../lib/range';
import { scheduleItems, shortDay } from '../../lib/schedule-time';
import { draftFromSelection, SCHEDULED_MINUTES } from '../create/CreateEventDialog';
import { CalendarHeaderStart } from '../header/CalendarHeader';
import styles from './ScheduleTimeDialog.module.css';

export interface ScheduleTimeDialogProps extends ModalProps {
  /** the task time is scheduled for */
  taskId: TaskId;
  /** the week it opens on: the one this day is in; today's when left out */
  day?: Date;
}

/**
 * Schedule time for one task, over whatever page asked (a task's Scheduled pill, its menu's
 * Schedule time…, the calendar card's Schedule): the app's frame in small. On the canvas, the
 * task's column: the task, every time scheduled for it (in any week) as the sidebar's current chip,
 * and Done. On a lifted panel, the week under the calendar's own header, with the events and other
 * tasks' time (dimmed) to plan around and the day the task is due in the all-day row. A click on
 * empty grid schedules an hour and a drag what was dragged; the task's own times are lifted, move
 * and resize, and have a × that unschedules them. Nothing else on the week moves. Done, × and Esc
 * close it: every change was made as it happened.
 */
export function ScheduleTimeDialog({ taskId, day, ...modal }: ScheduleTimeDialogProps) {
  return (
    <Dialog {...modal}>
      <DialogContent
        className={styles.dialog}
        aria-label="Schedule time"
        data-testid="schedule-time"
      >
        <KeyScope name="dialog">
          <ScheduleTime taskId={taskId} day={day} />
        </KeyScope>
      </DialogContent>
    </Dialog>
  );
}

/** Under this window width the dialog (the window less 32px) is under 1,000px: Monday to Friday. */
const WORK_WEEK_BELOW = 1032;

function ScheduleTime({ taskId, day }: { taskId: TaskId; day?: Date }) {
  const { now } = useFormat('minute');
  const showError = useMutationErrorToast();
  const settings = useQuery(trpc.settings.get.queryOptions()).data;
  const calendars = useQuery(trpc.calendars.list.queryOptions()).data ?? [];
  const taskQuery = useQuery(trpc.tasks.get.queryOptions({ id: taskId }));
  const blocksQuery = useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId }));
  const task = taskQuery.data;
  const [date, setDate] = useState(day ?? now);
  // the time whose row was chosen last: its week is shown
  const [current, setCurrent] = useState<TimeBlockId | null>(null);
  const narrow = useNarrowWindow();

  const options = settings
    ? rangeOptionsOf(settings, 'week')
    : { firstDay: 1 as const, hideWeekends: false };
  const hideWeekends = options.hideWeekends || narrow;
  const shown = visibleRange('week', date, { ...options, hideWeekends });
  // the events and every task's scheduled time; what is due has no place on a grid of hours
  const { events } = useCalendarItems(calendars, shown, false, true);

  // only the task's own times move (and are saved as `useMoveTask` saves a move on the calendar);
  // each stays where it was let go until the rows read after its save are drawn
  const { pending, track } = usePendingMoves();
  const moveTask = useMoveTask(track);
  const items = useMemo(
    () => withPendingMoves(scheduleItems(events, taskId, task), pending),
    [events, taskId, task, pending],
  );

  const schedule = (selection: CalendarViewSelection) => {
    // the all-day row is for what is due, not for time to work
    if (selection.allDay) return;
    const { start, end } = draftFromSelection(selection, SCHEDULED_MINUTES);
    ipc.timeBlocks.create
      .mutate({ taskId, startAt: start, endAt: end })
      .catch((error: unknown) => showError(error, 'Couldn’t schedule the time'));
  };
  const unschedule = (id: string) => {
    ipc.timeBlocks.delete
      .mutate({ id: id as TimeBlockId })
      .catch((error: unknown) => showError(error, 'Couldn’t unschedule the time'));
  };
  const move = (change: CalendarViewChange) => {
    // the grid lets only the task's times move; anything else goes back where it was
    if (change.event.props.selectionId !== taskId) return change.revert();
    void moveTask(change);
  };

  return (
    <>
      <div className={styles.side}>
        <TaskHead task={task} failed={taskQuery.isError} onRetry={() => void taskQuery.refetch()} />
        <ScheduledTimes
          blocks={blocksQuery.data}
          failed={blocksQuery.isError}
          retrying={blocksQuery.isFetching}
          onRetry={() => void blocksQuery.refetch()}
          current={current}
          onShow={(block) => {
            setCurrent(block.id);
            setDate(block.startAt);
          }}
          onUnschedule={(block) => unschedule(block.id)}
        />
        <div className={styles.foot}>
          <DialogClose render={<Button variant="primary" />}>Done</DialogClose>
        </div>
      </div>

      <div className={styles.week}>
        <div className={styles.nav}>
          <CalendarHeaderStart
            date={date}
            view="week"
            shown={shown}
            firstDay={options.firstDay}
            onDateChange={setDate}
            onStep={(direction) => setDate(stepDate('week', date, direction))}
            onToday={() => setDate(now)}
          />
          <span className={styles.hint}>Click or drag to add time</span>
        </div>
        <div className={styles.grid}>
          <CalendarView
            view="week"
            date={date}
            events={items}
            firstDay={options.firstDay}
            hideWeekends={hideWeekends}
            timeFormat={settings?.general.timeFormat}
            selectedEventId={taskId}
            onSelect={schedule}
            onEventChange={move}
            onEventRemove={(event) => unschedule(event.id)}
            removeLabel="Unschedule"
          />
        </div>
      </div>
    </>
  );
}

/** The task, as the column's title: its status and title, then its key and when it's due. */
function TaskHead({
  task,
  failed,
  onRetry,
}: {
  task: Task | undefined;
  failed: boolean;
  onRetry: () => void;
}) {
  const { formatDue } = useFormat();
  if (failed && !task) {
    return <LoadError title="Couldn’t load the task" onRetry={onRetry} placement="inline" />;
  }
  const provider = task?.external && providerOf(task.external);
  return (
    <div className={styles.head}>
      <span className={styles.eyebrow}>Schedule time</span>
      {/* a heading, not the dialog's title: the dialog is named "Schedule time" */}
      <h2 className={styles.task}>
        {task && <StatusIcon status={task.status} size={14} />}
        <span className={styles.taskTitle} data-testid="schedule-time-task">
          {task ? task.title || 'Untitled' : ''}
        </span>
      </h2>
      <DialogDescription render={<div className={styles.taskMeta} />}>
        {task?.external?.key && provider && (
          <SourcePill provider={provider} size="sm">
            {task.external.key}
          </SourcePill>
        )}
        {task?.dueDate && <span>Due {dueWords(formatDue(task.dueDate))}</span>}
      </DialogDescription>
    </div>
  );
}

/**
 * Every time scheduled for the task, soonest first, whatever its week: each the sidebar's current
 * chip (its day, then its hours), as it's lifted on the week. Choosing one shows its week; its ×
 * unschedules it. The label totals the time.
 */
function ScheduledTimes({
  blocks,
  failed,
  retrying,
  onRetry,
  current,
  onShow,
  onUnschedule,
}: {
  blocks: readonly TimeBlock[] | undefined;
  failed: boolean;
  retrying: boolean;
  onRetry: () => void;
  current: TimeBlockId | null;
  onShow: (block: TimeBlock) => void;
  onUnschedule: (block: TimeBlock) => void;
}) {
  const format = useFormat('minute');
  const sorted = [...(blocks ?? [])].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const total = sorted.reduce(
    (sum, block) => sum + (block.endAt.getTime() - block.startAt.getTime()) / 60_000,
    0,
  );
  return (
    <section className={styles.section} aria-labelledby="schedule-time-scheduled">
      <h3 className={styles.label} id="schedule-time-scheduled">
        Scheduled
        <span className={styles.labelCount} data-testid="schedule-time-count">
          {blocks === undefined ? '' : total > 0 ? durationText(total) : ''}
        </span>
      </h3>
      {failed && blocks === undefined && (
        <LoadError
          title="Couldn’t load the times"
          onRetry={onRetry}
          retrying={retrying}
          placement="inline"
        />
      )}
      {blocks !== undefined && sorted.length === 0 && (
        <div className={styles.empty}>Nothing scheduled yet</div>
      )}
      {sorted.map((block) => (
        <div
          key={block.id}
          className={styles.chip}
          aria-current={block.id === current ? 'true' : undefined}
          data-past={block.endAt < format.now ? '' : undefined}
          data-testid="schedule-time-block"
        >
          <button type="button" className={styles.chipButton} onClick={() => onShow(block)}>
            <Icon icon={Scheduled} size={14} className={styles.glyph} />
            <span className={styles.day}>{shortDay(block.startAt, format.now)}</span>
            <span className={styles.hours}>
              {format.formatTime(block.startAt)} – {format.formatTime(block.endAt)}
            </span>
          </button>
          <IconButton
            size="sm"
            tone="muted"
            icon={Close}
            label="Unschedule"
            className={styles.remove}
            onClick={() => onUnschedule(block)}
          />
        </div>
      ))}
    </section>
  );
}

/** "Tomorrow" after "Due" as "tomorrow"; a date ("Dec 16") as it is, as the calendar card says it */
const dueWords = (text: string) => (/^[A-Z][a-z]{2} \d/.test(text) ? text : text.toLowerCase());

/** Whether the window is too narrow for the week's seven days in the dialog. */
function useNarrowWindow(): boolean {
  return useSyncExternalStore(subscribeNarrow, isNarrow, () => false);
}
const NARROW_QUERY = `(max-width: ${WORK_WEEK_BELOW - 1}px)`;
function isNarrow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches;
}
function subscribeNarrow(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
