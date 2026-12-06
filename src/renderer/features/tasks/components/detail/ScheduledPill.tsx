import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { ArrowRight, CalendarClock, CalendarDays, CalendarSync, Plus, X } from 'lucide-react';
import type { TaskId, TimeBlockId } from '@common/ids';
import type { Task, TimeBlock } from '@common/types';
import {
  Button,
  Calendar,
  DatePicker,
  EntityPill,
  Icon,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useFormat,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { draftForDay } from '@renderer/features/calendar/components/create/CreateEventDialog';
import { TimePill } from '@renderer/features/calendar/components/pickers';
import { dayText } from '@renderer/features/calendar/hooks/use-event-actions';
import { onDay } from '@renderer/features/calendar/lib/planning';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useScheduleTime } from '../../hooks/use-schedule-time';
import styles from './ScheduledPill.module.css';

/** The length of the time Add time puts on a day, in minutes. */
const ADDED_MINUTES = 60;

export interface ScheduledPillProps {
  /** the task, as `tasks.get` returns it */
  task: Pick<Task, 'id'>;
  /**
   * the time the task's sheet was opened at, on the calendar: the pill names it, its picker opens
   * on its day with its row marked. `onUnschedule` removes it in place of the row's own removal,
   * as the sheet closes with it.
   */
  selected?: { id: TimeBlockId; onUnschedule: () => void };
}

/**
 * The time put on the calendar for a task, among its properties, the same wherever the task is
 * shown: one pill. With none it says "Schedule time" and opens the dialog that schedules time for
 * this task (`ScheduleTimeDialog`). With some it names the next stretch ("Fri, Nov 27, 11:00 AM",
 * then "+2" for the others) and opens a picker of them all (`ScheduledPicker`). There for a synced
 * task too: the time is DevBrain's own.
 */
export function ScheduledPill({ task, selected }: ScheduledPillProps) {
  const { now, formatTime } = useFormat('minute');
  const scheduleTime = useScheduleTime();
  const query = useQuery(trpc.timeBlocks.listForTask.queryOptions({ taskId: task.id }));
  const blocks = [...(query.data ?? [])].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const named = blocks.find((block) => block.id === selected?.id) ?? nextScheduled(blocks, now);
  if (!named) {
    return (
      <EntityPill
        interactive
        glyph={CalendarClock}
        data-testid="task-scheduled"
        onClick={() => scheduleTime(task.id)}
      >
        Schedule time
      </EntityPill>
    );
  }
  const more = blocks.length - 1;
  return (
    <Popover>
      <PopoverTrigger
        render={<EntityPill interactive glyph={CalendarClock} data-testid="task-scheduled" />}
      >
        {dayText(named.startAt)}, {formatTime(named.startAt)}
        {more > 0 && <span className={styles.more}>+{more}</span>}
      </PopoverTrigger>
      <PopoverContent size="auto" initialFocus={false} data-testid="scheduled-times">
        <ScheduledPicker taskId={task.id} blocks={blocks} first={named} selected={selected} />
      </PopoverContent>
    </Popover>
  );
}

/** The stretch coming (or running) soonest, else the latest one that has passed; none with none. */
export function nextScheduled(blocks: readonly TimeBlock[], now: Date): TimeBlock | undefined {
  const byStart = [...blocks].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  return byStart.find((block) => block.endAt > now) ?? byStart.at(-1);
}

const sameDay = (a: Date, b: Date) => DateTime.fromJSDate(a).hasSame(DateTime.fromJSDate(b), 'day');

/**
 * A task's scheduled time as a date picker: the month, a dot under each day with time on it, then
 * the day chosen: its times, each a row of its start and end changed in place, a way to another
 * day and its removal, and Add time, which puts an hour on that day. It opens on the day of `first`.
 */
function ScheduledPicker({
  taskId,
  blocks,
  first,
  selected,
}: {
  taskId: TaskId;
  blocks: readonly TimeBlock[];
  first: TimeBlock;
  selected?: ScheduledPillProps['selected'];
}) {
  const { now } = useFormat('minute');
  const openEntity = useOpenEntity();
  const [day, setDay] = useState(first.startAt);
  const [month, setMonth] = useState(first.startAt);
  const showAddError = useMutationErrorToast('Couldn’t schedule the time');
  const times = blocks.filter((block) => sameDay(block.startAt, day));
  const show = (next: Date) => {
    setDay(next);
    setMonth(next);
  };
  // an hour after the day's last time, else where a new event would start on that day
  const add = () => {
    const last = times.at(-1);
    const start = last ? last.endAt : draftForDay(day, now, ADDED_MINUTES).start;
    ipc.timeBlocks.create
      .mutate({ taskId, startAt: start, endAt: new Date(start.getTime() + ADDED_MINUTES * 60_000) })
      .catch(showAddError);
  };
  return (
    <div className={styles.picker}>
      <div className={styles.month}>
        <Calendar
          variant="picker"
          mode="single"
          required
          today={now}
          month={month}
          onMonthChange={setMonth}
          selected={day}
          onSelect={(next) => next && setDay(next)}
          marked={blocks.map((block) => block.startAt)}
        />
      </div>
      <div className={styles.day}>
        <div className={styles.dayHead}>
          <span className={styles.dayName} data-testid="scheduled-day">
            {dayText(day)}
          </span>
          <Button size="xs" variant="ghost" icon={Plus} onClick={add}>
            Add time
          </Button>
        </div>
        {times.length === 0 ? (
          <span className={styles.none}>Nothing scheduled</span>
        ) : (
          times.map((block) => (
            <ScheduledRow
              key={block.id}
              block={block}
              current={block.id === selected?.id}
              onMoved={show}
              onUnschedule={block.id === selected?.id ? selected.onUnschedule : undefined}
            />
          ))
        )}
      </div>
      {/* on the calendar already, there is nowhere to go */}
      {!selected && times.length > 0 && (
        <div className={styles.footer}>
          <Button
            size="xs"
            variant="ghost"
            icon={CalendarDays}
            onClick={() => openEntity({ id: times[0].id, startAt: times[0].startAt })}
          >
            Show on calendar
          </Button>
        </div>
      )}
    </div>
  );
}

/** One stretch of the day chosen: its start and end, a way to another day, and its removal. */
function ScheduledRow({
  block,
  current,
  onMoved,
  onUnschedule,
}: {
  block: TimeBlock;
  /** the time the sheet was opened at */
  current: boolean;
  /** moved to another day, which the picker then shows */
  onMoved: (day: Date) => void;
  onUnschedule?: () => void;
}) {
  const { now } = useFormat();
  const [moving, setMoving] = useState(false);
  const showChangeError = useMutationErrorToast('Couldn’t change the time');
  const showRemoveError = useMutationErrorToast('Couldn’t unschedule the time');
  const save = (startAt: Date, endAt: Date) =>
    // core refuses an end that is not after the start
    ipc.timeBlocks.update.mutate({ id: block.id, startAt, endAt }).catch(showChangeError);
  const length = block.endAt.getTime() - block.startAt.getTime();
  return (
    <div
      className={styles.row}
      aria-current={current ? 'true' : undefined}
      data-testid="scheduled-time"
    >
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
      <span className={styles.rowEnd}>
        <Popover open={moving} onOpenChange={setMoving}>
          <PopoverTrigger
            render={
              <IconButton size="xs" tone="muted" icon={CalendarSync} label="Move to another day" />
            }
          />
          <PopoverContent size="auto" align="end">
            <DatePicker
              value={block.startAt}
              today={now}
              defaultMonth={block.startAt}
              onChange={(next) => {
                setMoving(false);
                if (!next) return;
                const moved = onDay(next, block.startAt, block.endAt);
                void save(moved.start, moved.end);
                onMoved(moved.start);
              }}
            />
          </PopoverContent>
        </Popover>
        <IconButton
          size="xs"
          tone="muted"
          icon={X}
          label="Unschedule"
          onClick={() => {
            if (onUnschedule) onUnschedule();
            else ipc.timeBlocks.delete.mutate({ id: block.id }).catch(showRemoveError);
          }}
        />
      </span>
    </div>
  );
}
