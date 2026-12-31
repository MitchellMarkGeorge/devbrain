import { useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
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
  SourcePill,
  StatusIcon,
  durationText,
  providerOf,
  useFormat,
  type CalendarViewChange,
  type CalendarViewSelection,
} from '@renderer/components';
import type { ModalProps } from '@renderer/app/modals';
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
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { trpc as appTrpc } from '@renderer/ipc';

export interface ScheduleTimeDialogProps extends ModalProps {
  /** the task time is scheduled for */
  taskId: TaskId;
  /** the week it opens on: the one this day is in; today's when left out */
  day?: Date;
}

/**
 * Schedule time for one task, over whatever page asked (a task's Scheduled pill, its menu's
 * Schedule time…, the calendar card's Schedule): one surface in two parts. On the canvas, the
 * task's column, drawn as the app's sidebar is: the dialog's title, the task, every time scheduled
 * for it (in any week) as a row, free hours to take as quiet rows ending in +, and at its foot how
 * to add time on the week, and Done. On the panel, flush to the dialog's edge, the week under the
 * calendar's own header, with the events and other tasks' time to plan around and the day the
 * task is due in the all-day row. A click on
 * empty grid schedules an hour and a drag what was dragged; the task's own times are lifted, move
 * and resize, and have a × that unschedules them. Nothing else on the week moves. Done, × and Esc
 * close it: every change was made as it happened.
 */
export function ScheduleTimeDialog({ taskId, day, ...modal }: ScheduleTimeDialogProps) {
  // opened from the keyboard (↵ on the pill, the menu item or Schedule, its focus ring showing):
  // focus starts on the next free hour, so ↵ again schedules it. Opened with a pointer, on the
  // task's heading, so nothing in the column shows its × or a ring
  const [fromKeyboard] = useState(() => openedFromKeyboard());
  const firstFree = useRef<HTMLButtonElement>(null);
  const head = useRef<HTMLDivElement>(null);
  return (
    <Dialog {...modal}>
      <DialogContent
        className={styles.dialog}
        aria-label="Schedule time"
        data-testid="schedule-time"
        initialFocus={() => (fromKeyboard ? (firstFree.current ?? true) : head.current)}
      >
        <KeyScope name="dialog">
          <ScheduleTime taskId={taskId} day={day} firstFree={firstFree} head={head} />
        </KeyScope>
      </DialogContent>
    </Dialog>
  );
}

/** Under this window width the dialog (the window less 32px) is under 1,000px: Monday to Friday. */
const WORK_WEEK_BELOW = 1032;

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
  firstFree,
  head,
}: {
  taskId: TaskId;
  day?: Date;
  /** the first free hour's row, where focus starts when opened from the keyboard */
  firstFree: RefObject<HTMLButtonElement>;
  /** the task's heading, where it starts otherwise */
  head: RefObject<HTMLDivElement>;
}) {
  const { trpc, ipc } = useWorkspaceApi();
  const { now } = useFormat('minute');
  const showError = useMutationErrorToast();
  const settings = useQuery(appTrpc.settings.get.queryOptions()).data;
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
  // the free hours offered: cards in the column, and dashed on the week where they are
  const free = useFreeTime();
  const items = useMemo(
    () => [
      ...withPendingMoves(scheduleItems(events, taskId, task), pending),
      ...suggestedInputs(free),
    ],
    [events, taskId, task, pending, free],
  );

  const add = (start: Date, end: Date) => {
    ipc.timeBlocks.create
      .mutate({ taskId, startAt: start, endAt: end })
      .catch((error: unknown) => showError(error, "Couldn't schedule the time"));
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
      .catch((error: unknown) => showError(error, "Couldn't unschedule the time"));
  };
  const move = (change: CalendarViewChange) => {
    // the grid lets only the task's times move; anything else goes back where it was
    if (change.event.props.selectionId !== taskId) return change.revert();
    void moveTask(change);
  };

  return (
    <KeyScope name="calendar" commands={calendarCommands({ today, step })}>
      <div className={styles.side}>
        <TaskHead
          headRef={head}
          task={task}
          failed={taskQuery.isError}
          onRetry={() => void taskQuery.refetch()}
        />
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
        <FreeTime free={free} firstRef={firstFree} onAdd={add} />
        <div className={styles.foot}>
          <p className={styles.hint}>Click or drag on the week to add time</p>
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

/** The column's head: the dialog's title, then the task (its status and title, when it's due, its key). */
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
    return <LoadError title="This task couldn't be loaded" onRetry={onRetry} placement="inline" />;
  }
  const provider = task?.external && providerOf(task.external);
  return (
    <>
      {/* a heading, not the dialog's title: the dialog is named "Schedule time" already */}
      <h2 className={styles.title}>Schedule time</h2>
      {/* where focus starts when the dialog opens with a pointer */}
      <div ref={headRef} className={styles.head} tabIndex={-1}>
        <div className={styles.task}>
          {task && <StatusIcon status={task.status} size={14} />}
          <span className={styles.taskTitle} data-testid="schedule-time-task">
            {task ? task.title || 'Untitled' : ''}
          </span>
        </div>
        <DialogDescription render={<div className={styles.taskMeta} />}>
          {task?.dueDate && <span>Due {dueWords(formatDue(task.dueDate))}</span>}
          {task?.external?.key && provider && (
            <SourcePill provider={provider} size="sm">
              {task.external.key}
            </SourcePill>
          )}
        </DialogDescription>
      </div>
    </>
  );
}

/**
 * Every time scheduled for the task, soonest first, whatever its week: each a row, as the
 * sidebar's items are (its day, then its hours at the end). Choosing one shows its week and marks
 * the row as the sidebar marks the current page; its × unschedules it.
 * The total is at the label's end, over the hours.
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
          title="Times couldn't be loaded"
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
 * Time to add: the next free hour today (it takes ↵: focus starts there when the dialog was
 * opened from the keyboard) and the first tomorrow, each a quiet row ending in + (the
 * week draws the same hours dashed, with a +) and one click; then "Pick a time…", which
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
        <div key={hour.day} className={styles.free}>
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
