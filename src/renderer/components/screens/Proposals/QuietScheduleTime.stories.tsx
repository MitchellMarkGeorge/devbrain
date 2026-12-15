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
import { type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Add,
  ArrowRight,
  Calendar as CalendarIcon,
  Close,
  Expand,
  More,
  Scheduled,
} from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetItemTitle } from '../../ui/Sheet';
import { TooltipProvider } from '../../ui/Tooltip';
import { CalendarCard, CalendarCardRow } from '../../calendar/CalendarCard';
import { CalendarView, calendarEventInput } from '../../calendar/CalendarView';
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
import { SCHEDULED_TIME, WEEK_EVENTS } from '../Calendar/data';
import { BOARD } from '../Tasks/data';
import beforeDark from '../../../../../docs/design-system/proposals/quiet/schedule-time-before.png';
import beforeLight from '../../../../../docs/design-system/proposals/quiet/schedule-time-before-960-light.png';
import screen from '../Calendar/ScheduleTimeScreen.module.css';
import {
  NOW,
  OTHER_TASKS,
  SCHEDULED_TIME_TASK as TASK,
  SEVERAL,
  SYNCED,
  BUSY,
  ScheduleTime,
  addDays,
  at,
  firstFree,
  rangeText,
  dayText,
  shortDay,
  TIME,
} from '../Calendar/ScheduleTimeScreen';
import styles from './QuietScheduleTime.module.css';

/** Monday 22 June 2026, 9:48 AM: the stories' now (the designed week's) */

const meta = {
  title: 'Proposals/Quiet/Schedule time',
  parameters: { layout: 'fullscreen', now: NOW },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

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
                <div key={free.id} className={screen.row}>
                  <button type="button" className={screen.rowButton}>
                    <Icon icon={Add} size={14} className={screen.glyph} />
                    <span className={screen.rowDay}>{shortDay(free.start)}</span>
                    <span className={screen.rowTime}>{rangeText(free.start, free.end)}</span>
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
 * Pushed further: no column. The task and its total sit over the week, the times are a popover
 * from the total, and the next free hours are drawn on the grid, dashed, each a click to take.
 */
export const NoColumn: Story = {
  name: 'No column: the task over the week',
  render: () => <ScheduleTime times={SEVERAL} layout="bar" />,
  globals: { theme: 'dark' },
};

export const NoColumnLight: Story = {
  ...NoColumn,
  name: 'No column (light)',
  globals: { theme: 'light' },
};

export const NoColumnTimes: Story = {
  name: 'No column: its times, open',
  render: () => <ScheduleTime times={SEVERAL} layout="bar" timesOpen />,
  globals: { theme: 'light' },
};

export const NoColumnNarrow: Story = {
  name: 'No column, 960 × 640',
  render: () => <ScheduleTime times={SEVERAL} layout="bar" frame={{ width: 960, height: 640 }} />,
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
