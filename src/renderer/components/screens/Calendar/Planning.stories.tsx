import { useRef, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronDown, OpenIn, Search } from '../../ui/icons';
import { TaskStatus } from '@common/types';
import { CalendarAgenda, CalendarAgendaItem } from '../../calendar/CalendarAgenda';
import { agendaMeta } from '../../calendar/CalendarAgenda/fixtures';
import {
  CalendarView,
  calendarEventInput,
  useCalendarDragSource,
} from '../../calendar/CalendarView';
import { SourcePill } from '../../entities/SourcePill';
import { Input } from '../../ui/Input';
import { Button } from '../../ui/Button';
import { CalendarScreen } from './CalendarScreen';
import { ScheduleTime, SEVERAL } from './ScheduleTimeScreen';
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

type Waiting = { title: string; status: TaskStatus; due: string; key?: string; meta?: ReactNode };
const TO_SCHEDULE: { group: string; tasks: Waiting[] }[] = [
  {
    group: 'Overdue',
    tasks: [
      {
        title: 'Refactor token refresh logic',
        status: TaskStatus.IN_PROGRESS,
        due: 'Jun 18',
        key: 'ENG-131',
        meta: agendaMeta({ project: ['Auth overhaul', 'blue'], high: true, subtasks: [1, 3] }),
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
    tasks: [
      {
        title: 'Write PKCE migration guide',
        status: TaskStatus.NOT_STARTED,
        due: 'Today',
        meta: agendaMeta({ project: ['Auth overhaul', 'blue'], meeting: 'Design Review' }),
      },
    ],
  },
  {
    group: 'This week',
    tasks: [
      {
        title: 'Audit OAuth scopes',
        status: TaskStatus.NOT_STARTED,
        due: 'Thu',
        meta: agendaMeta({ parent: 'Implement OAuth2 PKCE flow' }),
      },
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
 * "To schedule"'s popover, as the page draws it (features/calendar's ToSchedule): the search, the
 * groups (each row a drag source), and the foot. The button names it and counts.
 */
function ToSchedulePopover() {
  const list = useRef<HTMLDivElement>(null);
  useCalendarDragSource(list);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 380 }}>
      {/* the search, then how the list is grouped */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          paddingRight: 8,
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <Input
            variant="bare"
            icon={Search}
            placeholder="Search tasks"
            aria-label="Search tasks"
            style={{ borderBottom: 'none' }}
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          trailingIcon={ChevronDown}
          aria-label="Group by: Due date"
          style={{ color: 'var(--muted-foreground)' }}
        >
          Due date
        </Button>
      </div>
      <div ref={list} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 12 }}>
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
                meta={task.meta}
                card
                detailKind={
                  group === 'Overdue' ? 'overdue' : group === 'Today' ? 'today' : undefined
                }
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
          Drag a task onto the week, or press Enter on one, to give it a time.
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
  name: '"To schedule"',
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
  name: '"To schedule" (light)',
  globals: { theme: 'light' },
};

/**
 * Schedule time for one task (the app's `ScheduleTimeDialog`, drawn by `ScheduleTimeScreen`):
 * "Schedule time" on a task opens one surface in two parts over the page the task is on. On the
 * canvas, drawn as the sidebar is: the task, every time scheduled for it and the free hours to
 * take as one-line rows (or Pick a time…); on the panel, flush to the dialog's edge, the
 * week under the calendar's header. The week's events and other tasks' time are there to
 * plan around and stay where they are; a click or a drag on the grid adds time, and only the
 * task's own times move and resize (try it). Done closes it; the page behind never changed.
 */
export const ScheduleInADialog: Story = {
  name: 'Schedule time — the week in a dialog',
  render: () => (
    <div style={{ height: '100vh', background: 'var(--panel)' }}>
      <ScheduleTime times={SEVERAL} />
    </div>
  ),
};
