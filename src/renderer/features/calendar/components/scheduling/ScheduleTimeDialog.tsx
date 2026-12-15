import { useMemo, useRef, useState, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Add, ArrowRight, ChevronDown, Close } from '@renderer/components/ui/icons';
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
  Popover,
  PopoverContent,
  PopoverTrigger,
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
import { KeyScope, calendarCommands } from '@renderer/keyboard';
import { LoadError } from '@renderer/shared/components/LoadError';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useCalendarItems } from '../../hooks/use-calendar-items';
import { useFreeTime, type FreeHour } from '../../hooks/use-free-time';
import { useMoveTask } from '../../hooks/use-move-task';
import { usePendingMoves, withPendingMoves } from '../../hooks/use-pending-moves';
import { rangeOptionsOf, stepDate, visibleRange } from '../../lib/range';
import { scheduleItems, shortDay, suggestedInputs, suggestionId } from '../../lib/schedule-time';
import { draftFromSelection, SCHEDULED_MINUTES } from '../create/CreateEventDialog';
import { CalendarHeaderStart } from '../header/CalendarHeader';
import { DayPill, TimePill } from '../pickers';
import styles from './ScheduleTimeDialog.module.css';

export interface ScheduleTimeDialogProps extends ModalProps {
  /** the task time is scheduled for */
  taskId: TaskId;
  /** the week it opens on: the one this day is in; today's when left out */
  day?: Date;
}

/**
 * Schedule time for one task, over whatever page asked (a task's Scheduled pill, its menu's
 * Schedule time…, the calendar card's Schedule): one panel, the week at its full width. Over it a
 * bar: the task and when it's due, then its total (a popover of every time scheduled for it, in
 * any week, and the ways to add time without the grid) and Done. Under the bar the calendar's own
 * header, then the week: the events and other tasks' time (dimmed) to plan around, the day the task
 * is due in the all-day row, and the next free hours as dashed "Add time" items, each a click to
 * take. A click on empty grid schedules an hour and a drag what was dragged; the task's own times
 * are lifted, move and resize, and have a × that unschedules them. Nothing else on the week moves.
 * Done, × and Esc close it: every change was made as it happened.
 */
export function ScheduleTimeDialog({ taskId, day, ...modal }: ScheduleTimeDialogProps) {
  // opened from the keyboard (↵ on the pill, the menu item or Schedule, its focus ring showing):
  // focus starts on the total, so ↵ opens the times with the next free hour ready and ↵ again
  // schedules it. Opened with a pointer, on the task's heading, so nothing shows a ring
  const [fromKeyboard] = useState(() => openedFromKeyboard());
  const total = useRef<HTMLButtonElement>(null);
  const head = useRef<HTMLDivElement>(null);
  return (
    <Dialog {...modal}>
      <DialogContent
        className={styles.dialog}
        aria-label="Schedule time"
        data-testid="schedule-time"
        initialFocus={() => (fromKeyboard ? (total.current ?? true) : head.current)}
      >
        <KeyScope name="dialog">
          <ScheduleTime taskId={taskId} day={day} total={total} head={head} />
        </KeyScope>
      </DialogContent>
    </Dialog>
  );
}

/** Whether what had focus as the dialog opened shows its keyboard focus ring. */
function openedFromKeyboard(): boolean {
  try {
    return document.activeElement?.matches(':focus-visible') ?? false;
  } catch {
    // a browser that can't tell
    return false;
  }
}

function ScheduleTime({
  taskId,
  day,
  total,
  head,
}: {
  taskId: TaskId;
  day?: Date;
  /** the total's button, where focus starts when opened from the keyboard */
  total: RefObject<HTMLButtonElement>;
  /** the task's heading, where it starts otherwise */
  head: RefObject<HTMLDivElement>;
}) {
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
  // the popover of the task's times, from its total
  const [timesOpen, setTimesOpen] = useState(false);
  const firstFree = useRef<HTMLButtonElement>(null);
  const free = useFreeTime();

  const options = settings
    ? rangeOptionsOf(settings, 'week')
    : { firstDay: 1 as const, hideWeekends: false };
  const shown = visibleRange('week', date, options);
  // the events and every task's scheduled time; what is due has no place on a grid of hours
  const { events } = useCalendarItems(calendars, shown, false, true);

  // only the task's own times move (and are saved as `useMoveTask` saves a move on the calendar);
  // each stays where it was let go until the rows read after its save are drawn
  const { pending, track } = usePendingMoves();
  const moveTask = useMoveTask(track);
  const items = useMemo(
    () => [
      ...withPendingMoves(scheduleItems(events, taskId, task), pending),
      // the next free hours, each a click (or ↵) to take
      ...suggestedInputs(free),
    ],
    [events, taskId, task, pending, free],
  );
  const blocks = blocksQuery.data;
  const minutes = (blocks ?? []).reduce(
    (sum, block) => sum + (block.endAt.getTime() - block.startAt.getTime()) / 60_000,
    0,
  );

  const add = (start: Date, end: Date) => {
    ipc.timeBlocks.create
      .mutate({ taskId, startAt: start, endAt: end })
      .catch((error: unknown) => showError(error, 'Couldn’t schedule the time'));
  };
  const schedule = (selection: CalendarViewSelection) => {
    // the all-day row is for what is due, not for time to work
    if (selection.allDay) return;
    const { start, end } = draftFromSelection(selection, SCHEDULED_MINUTES);
    add(start, end);
  };
  // the calendar's keys, in the dialog: T today's week, ← and → the week before and after
  const step = (direction: -1 | 1) =>
    setDate((shownDate) => stepDate('week', shownDate, direction));
  const today = () => setDate(now);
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
    <KeyScope name="calendar" commands={calendarCommands({ today, step })}>
      <div className={styles.bar}>
        <TaskHead
          headRef={head}
          task={task}
          failed={taskQuery.isError}
          onRetry={() => void taskQuery.refetch()}
        />
        <div className={styles.barEnd}>
          <Popover open={timesOpen} onOpenChange={setTimesOpen}>
            <PopoverTrigger
              ref={total}
              render={<Button variant="ghost" trailingIcon={ChevronDown} />}
              data-testid="schedule-time-count"
            >
              {blocks === undefined
                ? 'Scheduled'
                : minutes > 0
                  ? `${durationText(minutes)} scheduled`
                  : 'Nothing scheduled'}
            </PopoverTrigger>
            <PopoverContent
              size="auto"
              align="end"
              aria-label="Scheduled times"
              className={styles.times}
              // the next free hour is ready for ↵; with none, the popup itself
              initialFocus={() => firstFree.current ?? true}
            >
              <ScheduledTimes
                blocks={blocks}
                failed={blocksQuery.isError}
                retrying={blocksQuery.isFetching}
                onRetry={() => void blocksQuery.refetch()}
                current={current}
                onShow={(block) => {
                  setCurrent(block.id);
                  setDate(block.startAt);
                  // its week is under the popover
                  setTimesOpen(false);
                }}
                onUnschedule={(block) => unschedule(block.id)}
              />
              <FreeTime free={free} firstRef={firstFree} onAdd={add} />
            </PopoverContent>
          </Popover>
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
            onStep={step}
            onToday={today}
          />
          <span className={styles.hint}>Click or drag to add time</span>
        </div>
        <div className={styles.grid}>
          <CalendarView
            view="week"
            date={date}
            events={items}
            firstDay={options.firstDay}
            hideWeekends={options.hideWeekends}
            timeFormat={settings?.general.timeFormat}
            selectedEventId={taskId}
            onSelect={schedule}
            onEventChange={move}
            onEventRemove={(event) => unschedule(event.id)}
            removeLabel="Unschedule"
            onSuggestionTake={(event) => {
              const hour = free.find((each) => suggestionId(each.day) === event.id);
              if (hour) add(hour.start, hour.end);
            }}
          />
        </div>
      </div>
    </KeyScope>
  );
}

/** The task, as the bar's title: its status and title, then its key and when it's due. */
function TaskHead({
  headRef,
  task,
  failed,
  onRetry,
}: {
  headRef: RefObject<HTMLDivElement>;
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
    // where focus starts when the dialog opens with a pointer
    <div ref={headRef} className={styles.head} tabIndex={-1}>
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
 * Every time scheduled for the task, soonest first, whatever its week: each a plain row (its day,
 * then its hours). Choosing one shows its week (and shuts the popover over it), and its row keeps
 * the hover; its × unschedules it.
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
  return (
    <section className={styles.section} aria-labelledby="schedule-time-scheduled">
      <h3 className={styles.label} id="schedule-time-scheduled">
        Scheduled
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
          className={styles.time}
          aria-current={block.id === current ? 'true' : undefined}
          data-past={block.endAt < format.now ? '' : undefined}
          data-testid="schedule-time-block"
        >
          <button
            type="button"
            className={styles.rowButton}
            onClick={() => onShow(block)}
            // ⌫ on a focused time unschedules it, as its × does
            onKeyDown={(event) => {
              if (event.key !== 'Backspace' && event.key !== 'Delete') return;
              event.preventDefault();
              onUnschedule(block);
            }}
            aria-keyshortcuts="Backspace"
          >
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

/**
 * Time to add: the next free hour today (it takes ↵: focus starts there as the
 * popover opens) and the first tomorrow, each one click; then "Pick a time…", which
 * opens the day, the start and the end as pills and Add. A day with no hour left offers none.
 */
function FreeTime({
  free,
  firstRef,
  onAdd,
}: {
  /** the free hours offered (`useFreeTime`), as the week draws them too */
  free: readonly FreeHour[];
  firstRef: RefObject<HTMLButtonElement>;
  onAdd: (start: Date, end: Date) => void;
}) {
  const format = useFormat('minute');
  const [picking, setPicking] = useState(false);
  return (
    <section className={styles.section} aria-labelledby="schedule-time-free">
      <h3 className={styles.label} id="schedule-time-free">
        Add time
      </h3>
      {free.map((hour, index) => (
        <div key={hour.day} className={styles.row}>
          <button
            ref={index === 0 ? firstRef : undefined}
            type="button"
            className={styles.rowButton}
            onClick={() => onAdd(hour.start, hour.end)}
            aria-label={`Schedule ${hour.day}, ${format.formatTime(hour.start)} to ${format.formatTime(hour.end)}`}
            data-testid="schedule-time-free"
          >
            <span className={styles.freeDay}>{hour.day === 'today' ? 'Today' : 'Tomorrow'}</span>
            <span className={styles.hoursMuted}>
              {format.formatTime(hour.start)} – {format.formatTime(hour.end)}
            </span>
            <Icon icon={Add} size={14} className={styles.glyph} />
          </button>
        </div>
      ))}
      <div className={styles.row}>
        <button
          type="button"
          className={styles.rowButton}
          aria-expanded={picking}
          onClick={() => setPicking((open) => !open)}
        >
          <span className={styles.rowText}>Pick a time…</span>
          <Icon
            icon={ChevronDown}
            size={14}
            className={styles.glyph}
            data-open={picking ? '' : undefined}
          />
        </button>
      </div>
      {picking && (
        <PickTime
          from={free[0]}
          onAdd={(start, end) => {
            onAdd(start, end);
            setPicking(false);
          }}
        />
      )}
    </section>
  );
}

/**
 * "Pick a time…" open: the day, then the start → the end (the event's pickers), and Add. It
 * starts on the next free hour, else the next whole hour, an hour long; a new start keeps the
 * length, as an event's does.
 */
function PickTime({
  from,
  onAdd,
}: {
  from: FreeHour | undefined;
  onAdd: (start: Date, end: Date) => void;
}) {
  const { now } = useFormat('minute');
  const [time, setTime] = useState(() => {
    if (from) return { start: from.start, end: from.end };
    const start = new Date(now);
    start.setHours(start.getHours() + 1, 0, 0, 0);
    return { start, end: new Date(start.getTime() + SCHEDULED_MINUTES * 60_000) };
  });
  const length = time.end.getTime() - time.start.getTime();
  const startAt = (start: Date) => setTime({ start, end: new Date(start.getTime() + length) });
  return (
    <div className={styles.form} data-testid="schedule-time-pick">
      <DayPill
        withGlyph
        value={time.start}
        onChange={(day) => {
          const start = new Date(day);
          start.setHours(time.start.getHours(), time.start.getMinutes(), 0, 0);
          startAt(start);
        }}
      />
      <span className={styles.formTimes}>
        <TimePill label="Start time" value={time.start} onChange={startAt} />
        <Icon icon={ArrowRight} size={12} className={styles.arrow} />
        <TimePill
          label="End time"
          value={time.end}
          after={time.start}
          onChange={(end) => setTime({ start: time.start, end })}
        />
        <Button size="sm" className={styles.formAdd} onClick={() => onAdd(time.start, time.end)}>
          Add
        </Button>
      </span>
    </div>
  );
}

/** "Tomorrow" after "Due" as "tomorrow"; a date ("Dec 16") as it is, as the calendar card says it */
const dueWords = (text: string) => (/^[A-Z][a-z]{2} \d/.test(text) ? text : text.toLowerCase());
