import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { EventInput } from '@fullcalendar/react';
import { ChevronLeft, ChevronRight, OpenIn, Search } from '../../ui/icons';
import { TaskStatus } from '@common/types';
import { CalendarAgenda, CalendarAgendaItem } from '../../calendar/CalendarAgenda';
import {
  CalendarView,
  calendarEventInput,
  useCalendarDragSource,
} from '../../calendar/CalendarView';
import { SourcePill } from '../../entities/SourcePill';
import { Input } from '../../ui/Input';
import { PopoverTitle } from '../../ui/Popover';
import { StatusIcon } from '../../entities/StatusIcon';
import type { CalendarEvent } from '../../types';
import { Button } from '../../ui/Button';
import { Dialog, DialogClose, DialogContent } from '../../ui/Dialog';
import { CalendarScreen } from './CalendarScreen';
import { NOW, SCHEDULED_TIME, TASKS_DUE_UNSCHEDULED, WEEK_EVENTS } from './data';

/**
 * Putting tasks on the calendar from the calendar itself, so several can be scheduled in one
 * sitting: "To schedule", and the dialog a task opens.
 */
const meta = {
  title: 'Screens/Calendar/Planning',
  parameters: { layout: 'fullscreen', now: NOW },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const text = {
  sm: 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
  xs: 'var(--font-weight-normal) var(--text-xs) / var(--text-xs-leading) var(--font-sans)',
};

type Waiting = { title: string; status: TaskStatus; due: string; key?: string };
const TO_SCHEDULE: { group: string; tasks: Waiting[] }[] = [
  {
    group: 'Overdue',
    tasks: [
      {
        title: 'Refactor token refresh logic',
        status: TaskStatus.IN_PROGRESS,
        due: 'Jun 18',
        key: 'ENG-131',
      },
      {
        title: 'Audit token storage',
        status: TaskStatus.NOT_STARTED,
        due: 'Jun 19',
        key: 'ENG-118',
      },
    ],
  },
  {
    group: 'Today',
    tasks: [{ title: 'Write PKCE migration guide', status: TaskStatus.NOT_STARTED, due: 'Today' }],
  },
  {
    group: 'This week',
    tasks: [
      { title: 'Audit OAuth scopes', status: TaskStatus.NOT_STARTED, due: 'Thu' },
      { title: 'Update on-call runbook', status: TaskStatus.NOT_STARTED, due: 'Fri' },
    ],
  },
  {
    group: 'No date',
    tasks: [
      {
        title: 'Integrate database connection',
        status: TaskStatus.IN_PROGRESS,
        due: '',
        key: 'ENG-140',
      },
    ],
  },
];
const TO_SCHEDULE_COUNT = TO_SCHEDULE.reduce((n, group) => n + group.tasks.length, 0);

/**
 * "To schedule"'s popover, as the page draws it (features/calendar's ToSchedule): its title and
 * count, the search, the groups (each row a drag source), and the foot.
 */
function ToSchedulePopover() {
  const list = useRef<HTMLDivElement>(null);
  useCalendarDragSource(list);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 380 }}>
      <PopoverTitle style={{ padding: '12px 16px 4px' }}>
        To schedule
        <span style={{ marginLeft: 4, color: 'var(--muted-foreground)', fontWeight: 400 }}>
          {TO_SCHEDULE_COUNT}
        </span>
      </PopoverTitle>
      <Input variant="bare" icon={Search} placeholder="Search tasks" aria-label="Search tasks" />
      <div
        ref={list}
        style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 8px 8px 16px' }}
      >
        {TO_SCHEDULE.map(({ group, tasks }) => (
          <CalendarAgenda
            key={group}
            title={group}
            count={tasks.length}
            tone={group === 'Overdue' ? 'overdue' : undefined}
          >
            {tasks.map((task, index) => (
              <CalendarAgendaItem
                key={task.title}
                task={{ title: task.title, status: task.status, dueDate: null }}
                due={task.due}
                detailKind={group === 'Overdue' ? 'overdue' : undefined}
                pill={
                  task.key && (
                    <SourcePill provider="linear" size="sm">
                      {task.key}
                    </SourcePill>
                  )
                }
                dragId={task.title}
                data-state={group === 'Overdue' && index === 0 ? 'hover' : undefined}
              />
            ))}
          </CalendarAgenda>
        ))}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 8px 8px 16px',
          borderTop: '1px solid var(--border)',
        }}
      >
        <span style={{ flex: 1, color: 'var(--muted-foreground)', fontSize: 'var(--text-xs)' }}>
          Drag a task onto the week to give it a time.
        </span>
        <Button variant="ghost" size="sm" trailingIcon={OpenIn}>
          All tasks
        </Button>
      </div>
    </div>
  );
}

const week = (
  <CalendarView
    view="week"
    date={NOW}
    now={NOW}
    events={[...WEEK_EVENTS, ...TASKS_DUE_UNSCHEDULED, ...SCHEDULED_TIME].map(calendarEventInput)}
    startHour={8}
    endHour={24}
    onDrop={() => {}}
  />
);

/**
 * "To schedule" open from the header: every open task waiting for time, by when it's due (Overdue
 * in red, Today, This week, No date), with a search. Each row is dragged onto the week, where it
 * is previewed as an hour and `onDrop` hears where it was let go (the page fades the popover out
 * meanwhile). Drag a row here to see the preview.
 */
export const ToSchedule: Story = {
  name: '“To schedule”',
  render: () => (
    <CalendarScreen
      view="week"
      toSchedule={{ count: TO_SCHEDULE_COUNT, open: <ToSchedulePopover /> }}
    >
      {week}
    </CalendarScreen>
  ),
  globals: { theme: 'dark' },
};

export const ToScheduleLight: Story = {
  ...ToSchedule,
  name: '“To schedule” (light)',
  globals: { theme: 'light' },
};

const TASK_TITLE = 'Refresh token rotation';

function ScheduleDialog() {
  // the task's own time: what the week already holds, then what is dragged here
  const [added, setAdded] = useState<{ start: Date; end: Date }[]>([]);
  const others = [...WEEK_EVENTS, ...SCHEDULED_TIME.filter((b) => b.title !== TASK_TITLE)];
  const own = [
    ...SCHEDULED_TIME.filter((b) => b.title === TASK_TITLE),
    ...added.map((time, index) => ({
      id: `added-${index}`,
      title: TASK_TITLE,
      kind: 'task' as const,
      status: TaskStatus.IN_PROGRESS,
      ...time,
    })),
  ];
  const events: EventInput[] = [
    ...others.map((event) => calendarEventInput(event)),
    // each of the task's times is ringed, as the one selected is on the page
    ...own.map((event) => {
      const input = calendarEventInput(event as CalendarEvent);
      return { ...input, extendedProps: { ...input.extendedProps, selectionId: 'task' } };
    }),
  ];
  return (
    <Dialog defaultOpen>
      <DialogContent
        aria-label="Schedule time"
        showClose={false}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 0,
          width: 'min(1040px, calc(100vw - 64px))',
          maxWidth: 'none',
          height: 'min(680px, calc(100vh - 64px))',
          padding: 0,
          overflow: 'hidden',
        }}
      >
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '12px 16px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ color: 'var(--muted-foreground)', font: text.xs }}>
              Schedule time for
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <StatusIcon status={TaskStatus.IN_PROGRESS} size={16} />
              <span
                style={{
                  color: 'var(--foreground-strong)',
                  font: 'var(--font-weight-medium) var(--text-base) / var(--text-base-leading) var(--font-sans)',
                }}
              >
                {TASK_TITLE}
              </span>
            </span>
          </div>
          <span style={{ color: 'var(--foreground)', font: text.sm }}>June 2026</span>
          <Button>Today</Button>
          <span style={{ display: 'flex' }}>
            <Button variant="ghost" size="icon" icon={ChevronLeft} aria-label="Previous week" />
            <Button variant="ghost" size="icon" icon={ChevronRight} aria-label="Next week" />
          </span>
        </header>
        <div style={{ flex: 1, minHeight: 0 }}>
          <CalendarView
            view="week"
            date={NOW}
            now={NOW}
            events={events}
            selectedEventId="task"
            startHour={8}
            endHour={20}
            onSelect={({ start, end, allDay }) =>
              allDay || setAdded((times) => [...times, { start, end }])
            }
            onEventRemove={(event) =>
              setAdded((times) => times.filter((_, index) => `added-${index}` !== event.id))
            }
            removeLabel="Unschedule"
          />
        </div>
        <footer
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '12px 16px',
            borderTop: '1px solid var(--border)',
          }}
        >
          <span style={{ flex: 1, color: 'var(--muted-foreground)', font: text.sm }}>
            Click or drag on the grid to add time
          </span>
          <span style={{ color: 'var(--muted-foreground)', font: text.sm }}>
            {own.length} scheduled
          </span>
          <DialogClose render={<Button />}>Done</DialogClose>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Schedule time for one task (the page's `ScheduleTimeDialog`, drawn here by hand): "Schedule
 * time" on a task opens the week in a dialog, over the page the task is on. The task's own times
 * are ringed, each with a × on hover that unschedules it; the week's events and other tasks' time
 * are there to plan around, and a click or a drag on the grid adds time (try it). Done closes it;
 * the page behind never changed.
 */
export const ScheduleInADialog: Story = {
  name: 'Schedule time — the week in a dialog',
  render: () => (
    <div style={{ height: '100vh', background: 'var(--panel)' }}>
      <ScheduleDialog />
    </div>
  ),
};
