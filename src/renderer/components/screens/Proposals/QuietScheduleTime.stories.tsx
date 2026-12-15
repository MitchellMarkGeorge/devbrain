/**
 * A proposal, not the design system: **Schedule time**, the dialog that gives a task time on the
 * calendar, redesigned for "Quiet". Built from the real components (`Dialog`, `CalendarView`,
 * `EntityPill`, `Button`, `Popover`, the sheet's and the calendar's parts); only the dialog's
 * layout is drawn here.
 *
 * - **Still a dialog, the window less 16px all round:** the week needs the width, and two of its
 *   three openers (the task's "…" menu, the calendar card) have nothing on the page to hang a
 *   popover from.
 * - **The app's frame, small:** the task's column on the canvas, as the sidebar is (the task, its
 *   times in every week, free time to take, Done), and the week on a lifted panel, as a page is,
 *   under the calendar page's own header (the month ⌄, ‹ Today ›). Every row of the column is one
 *   line on one grid: a glyph, the day, the hours.
 * - **What's the task's own is told apart:** its times are lifted (the calendar's selection),
 *   other tasks' time is dimmed, and the day it's due is in the all-day row.
 * - **A keyboard path:** "Next free hour", "First free hour tomorrow" and "Pick a time…" add time
 *   without the grid; each time's row shows its week and unschedules.
 *
 * Compare with "Today" (captured from the app) and Screens/Calendar/Planning. See
 * docs/design-system/proposals/quiet/schedule-time.md.
 */
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { EventInput } from '@fullcalendar/react';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Add,
  ArrowRight,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Close,
  Expand,
  More,
  Scheduled,
  Time,
} from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Calendar } from '../../ui/Calendar';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetItemTitle } from '../../ui/Sheet';
import { TooltipProvider } from '../../ui/Tooltip';
import { CalendarCard, CalendarCardRow } from '../../calendar/CalendarCard';
import {
  CalendarView,
  calendarEventInput,
  type CalendarViewSelection,
} from '../../calendar/CalendarView';
import { PropertyField, PropertyList } from '../../detail/PropertyRow';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { SourcePill } from '../../entities/SourcePill';
import { StatusIcon } from '../../entities/StatusIcon';
import { Board, BoardColumn } from '../../board/BoardColumn';
import { DemoHeader } from '../../lists/ListToolbar/fixtures';
import { PageContent } from '../../shell/Page';
import { useWorkspaceShell } from '../../shell/WorkspaceShell';
import type { CalendarEvent } from '../../types';
import { ScreenFrame } from '../Shell/AppFrame';
import { CalendarScreen } from '../Calendar/CalendarScreen';
import { SCHEDULED_TIME, WEEK_EVENTS, WEEK_EVENTS_MORE } from '../Calendar/data';
import { BOARD } from '../Tasks/data';
import beforeDark from '../../../../../docs/design-system/proposals/quiet/schedule-time-before.png';
import beforeLight from '../../../../../docs/design-system/proposals/quiet/schedule-time-before-960-light.png';
import styles from './QuietScheduleTime.module.css';

/** Monday 22 June 2026, 9:48 AM: the stories' now (the designed week's) */
const NOW = new Date(2026, 5, 22, 9, 48);

const meta = {
  title: 'Proposals/Quiet/Schedule time',
  parameters: { layout: 'fullscreen', now: NOW },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/* ---------- the task and its week ---------- */

const at = (day: number, hour: number, minute = 0) => new Date(2026, 5, day, hour, minute);

interface Task {
  title: string;
  status: TaskStatus;
  /** the day it's due */
  due: Date;
  /** its key, when it's synced from Linear */
  synced?: string;
}

const TASK: Task = {
  title: 'Refresh token rotation',
  status: TaskStatus.IN_PROGRESS,
  due: new Date(2026, 5, 23),
};
const SYNCED: Task = {
  title: 'Implement OAuth2 PKCE flow',
  status: TaskStatus.IN_PROGRESS,
  due: new Date(2026, 5, 24),
  synced: 'ENG-124',
};

interface Time {
  id: string;
  start: Date;
  end: Date;
}

/** this week's two (Tuesday and Wednesday morning), then one the week after */
const SEVERAL: Time[] = [
  { id: 't1', start: at(23, 10), end: at(23, 12) },
  { id: 't2', start: at(24, 10), end: at(24, 11, 30) },
  { id: 't3', start: at(30, 9), end: at(30, 10, 30) },
];

/** the other tasks' time this week: there to plan around, dimmed */
const OTHER_TASKS = SCHEDULED_TIME.filter((block) => block.title !== TASK.title);

/** a busy week: the designed one, focus time and a day off, and more meetings */
const BUSY: CalendarEvent[] = [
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

const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
/** the Monday of the week `date` is in */
const weekOf = (date: Date) => addDays(date, -((date.getDay() + 6) % 7));
const minutes = (time: { start: Date; end: Date }) =>
  (time.end.getTime() - time.start.getTime()) / 60_000;

/** "10:00 – 11:30 AM", or "11:00 AM – 12:00 PM" across noon */
function rangeText(start: Date, end: Date): string {
  const [from, to] = [TIME.format(start), TIME.format(end)];
  const meridiem = (text: string) => text.slice(-2);
  return meridiem(from) === meridiem(to) ? `${from.slice(0, -3)} – ${to}` : `${from} – ${to}`;
}

/** "Today", "Tomorrow", else "Tue, Jun 30" */
function dayText(date: Date, now = NOW): string {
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
function shortDay(date: Date, now = NOW): string {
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
function firstFree(day: Date, from: Date, busy: { start: Date; end: Date }[]): Time | null {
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

interface ScheduleTimeProps {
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
  /**
   * which of the task's times take the sidebar's current chip: those on the grid this week
   * (default), or every one (`all`, for comparison)
   */
  chips?: 'week' | 'all';
}

/**
 * Schedule time, proposed: the task's column (its times, ways to add time, Done), then the week
 * under the calendar page's header. Interactive: click or drag on the grid, use a suggestion or
 * "Pick a time…", step the weeks, unschedule from a row or a time's ×.
 */
function ScheduleTime({
  task = TASK,
  times: initial = [],
  date: initialDate,
  events = WEEK_EVENTS,
  picking: initialPicking = false,
  keyboard = false,
  hoverRow,
  frame,
  workWeek = false,
  chips = 'week',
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

  const inputs: EventInput[] = useMemo(
    () => [
      ...events.map(calendarEventInput),
      // other tasks' time: dimmed, as what's taken but not this task's
      ...OTHER_TASKS.map((block) => {
        const input = calendarEventInput(block);
        return { ...input, extendedProps: { ...input.extendedProps, declined: true } };
      }),
      // the day it's due, in the all-day row
      calendarEventInput({
        id: 'due',
        title: task.title,
        start: task.due,
        end: addDays(task.due, 1),
        allDay: true,
        kind: 'task',
        status: task.status,
      }),
      // its own times, lifted (the calendar's selection), each with its ×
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

  const style = frame
    ? ({
        '--frame-width': `${frame.width}px`,
        '--frame-height': `${frame.height}px`,
      } as CSSProperties)
    : undefined;

  return (
    <Dialog defaultOpen>
      <DialogContent
        className={`${styles.dialog} ${frame ? styles.framed : ''}`}
        style={style}
        initialFocus={keyboard ? first : false}
        aria-label="Schedule time"
        data-testid="schedule-time"
      >
        <div className={styles.side}>
          <div className={styles.head}>
            <span className={styles.eyebrow}>Schedule time</span>
            <DialogTitle render={<h2 className={styles.task} />}>
              <StatusIcon status={task.status} size={14} />
              <span className={styles.taskTitle}>{task.title}</span>
            </DialogTitle>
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
            {sorted.map((time) => (
              <div
                key={time.id}
                className={styles.row}
                aria-current={time.id === current ? 'true' : undefined}
                data-past={time.end < NOW ? '' : undefined}
                data-hover={time.id === hoverRow ? '' : undefined}
                // on the grid this week: the sidebar's current chip, as it's lifted there
                data-shown={
                  chips === 'all' || weekOf(time.start).getTime() === shown.getTime()
                    ? ''
                    : undefined
                }
                data-testid="scheduled-time"
              >
                {/* the row shows its week, the time lifted; it is moved and resized on the grid */}
                <button type="button" className={styles.rowButton} onClick={() => show(time)}>
                  <Icon icon={Scheduled} size={14} className={styles.glyph} />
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
            ))}
          </section>

          <section className={styles.section} aria-labelledby="add-head">
            <h3 className={styles.label} id="add-head">
              Free time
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
                      <Icon icon={Add} size={14} className={styles.glyph} />
                      <span className={styles.rowDay}>{shortDay(free.start)}</span>
                      <span className={styles.rowTime}>{rangeText(free.start, free.end)}</span>
                      {index === 0 && <span className={styles.rowKeys}>↵</span>}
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
                <Icon icon={Time} size={14} className={styles.glyph} />
                <span className={styles.rowMuted}>Pick a time…</span>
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
                  <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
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

          <div className={styles.foot}>
            <Button variant="primary">Done</Button>
          </div>
        </div>

        <div className={styles.week}>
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
              events={inputs}
              scrollToHour={8}
              hideWeekends={workWeek}
              selectedEventId="task"
              onSelect={select}
              onEventRemove={(event) => remove(event.id)}
              removeLabel="Unschedule"
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- the pages it opens over ---------- */

const PAGE_SIZE = { width: 1440, height: 900 };

/** The task page: the content and the rail, its Scheduled row a pill naming the next time. */
function TaskPage({ scheduled, children }: { scheduled?: ReactNode; children?: ReactNode }) {
  return (
    <TooltipProvider>
      <ScreenFrame
        page="Tasks"
        title={TASK.title}
        {...PAGE_SIZE}
        actions={<IconButton tone="muted" icon={More} label="More actions" />}
      >
        <PageContent layout="list" style={{ position: 'relative', overflow: 'auto' }}>
          <div className={styles.page}>
            <div>
              <h1 className={styles.pageTitle}>{TASK.title}</h1>
              <p className={styles.pageText}>
                Rotate refresh tokens on every use, and revoke the whole family when an old one is
                presented again.
              </p>
            </div>
            <aside>
              <span className={styles.railLabel}>Properties</span>
              <PropertyList>
                <PropertyField label="Status">
                  <EntityPill interactive glyph={<StatusIcon status={TASK.status} size={12} />}>
                    In progress
                  </EntityPill>
                </PropertyField>
                <PropertyField label="Priority">
                  <EntityPill
                    interactive
                    glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}
                  >
                    High
                  </EntityPill>
                </PropertyField>
                <PropertyField label="Due">
                  <EntityPill interactive glyph={CalendarIcon}>
                    Jun 23
                  </EntityPill>
                </PropertyField>
                <PropertyField label="Project">
                  <EntityPill
                    interactive
                    entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }}
                  />
                </PropertyField>
                <PropertyField label="Scheduled">
                  {scheduled ?? (
                    <EntityPill interactive glyph={Scheduled} suffix="+2">
                      Tue, Jun 23, 10:00 AM
                    </EntityPill>
                  )}
                </PropertyField>
              </PropertyList>
            </aside>
          </div>
        </PageContent>
        {children}
      </ScreenFrame>
    </TooltipProvider>
  );
}

/**
 * The Scheduled pill's popover, proposed: the times (as today), then the same two suggestions as
 * the dialog, so the next free hour is one click or ↵ from the page; "Pick on the week…" opens
 * the dialog.
 */
function ScheduledPopover() {
  const busy = [...WEEK_EVENTS.filter((e) => !e.allDay), ...OTHER_TASKS, ...SEVERAL];
  const today = firstFree(NOW, NOW, busy);
  const tomorrow = firstFree(addDays(NOW, 1), addDays(NOW, 1), busy);
  return (
    <Popover defaultOpen modal={false}>
      <PopoverTrigger render={<EntityPill interactive glyph={Scheduled} suffix="+2" />}>
        Tue, Jun 23, 10:00 AM
      </PopoverTrigger>
      <PopoverContent size="auto" align="start" initialFocus={false}>
        <div className={styles.popover}>
          {SEVERAL.map((time) => (
            <div key={time.id} className={styles.popoverTime}>
              <span className={styles.popoverDay}>{dayText(time.start)}</span>
              <EntityPill interactive>{TIME.format(time.start)}</EntityPill>
              <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
              <EntityPill interactive>{TIME.format(time.end)}</EntityPill>
              <IconButton size="sm" tone="muted" icon={Close} label="Unschedule" />
            </div>
          ))}
          {[today, tomorrow].map(
            (free) =>
              free && (
                <div key={free.id} className={styles.row}>
                  <button type="button" className={styles.rowButton}>
                    <Icon icon={Add} size={14} className={styles.glyph} />
                    <span className={styles.rowDay}>{shortDay(free.start)}</span>
                    <span className={styles.rowTime}>{rangeText(free.start, free.end)}</span>
                  </button>
                </div>
              ),
          )}
          <div className={styles.popoverFoot}>
            <Button size="sm" variant="ghost" icon={CalendarIcon}>
              Pick on the week…
            </Button>
            <Button size="sm" variant="ghost">
              Show on calendar
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** The task's sheet docked beside the board, its Scheduled row as in the rail. */
function SheetPage({ children }: { children?: ReactNode }) {
  return (
    <TooltipProvider>
      <ScreenFrame page="Tasks" title="Tasks" {...PAGE_SIZE}>
        <DemoHeader view="open" layout="board" />
        <PageContent layout="list" style={{ position: 'relative' }}>
          <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
            <Board>
              <BoardColumn status={TaskStatus.NOT_STARTED} tasks={BOARD.notStarted} />
              <BoardColumn
                status={TaskStatus.IN_PROGRESS}
                tasks={BOARD.inProgress}
                cardProps={(_, i) => (i === 0 ? { open: true } : {})}
              />
            </Board>
          </div>
        </PageContent>
        <DockedSheet />
        {children}
      </ScreenFrame>
    </TooltipProvider>
  );
}

function DockedSheet() {
  const { sheetContainer } = useWorkspaceShell();
  if (!sheetContainer) return null;
  return (
    <Sheet open modal={false}>
      <SheetContent container={sheetContainer}>
        <SheetHeader
          actions={
            <>
              <IconButton tone="muted" icon={Expand} label="Open in full" />
              <IconButton tone="muted" icon={More} label="More actions" />
            </>
          }
        >
          Task
        </SheetHeader>
        <SheetBody>
          <SheetItemTitle>{SYNCED.title}</SheetItemTitle>
          <PropertyList>
            <PropertyField label="Linear">
              <SourcePill>{SYNCED.synced}</SourcePill>
            </PropertyField>
            <PropertyField label="Status">
              <EntityPill glyph={<StatusIcon status={SYNCED.status} size={12} />}>
                In Review
              </EntityPill>
            </PropertyField>
            <PropertyField label="Due">
              <EntityPill glyph={CalendarIcon}>Jun 24</EntityPill>
            </PropertyField>
            <PropertyField label="Scheduled">
              <EntityPill interactive glyph={Scheduled}>
                Schedule time
              </EntityPill>
            </PropertyField>
          </PropertyList>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** The calendar, a task's card open: "Schedule" opens the dialog on the week shown. */
function CalendarPage({ card = false, children }: { card?: boolean; children?: ReactNode }) {
  const events = [
    ...WEEK_EVENTS,
    ...SCHEDULED_TIME.filter((block) => block.title !== TASK.title),
    ...SEVERAL.filter((time) => time.start < at(29, 0)).map(
      (time): CalendarEvent => ({
        ...time,
        title: TASK.title,
        kind: 'task',
        status: TASK.status,
      }),
    ),
  ];
  return (
    <TooltipProvider>
      <CalendarScreen view="week">
        <div style={{ position: 'relative', height: '100%' }}>
          <CalendarView
            view="week"
            date={NOW}
            now={NOW}
            events={events.map(calendarEventInput)}
            startHour={8}
            endHour={24}
            selectedEventId={card ? 't1' : undefined}
          />
          {card && (
            // the card as the page opens it: a popover beside the time clicked
            <Popover defaultOpen modal={false}>
              <PopoverTrigger
                render={
                  <span className={styles.placed} style={{ left: 378, top: 130, height: 96 }} />
                }
              />
              <PopoverContent size="auto" side="right" align="start" initialFocus={false}>
                <CalendarCard
                  glyph={<StatusIcon status={TASK.status} size={14} />}
                  title={TASK.title}
                  when={<>In progress · Due tomorrow · 3h 30m scheduled</>}
                  actions={
                    <>
                      <Button size="sm">Mark done</Button>
                      <Button size="sm" variant="ghost" icon={Scheduled}>
                        Schedule
                      </Button>
                    </>
                  }
                  onOpen={() => {}}
                  onClose={() => {}}
                  inPopover
                  onDelete={() => {}}
                  deleteLabel="Unschedule"
                >
                  <CalendarCardRow icon={<ProviderLogo provider="linear" size={14} />}>
                    ENG-133
                  </CalendarCardRow>
                </CalendarCard>
              </PopoverContent>
            </Popover>
          )}
        </div>
      </CalendarScreen>
      {children}
    </TooltipProvider>
  );
}

/* ---------- stories ---------- */

/** Today's dialog, captured from the app over the showcase workspace (1440 × 900, dark). */
export const Today: Story = {
  name: 'Today (captured from the app)',
  render: () => <img className={styles.capture} src={beforeDark} alt="Today's Schedule time" />,
  globals: { theme: 'dark' },
};

/** Today's dialog at 960 × 640 in light: the grid shows 8 AM to 3 PM. */
export const TodayNarrow: Story = {
  name: 'Today, 960 × 640 (captured)',
  render: () => <img className={styles.capture} src={beforeLight} alt="Today's Schedule time" />,
  globals: { theme: 'light' },
};

/**
 * A task with no time yet: "Nothing scheduled yet.", and the ways to add some: the next free hour
 * today (↵ takes it), the first tomorrow, or a time picked. Click or drag on the week works too.
 */
export const NothingScheduled: Story = {
  name: 'Nothing scheduled yet',
  render: () => <ScheduleTime />,
  globals: { theme: 'dark' },
};

export const NothingScheduledLight: Story = {
  ...NothingScheduled,
  name: 'Nothing scheduled yet (light)',
  globals: { theme: 'light' },
};

/**
 * Three times: two this week (lifted on the grid), one next week (only in the list, until its row
 * shows its week). The heading counts the time, not the blocks: "5h".
 */
export const Several: Story = {
  name: 'Several times, one in another week',
  render: () => <ScheduleTime times={SEVERAL} />,
  globals: { theme: 'dark' },
};

export const SeveralLight: Story = {
  ...Several,
  name: 'Several times, one in another week (light)',
  globals: { theme: 'light' },
};

/**
 * Every time as a chip, wherever its week: compare with "Several times", where only this week's
 * (the ones lifted on the grid) are.
 */
export const EveryTimeAChip: Story = {
  name: 'Several times, every one a chip (compare)',
  render: () => <ScheduleTime times={SEVERAL} chips="all" />,
  globals: { theme: 'light' },
};

/** The row of next week's time chosen: its week shown, the row marked. */
export const AnotherWeek: Story = {
  name: 'Another week’s time, shown',
  render: () => <ScheduleTime times={SEVERAL} date={at(30, 9)} />,
  globals: { theme: 'dark' },
};

/**
 * A busy week: meetings most mornings, focus time, a day off. The suggestions skip what's taken
 * (other tasks' time too), so the free hour is found for you.
 */
export const Busy: Story = {
  name: 'A busy week',
  render: () => <ScheduleTime times={SEVERAL.slice(0, 1)} events={BUSY} />,
  globals: { theme: 'dark' },
};

export const BusyLight: Story = {
  ...Busy,
  name: 'A busy week (light)',
  globals: { theme: 'light' },
};

/**
 * Adding: click empty grid for an hour, drag for what you drag, or take a suggestion. A new time
 * is lifted with the others and listed; the heading's total grows. (Captured mid-drag in the
 * write-up.) Try it.
 */
export const Adding: Story = {
  name: 'Adding by click and by drag',
  render: () => <ScheduleTime times={SEVERAL.slice(0, 1)} />,
  globals: { theme: 'dark' },
};

/** "Pick a time…" open: the day, the start and the end as pills (their pickers), then Add. */
export const PickATime: Story = {
  name: 'Pick a time…',
  render: () => <ScheduleTime times={SEVERAL.slice(0, 1)} picking />,
  globals: { theme: 'light' },
};

/**
 * Unscheduling: a time's × in the list, or on the grid (on hover or focus, as today); Delete on a
 * focused time does the same. Nothing asks first: it's added back as easily.
 */
export const Unscheduling: Story = {
  render: () => <ScheduleTime times={SEVERAL} hoverRow="t2" />,
  globals: { theme: 'dark' },
};

/**
 * A task synced from Linear: its key under the title. Its time is DevBrain's own, so it's
 * scheduled the same way (nothing is sent to Linear).
 */
export const Synced: Story = {
  name: 'A synced (Linear) task',
  render: () => <ScheduleTime task={SYNCED} times={[]} />,
  globals: { theme: 'dark' },
};

export const SyncedLight: Story = {
  ...Synced,
  name: 'A synced (Linear) task (light)',
  globals: { theme: 'light' },
};

/**
 * From the task page: the Scheduled row's pill opens its popover (proposed: the times, the two
 * suggestions, then "Pick on the week…", which opens the dialog). With nothing scheduled, the pill
 * says "Schedule time" and opens the same popover.
 */
export const FromTaskPage: Story = {
  name: 'From the task page: the Scheduled pill',
  render: () => <TaskPage scheduled={<ScheduledPopover />} />,
  globals: { theme: 'dark' },
};

/** "Pick on the week…" (or "…" › Schedule time…): the dialog over the page, on the next time's week. */
export const FromTaskPageDialog: Story = {
  name: 'From the task page: the dialog',
  render: () => (
    <TaskPage>
      <ScheduleTime times={SEVERAL} frame={PAGE_SIZE} />
    </TaskPage>
  ),
  globals: { theme: 'dark' },
};

/** From a sheet (here a synced task's, beside the board): the same pill, the same dialog. */
export const FromSheet: Story = {
  name: 'From the sheet',
  render: () => (
    <SheetPage>
      <ScheduleTime task={SYNCED} frame={PAGE_SIZE} />
    </SheetPage>
  ),
  globals: { theme: 'light' },
};

/** The calendar's task card: Schedule, beside Mark done. */
export const FromCalendarCard: Story = {
  name: 'From the calendar card',
  render: () => <CalendarPage card />,
  globals: { theme: 'dark' },
};

/** Schedule on the card: the card closes and the dialog opens on the week the calendar shows. */
export const FromCalendarCardDialog: Story = {
  name: 'From the calendar card: the dialog',
  render: () => (
    <CalendarPage>
      <ScheduleTime times={SEVERAL} date={NOW} frame={{ width: 1440, height: 1024 }} />
    </CalendarPage>
  ),
  globals: { theme: 'dark' },
};

/**
 * In a 960 × 640 window: the dialog is the window less 16px. Under 1,000px the week is Monday to
 * Friday, so each day keeps about 120px (seven would leave 85px and cut every title); a weekend
 * time stays in the list, and its row shows its week whole.
 */
export const Narrow: Story = {
  name: '960 × 640',
  render: () => <ScheduleTime times={SEVERAL} frame={{ width: 960, height: 640 }} workWeek />,
  globals: { theme: 'dark' },
};

export const NarrowLight: Story = {
  ...Narrow,
  name: '960 × 640 (light)',
  globals: { theme: 'light' },
};

/**
 * Opened from the keyboard (↵ on the pill or the menu item): focus starts on the next free hour,
 * so ↵ again schedules it. Tab goes on through the suggestions, "Pick a time…", each time's row
 * and ×, the month and ‹ Today ›, the times on the grid, then Done.
 */
export const KeyboardFocus: Story = {
  name: 'Keyboard focus',
  render: () => <ScheduleTime times={SEVERAL.slice(0, 1)} keyboard />,
  globals: { theme: 'dark' },
};

export const KeyboardFocusLight: Story = {
  ...KeyboardFocus,
  name: 'Keyboard focus (light)',
  globals: { theme: 'light' },
};
