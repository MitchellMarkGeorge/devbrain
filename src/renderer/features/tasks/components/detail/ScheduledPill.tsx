import { useState, type ComponentProps } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Scheduled, Add, CalendarDate, Close } from '@renderer/components/ui/icons';
import type { TaskId, TimeBlockId } from '@common/ids';
import type { Task, TimeBlock } from '@common/types';
import {
  Button,
  EntityPill,
  Icon,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useFormat,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { TimePill } from '@renderer/features/calendar/components/pickers';
import { dayText } from '@renderer/features/calendar/hooks/use-event-actions';
import { useFreeTime } from '@renderer/features/calendar/hooks/use-free-time';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useScheduleTime } from '../../hooks/use-schedule-time';
import styles from './ScheduledPill.module.css';

export interface ScheduledPillProps {
  /** the task, as `tasks.get` returns it */
  task: Pick<Task, 'id'>;
  /**
   * the time the task's sheet was opened at, on the calendar: the pill names it alone, and its
   * list holds that time only (the task's others are on the calendar beside it, and in Schedule
   * time's dialog). `onUnschedule` removes it in place of the row's own removal, as the sheet
   * closes with it.
   */
  selected?: { id: TimeBlockId; onUnschedule: () => void };
  /**
   * nothing while no time is scheduled, in place of "Schedule time": a task page's pills, whose
   * "+ Add" offers it
   */
  hideUnscheduled?: boolean;
  /**
   * names the time without its weekday ("Dec 18, 11:00 AM"): a task page's rail, whose value
   * column is narrow
   */
  short?: boolean;
  /** its glyph: the calendar-clock by default; a clock where a date's calendar is beside it */
  glyph?: ComponentProps<typeof EntityPill>['glyph'];
}

/**
 * The time put on the calendar for a task, among its properties, the same wherever the task is
 * shown: one pill. With none it says "Schedule time" and opens the dialog that schedules time for
 * this task (`ScheduleTimeDialog`). With some it names the next stretch ("Fri, Nov 27, 11:00 AM",
 * then "+2" for the others) and opens the list of them all (`ScheduledTimes`); in a sheet opened
 * at one of them (`selected`), it names that time and lists it alone. There for a synced task too:
 * the time is DevBrain's own.
 */
export function ScheduledPill({
  task,
  selected,
  hideUnscheduled = false,
  short = false,
  glyph = Scheduled,
}: ScheduledPillProps) {
  const { now } = useFormat('minute');
  const scheduleTime = useScheduleTime();
  const query = useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId: task.id }));
  const blocks = [...(query.data ?? [])].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const named = blocks.find((block) => block.id === selected?.id) ?? nextScheduled(blocks, now);
  if (!named) {
    if (hideUnscheduled) return null;
    return (
      <EntityPill
        interactive
        glyph={glyph}
        data-testid="task-scheduled"
        onClick={() => scheduleTime(task.id)}
      >
        Schedule time
      </EntityPill>
    );
  }
  return (
    <ScheduledTimes
      taskId={task.id}
      blocks={blocks}
      named={named}
      selected={selected}
      short={short}
      glyph={glyph}
    />
  );
}

/**
 * The pill of a task with time, and the list of its times it opens. Its own component, so the
 * list's being open goes with the task's last time: the next first time finds it shut.
 */
function ScheduledTimes({
  taskId,
  blocks,
  named,
  selected,
  short,
  glyph,
}: {
  glyph: ScheduledPillProps['glyph'];
  taskId: TaskId;
  blocks: readonly TimeBlock[];
  /** the time the pill names */
  named: TimeBlock;
  selected?: ScheduledPillProps['selected'];
  short: boolean;
}) {
  const { formatTime, formatDate } = useFormat('minute');
  const scheduleTime = useScheduleTime();
  const openEntity = useOpenEntity();
  const [open, setOpen] = useState(false);
  // a sheet opened at a time is about that time: the pill and its list leave the others out
  const atTime = named.id === selected?.id;
  const shown = atTime ? [named] : blocks;
  const more = shown.length - 1;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <EntityPill
            interactive
            glyph={glyph}
            // kept whole when the rail's narrow column cuts the time
            suffix={more > 0 ? `+${more}` : undefined}
            data-testid="task-scheduled"
          />
        }
      >
        {short ? formatDate(named.startAt) : dayText(named.startAt)}, {formatTime(named.startAt)}
      </PopoverTrigger>
      <PopoverContent
        size="auto"
        initialFocus={false}
        aria-label="Scheduled times"
        data-testid="scheduled-times"
      >
        <div className={styles.list}>
          {shown.map((block) => (
            <ScheduledRow
              key={block.id}
              block={block}
              onUnschedule={block.id === selected?.id ? selected.onUnschedule : undefined}
            />
          ))}
        </div>
        {/* more time for the task: offered where its times are all listed */}
        {!atTime && <FreeHours taskId={taskId} />}
        <div className={styles.divider} />
        <div className={styles.footer}>
          <Button
            size="sm"
            variant="ghost"
            icon={CalendarDate}
            onClick={() => {
              setOpen(false);
              scheduleTime(taskId, named.startAt);
            }}
          >
            Pick on the week…
          </Button>
          {/* on the calendar already, there is nowhere to go */}
          {!selected && (
            <Button
              size="sm"
              variant="ghost"
              className={styles.end}
              onClick={() => openEntity({ id: named.id, startAt: named.startAt })}
            >
              Show on calendar
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The free hours Schedule time offers (the next one today, the first tomorrow), under the task's
 * times: one click schedules it, and the list stays open with it added.
 */
function FreeHours({ taskId }: { taskId: TaskId }) {
  const { formatTime } = useFormat('minute');
  const free = useFreeTime();
  const showError = useMutationErrorToast('Couldn’t schedule the time');
  if (free.length === 0) return null;
  return (
    <div className={styles.free}>
      <div className={styles.divider} />
      {free.map((hour) => (
        <button
          key={hour.day}
          type="button"
          className={styles.freeRow}
          onClick={() =>
            void ipc.timeBlocks.create
              .mutate({ taskId, startAt: hour.start, endAt: hour.end })
              .catch(showError)
          }
          data-testid="scheduled-free"
        >
          <Icon icon={Add} />
          <span className={styles.freeDay}>{hour.day === 'today' ? 'Today' : 'Tomorrow'}</span>
          <span className={styles.freeHours}>
            {formatTime(hour.start)} – {formatTime(hour.end)}
          </span>
        </button>
      ))}
    </div>
  );
}

/** The stretch coming (or running) soonest, else the latest one that has passed; none with none. */
export function nextScheduled(blocks: readonly TimeBlock[], now: Date): TimeBlock | undefined {
  const byStart = [...blocks].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  return byStart.find((block) => block.endAt > now) ?? byStart.at(-1);
}

/**
 * One of a task's scheduled times: its day, its start and end, each changed in place, and its
 * removal. Its day is not changed here: a time is moved to another day on the calendar.
 */
function ScheduledRow({ block, onUnschedule }: { block: TimeBlock; onUnschedule?: () => void }) {
  const showChangeError = useMutationErrorToast('Couldn’t change the time');
  const showRemoveError = useMutationErrorToast('Couldn’t unschedule the time');
  const save = (startAt: Date, endAt: Date) =>
    // core refuses an end that is not after the start
    ipc.timeBlocks.update.mutate({ id: block.id, startAt, endAt }).catch(showChangeError);
  const length = block.endAt.getTime() - block.startAt.getTime();
  return (
    <div className={styles.row} data-testid="scheduled-time">
      <span className={styles.dayName}>{dayText(block.startAt)}</span>
      {/* a new start keeps the length, as an event's does */}
      <TimePill
        label="Start time"
        value={block.startAt}
        onChange={(start) => save(start, new Date(start.getTime() + length))}
      />
      <Icon icon={ArrowRight} size={12} className={styles.arrow} />
      <TimePill
        label="End time"
        value={block.endAt}
        after={block.startAt}
        onChange={(end) => save(block.startAt, end)}
      />
      <IconButton
        size="sm"
        tone="muted"
        icon={Close}
        label="Unschedule"
        className={styles.remove}
        onClick={() => {
          if (onUnschedule) onUnschedule();
          else ipc.timeBlocks.delete.mutate({ id: block.id }).catch(showRemoveError);
        }}
      />
    </div>
  );
}
