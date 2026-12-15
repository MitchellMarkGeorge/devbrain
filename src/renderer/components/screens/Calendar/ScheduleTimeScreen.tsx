/**
 * Schedule time, as the app draws it (features/calendar's `ScheduleTimeDialog`), for the stories:
 * the task's column on the canvas (the task, its times as the sidebar's chips, free time to take,
 * Done) and the week on a lifted panel. Interactive: click or drag on the grid, take a suggestion,
 * step the weeks, unschedule; only the task's own times move. Used by Screens/Calendar/Planning
 * and Proposals/Quiet/Schedule time.
 */
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import type { EventInput } from '@fullcalendar/react';
import { TaskStatus } from '@common/types';
import {
  Add,
  ArrowRight,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Close,
} from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Calendar } from '../../ui/Calendar';
import { Dialog, DialogContent, DialogDescription } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import {
  CalendarView,
  calendarEventInput,
  type CalendarViewSelection,
} from '../../calendar/CalendarView';
import { EntityPill } from '../../entities/EntityPill';
import { SourcePill } from '../../entities/SourcePill';
import { StatusIcon } from '../../entities/StatusIcon';
import type { CalendarEvent } from '../../types';
import { SCHEDULED_TIME, WEEK_EVENTS, WEEK_EVENTS_MORE } from './data';
import styles from './ScheduleTimeScreen.module.css';

/** Monday 22 June 2026, 9:48 AM: the stories' now (the designed week's) */

/** Monday 22 June 2026, 9:48 AM: the stories' now (the designed week's) */
export const NOW = new Date(2026, 5, 22, 9, 48);

/* ---------- the task and its week ---------- */

export const at = (day: number, hour: number, minute = 0) => new Date(2026, 5, day, hour, minute);

export interface Task {
  title: string;
  status: TaskStatus;
  /** the day it's due */
  due: Date;
  /** its key, when it's synced from Linear */
  synced?: string;
}

export const SCHEDULED_TIME_TASK: Task = {
  title: 'Refresh token rotation',
  status: TaskStatus.IN_PROGRESS,
  due: new Date(2026, 5, 23),
};
export const SYNCED: Task = {
  title: 'Implement OAuth2 PKCE flow',
  status: TaskStatus.IN_PROGRESS,
  due: new Date(2026, 5, 24),
  synced: 'ENG-124',
};

export interface Time {
  id: string;
  start: Date;
  end: Date;
}

/** this week's two (Tuesday and Wednesday morning), then one the week after */
export const SEVERAL: Time[] = [
  { id: 't1', start: at(23, 10), end: at(23, 12) },
  { id: 't2', start: at(24, 10), end: at(24, 11, 30) },
  { id: 't3', start: at(30, 9), end: at(30, 10, 30) },
];

/** the other tasks' time this week: there to plan around, dimmed */
export const OTHER_TASKS = SCHEDULED_TIME.filter(
  (block) => block.title !== SCHEDULED_TIME_TASK.title,
);

/** a busy week: the designed one, focus time and a day off, and more meetings */
export const BUSY: CalendarEvent[] = [
  ...WEEK_EVENTS_MORE,
  ...(
    [
      ['b1', 'Incident review', 23, [11, 0], [12, 0], 'pink'],
      ['b2', 'Pairing: token storage', 23, [12, 30], [13, 30], 'indigo'],
      ['b3', 'Interview: backend', 23, [16, 0], [17, 0], 'amber'],
      ['b4', 'Roadmap sync', 24, [13, 0], [14, 0], 'blue'],
      ['b5', 'Security office hours', 24, [15, 0], [16, 30], 'green'],
      ['b6', 'Customer call: Northwind', 25, [10, 0], [11, 0], 'amber'],
      ['b7', 'Architecture review', 25, [16, 0], [17, 30], 'blue'],
      ['b8', '1:1 with Priya', 22, [11, 30], [12, 0], 'indigo'],
      ['b9', 'Lunch & learn', 22, [12, 0], [13, 0], 'green'],
    ] as const
  ).map(
    ([id, title, day, [fh, fm], [th, tm], color]): CalendarEvent => ({
      id,
      title,
      start: at(day, fh, fm),
      end: at(day, th, tm),
      color,
    }),
  ),
];

/* ---------- words ---------- */

export const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
/** the Monday of the week `date` is in */
export const weekOf = (date: Date) => addDays(date, -((date.getDay() + 6) % 7));
const minutes = (time: { start: Date; end: Date }) =>
  (time.end.getTime() - time.start.getTime()) / 60_000;

/** "10:00 – 11:30 AM", or "11:00 AM – 12:00 PM" across noon */
export function rangeText(start: Date, end: Date): string {
  const [from, to] = [TIME.format(start), TIME.format(end)];
  const meridiem = (text: string) => text.slice(-2);
  return meridiem(from) === meridiem(to) ? `${from.slice(0, -3)} – ${to}` : `${from} – ${to}`;
}

/** "Today", "Tomorrow", else "Tue, Jun 30" */
export function dayText(date: Date, now = NOW): string {
  if (sameDay(date, now)) return 'Today';
  if (sameDay(date, addDays(now, 1))) return 'Tomorrow';
  return DAY.format(date);
}

/** "today", "tomorrow", else "Wed, Jun 24": after "Due" */
function dueText(date: Date): string {
  const text = dayText(date);
  return text === 'Today' || text === 'Tomorrow' ? text.toLowerCase() : text;
}

/** "Today", "Tomorrow", else "Wed 24" (with its month in another month: "Jul 2") */
export function shortDay(date: Date, now = NOW): string {
  const relative = dayText(date, now);
  if (relative === 'Today' || relative === 'Tomorrow') return relative;
  return date.getMonth() === now.getMonth()
    ? `${new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date)} ${date.getDate()}`
    : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
}

/** "3h 30m", "1h", "45m" */
function durationText(total: number): string {
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return [hours && `${hours}h`, rest && `${rest}m`].filter(Boolean).join(' ') || '0m';
}

/**
 * The first free hour on `day` from `from` (on the quarter hour), between 9 AM and 6 PM, clear of
 * every timed event and every task's time: what "Next free hour" offers.
 */
export function firstFree(day: Date, from: Date, busy: { start: Date; end: Date }[]): Time | null {
  const open = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9);
  const close = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 18);
  let start = new Date(Math.max(open.getTime(), from.getTime()));
  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0);
  while (start.getTime() + 3_600_000 <= close.getTime()) {
    const end = new Date(start.getTime() + 3_600_000);
    const clash = busy.find((item) => item.start < end && item.end > start);
    if (!clash) return { id: `free-${start.getTime()}`, start, end };
    start = new Date(Math.max(clash.end.getTime(), start.getTime() + 15 * 60_000));
  }
  return null;
}

/* ---------- the dialog ---------- */

export interface ScheduleTimeProps {
  task?: Task;
  /** the task's times as it opens */
  times?: Time[];
  /** the week it opens on: the next time's, else today's */
  date?: Date;
  /** the week's events (other tasks' time is added, dimmed) */
  events?: CalendarEvent[];
  /** "Pick a time…" drawn open */
  picking?: boolean;
  /** the first way to add time takes focus, as when opened from the keyboard */
  keyboard?: boolean;
  /** a time's row drawn pointed at, its × showing */
  hoverRow?: string;
  /** the window the stories draw it in, when it isn't the canvas */
  frame?: { width: number; height: number };
  /** Monday to Friday only: a dialog under 1,000px wide (see `Narrow`) */
  workWeek?: boolean;
  /** the Add time group (the next free hours, Pick a time…); on by default */
  freeTime?: boolean;
  /**
   * `bar`: no column. The task and its total over the week, the times in a popover from the
   * total, the next free hours drawn on the grid
   */
  layout?: 'column' | 'bar';
  /** `bar`: the popover of times drawn open */
  timesOpen?: boolean;
}

/**
 * Schedule time, proposed: the task's column (its times, ways to add time, Done), then the week
 * under the calendar page's header. Interactive: click or drag on the grid, use a suggestion or
 * "Pick a time…", step the weeks, unschedule from a row or a time's ×.
 */
export function ScheduleTime({
  task = SCHEDULED_TIME_TASK,
  times: initial = [],
  date: initialDate,
  events = WEEK_EVENTS,
  picking: initialPicking = false,
  keyboard = false,
  hoverRow,
  frame,
  workWeek = false,
  freeTime = true,
  layout = 'column',
  timesOpen = false,
}: ScheduleTimeProps) {
  const [times, setTimes] = useState(initial);
  const [shown, setShown] = useState(() => weekOf(initialDate ?? initial[0]?.start ?? NOW));
  const [current, setCurrent] = useState<string | null>(null);
  const [picking, setPicking] = useState(initialPicking);
  const first = useRef<HTMLButtonElement>(null);
  const added = useRef(0);

  const timed = events.filter((event) => !event.allDay);
  const busy = [...timed, ...OTHER_TASKS, ...times];
  const today = firstFree(NOW, NOW, busy);
  const tomorrow = firstFree(addDays(NOW, 1), addDays(NOW, 1), busy);
  const total = times.reduce((sum, time) => sum + minutes(time), 0);
  const sorted = [...times].sort((a, b) => a.start.getTime() - b.start.getTime());

  const add = (start: Date, end: Date) => {
    added.current += 1;
    const id = `added-${added.current}`;
    setTimes((all) => [...all, { id, start, end }]);
    setCurrent(id);
  };
  const remove = (id: string) => setTimes((all) => all.filter((time) => time.id !== id));
  const show = (time: Time) => {
    setShown(weekOf(time.start));
    setCurrent(time.id);
  };
  const select = ({ start, end, allDay }: CalendarViewSelection) => {
    // the all-day row is for what's due, not for time to work
    if (allDay) return;
    // a click is a half hour's slot: it schedules an hour, a drag what was dragged
    const length = minutes({ start, end }) <= 30 ? 60 : minutes({ start, end });
    add(start, new Date(start.getTime() + length * 60_000));
  };

  // `bar`: the next free hours on the grid, dashed, each a click to take
  const free = layout === 'bar' && freeTime ? [today, tomorrow].filter((time) => time != null) : [];
  const bar = layout === 'bar';

  const inputs: EventInput[] = useMemo(
    () => [
      // the events and other tasks' time stay where they are, there to plan around
      ...events.map((event) => ({ ...calendarEventInput(event), editable: false })),
      // other tasks' time: dimmed, as what's taken but not this task's
      ...OTHER_TASKS.map((block) => {
        const input = calendarEventInput(block);
        return {
          ...input,
          editable: false,
          extendedProps: { ...input.extendedProps, muted: true },
        };
      }),
      // the day it's due, in the all-day row
      {
        ...calendarEventInput({
          id: 'due',
          title: task.title,
          start: task.due,
          end: addDays(task.due, 1),
          allDay: true,
          kind: 'task',
          status: task.status,
        }),
        editable: false,
      },
      // (it doesn't move: its due date is changed from the task)
      // its own times, lifted and moved (the calendar's selection), each with its ×
      ...times.map((time) => {
        const input = calendarEventInput({
          ...time,
          title: task.title,
          kind: 'task',
          status: task.status,
        });
        return { ...input, extendedProps: { ...input.extendedProps, selectionId: 'task' } };
      }),
    ],
    [events, task, times],
  );
  const barInputs: EventInput[] = [
    ...inputs,
    ...free.map((time) => ({
      ...calendarEventInput({ ...time, title: 'Add time', kind: 'focus' }),
      editable: false,
    })),
  ];

  const timeRows = sorted.map((time) => (
    <div
      key={time.id}
      className={`${styles.row} ${styles.time}`}
      aria-current={time.id === current ? 'true' : undefined}
      data-past={time.end < NOW ? '' : undefined}
      data-hover={time.id === hoverRow ? '' : undefined}
      data-testid="scheduled-time"
    >
      {/* the row shows its week, the time lifted; it is moved and resized on the grid */}
      <button type="button" className={styles.rowButton} onClick={() => show(time)}>
        <span className={styles.rowDay}>{shortDay(time.start)}</span>
        <span className={styles.rowTime}>{rangeText(time.start, time.end)}</span>
      </button>
      <IconButton
        size="sm"
        tone="muted"
        icon={Close}
        label="Unschedule"
        className={styles.remove}
        onClick={() => remove(time.id)}
      />
    </div>
  ));

  const style = frame
    ? ({
        '--frame-width': `${frame.width}px`,
        '--frame-height': `${frame.height}px`,
      } as CSSProperties)
    : undefined;

  return (
    <Dialog defaultOpen>
      <DialogContent
        className={`${styles.dialog} ${bar ? styles.barDialog : ''} ${frame ? styles.framed : ''}`}
        style={style}
        initialFocus={keyboard ? first : false}
        aria-label="Schedule time"
        data-testid="schedule-time"
      >
        {!bar && (
          <div className={styles.side}>
            <div className={styles.head}>
              <span className={styles.eyebrow}>Schedule time</span>
              <h2 className={styles.task}>
                <StatusIcon status={task.status} size={14} />
                <span className={styles.taskTitle}>{task.title}</span>
              </h2>
              <DialogDescription render={<div className={styles.taskMeta} />}>
                {task.synced && (
                  <SourcePill provider="linear" size="sm">
                    {task.synced}
                  </SourcePill>
                )}
                <span>Due {dueText(task.due)}</span>
              </DialogDescription>
            </div>

            <section className={styles.section} aria-labelledby="scheduled-head">
              <h3 className={styles.label} id="scheduled-head">
                Scheduled
                {total > 0 && <span className={styles.labelCount}>{durationText(total)}</span>}
              </h3>
              {sorted.length === 0 && <div className={styles.empty}>Nothing yet</div>}
              {timeRows}
            </section>

            {freeTime && (
              <section className={styles.section} aria-labelledby="add-head">
                <h3 className={styles.label} id="add-head">
                  Add time
                </h3>
                {[today, tomorrow].map(
                  (free, index) =>
                    free && (
                      <div key={free.id} className={styles.row}>
                        <button
                          ref={index === 0 || !today ? first : undefined}
                          type="button"
                          className={styles.rowButton}
                          onClick={() => add(free.start, free.end)}
                        >
                          <span className={styles.rowDay}>{shortDay(free.start)}</span>
                          <span className={styles.rowTime}>{rangeText(free.start, free.end)}</span>
                          <Icon icon={Add} size={14} className={styles.glyph} />
                        </button>
                      </div>
                    ),
                )}
                <div className={styles.row}>
                  <button
                    type="button"
                    className={styles.rowButton}
                    aria-expanded={picking}
                    onClick={() => setPicking((open) => !open)}
                  >
                    <span className={styles.rowMuted}>Pick a time…</span>
                    <Icon
                      icon={ChevronDown}
                      size={14}
                      className={styles.glyph}
                      data-open={picking ? '' : undefined}
                    />
                  </button>
                </div>
                {picking && (
                  <div className={styles.form}>
                    <EntityPill interactive glyph={CalendarIcon} aria-label="Day: Wed, Jun 24">
                      Wed, Jun 24
                    </EntityPill>
                    <span className={styles.formTimes}>
                      <EntityPill interactive aria-label="Start time: 2:00 PM">
                        2:00 PM
                      </EntityPill>
                      <Icon
                        icon={ArrowRight}
                        size={12}
                        style={{ color: 'var(--muted-foreground)' }}
                      />
                      <EntityPill interactive aria-label="End time: 3:00 PM">
                        3:00 PM
                      </EntityPill>
                      <Button
                        size="sm"
                        className={styles.formEnd}
                        onClick={() => {
                          add(at(24, 14), at(24, 15));
                          setPicking(false);
                        }}
                      >
                        Add
                      </Button>
                    </span>
                  </div>
                )}
              </section>
            )}

            <div className={styles.foot}>
              <Button variant="primary">Done</Button>
            </div>
          </div>
        )}

        <div className={`${styles.week} ${bar ? styles.barWeek : ''}`}>
          {bar && (
            <div className={styles.barHead}>
              <h2 className={styles.barTask}>
                <StatusIcon status={task.status} size={14} />
                <span className={styles.barTitle}>{task.title}</span>
              </h2>
              <DialogDescription render={<span className={styles.barMeta} />}>
                {task.synced && (
                  <SourcePill provider="linear" size="sm">
                    {task.synced}
                  </SourcePill>
                )}
                <span>Due {dueText(task.due)}</span>
              </DialogDescription>
              <span className={styles.barEnd}>
                <Popover modal={false} defaultOpen={timesOpen}>
                  <PopoverTrigger render={<Button variant="ghost" trailingIcon={ChevronDown} />}>
                    {total > 0 ? `${durationText(total)} scheduled` : 'Nothing scheduled'}
                  </PopoverTrigger>
                  <PopoverContent size="auto" align="end">
                    <div className={styles.barTimes}>
                      {sorted.length === 0 && <div className={styles.empty}>Nothing yet</div>}
                      {timeRows}
                      <div className={styles.barRule} />
                      <div className={styles.row}>
                        <button type="button" className={styles.rowButton}>
                          <span className={styles.rowMuted}>Pick a time…</span>
                          <Icon icon={Add} size={14} className={styles.glyph} />
                        </button>
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
                <Button variant="primary">Done</Button>
              </span>
            </div>
          )}
          <div className={styles.nav}>
            <Popover modal={false}>
              <PopoverTrigger
                render={
                  <Button variant="ghost" trailingIcon={ChevronDown} className={styles.month} />
                }
              >
                {MONTH.format(shown)}
              </PopoverTrigger>
              <PopoverContent size="auto" align="start">
                <Calendar
                  variant="picker"
                  month={shown}
                  band={{ from: shown, to: addDays(shown, 6) }}
                />
              </PopoverContent>
            </Popover>
            <IconButton
              icon={ChevronLeft}
              label="Previous week"
              onClick={() => setShown((week) => addDays(week, -7))}
            />
            <Button onClick={() => setShown(weekOf(NOW))}>Today</Button>
            <IconButton
              icon={ChevronRight}
              label="Next week"
              onClick={() => setShown((week) => addDays(week, 7))}
            />
            <span className={styles.navHint}>Click or drag to add time</span>
          </div>
          <div className={styles.grid}>
            <CalendarView
              view="week"
              date={shown}
              now={NOW}
              events={bar ? barInputs : inputs}
              onEventClick={
                bar
                  ? (event) => {
                      const time = free.find((hour) => hour.id === event.id);
                      if (time) add(time.start, time.end);
                    }
                  : undefined
              }
              scrollToHour={8}
              hideWeekends={workWeek}
              selectedEventId="task"
              onSelect={select}
              onEventRemove={(event) => remove(event.id)}
              removeLabel="Unschedule"
              // only the task's own times move and resize; the rest are fixed (`editable: false`)
              onEventChange={({ event }) =>
                setTimes((all) =>
                  all.map((time) =>
                    time.id === event.id && event.end
                      ? { ...time, start: event.start, end: event.end }
                      : time,
                  ),
                )
              }
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
