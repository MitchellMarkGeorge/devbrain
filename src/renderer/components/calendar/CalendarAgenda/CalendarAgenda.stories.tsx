import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import { SourcePill } from '../../entities/SourcePill';
import { storyDate, storyDay } from '../../lib/story-dates';
import { CalendarAgenda, CalendarAgendaItem, type AgendaEventData } from './CalendarAgenda';

const event = (title: string, hour: number, minute: number, color: string): AgendaEventData => ({
  title,
  startAt: storyDate(0, hour, minute),
  endAt: storyDate(0, hour + 1, minute),
  allDay: false,
  color,
});

const meta = {
  title: 'Calendar/CalendarAgenda',
  component: CalendarAgenda,
  args: { title: 'Today' },
  decorators: [
    (Story) => (
      <div style={{ width: 223 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CalendarAgenda>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The calendar page's right panel, from core's events and tasks: events by their colour bar and
 * start time (in the toolbar's clock format), a due task by its status
 */
export const Default: Story = {
  render: (args) => (
    <CalendarAgenda {...args}>
      <CalendarAgendaItem event={event('Sprint Planning', 9, 0, 'green')} />
      <CalendarAgendaItem event={event('Daily Standup', 9, 30, 'green')} />
      <CalendarAgendaItem event={event('Design Review', 13, 0, 'blue')} />
      <CalendarAgendaItem
        task={{
          title: 'Write PKCE migration guide',
          status: TaskStatus.NOT_STARTED,
          dueDate: storyDay(0),
        }}
      />
      <CalendarAgendaItem
        event={{
          title: 'AWS Incubator Course',
          startAt: storyDate(0),
          endAt: storyDate(1),
          allDay: true,
          color: null,
        }}
        calendarColor="amber"
      />
    </CalendarAgenda>
  ),
};

/**
 * Tasks with a `detail`: two rows, the title then what it is waiting on or when it is scheduled.
 * The first three can be dragged onto a `CalendarView` (a grip on hover).
 */
export const TasksToSchedule: Story = {
  name: 'Tasks to schedule',
  args: { title: 'To schedule' },
  render: (args) => (
    <CalendarAgenda {...args}>
      <CalendarAgendaItem
        task={{ title: 'Fix flaky session test', status: TaskStatus.IN_PROGRESS, dueDate: null }}
        detail="Was due Fri, Jun 19"
        detailKind="overdue"
        dragId="flaky"
      />
      <CalendarAgendaItem
        task={{
          title: 'Ship auth overhaul to staging',
          status: TaskStatus.NOT_STARTED,
          dueDate: null,
        }}
        detail="Due Tue, Jun 30"
        dragId="ship"
      />
      <CalendarAgendaItem
        task={{ title: 'Rate limit dashboards', status: TaskStatus.IN_PROGRESS, dueDate: null }}
        detail="No due date"
        dragId="dashboards"
      />
      <CalendarAgendaItem
        task={{
          title: 'Write PKCE migration guide',
          status: TaskStatus.NOT_STARTED,
          dueDate: null,
        }}
        detail="Today, 2:00 – 3:30 PM"
        detailKind="scheduled"
      />
    </CalendarAgenda>
  ),
};

type Due = { title: string; status: TaskStatus; due: string; key?: string; overdue?: boolean };
const TO_SCHEDULE: { group: string; overdue?: boolean; tasks: Due[] }[] = [
  {
    group: 'Overdue',
    overdue: true,
    tasks: [
      {
        title: 'Refactor token refresh logic',
        status: TaskStatus.IN_PROGRESS,
        due: 'Jun 18',
        key: 'ENG-131',
        overdue: true,
      },
      {
        title: 'Audit token storage',
        status: TaskStatus.NOT_STARTED,
        due: 'Jun 19',
        key: 'ENG-118',
        overdue: true,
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
        status: TaskStatus.NOT_STARTED,
        due: '',
        key: 'ENG-140',
      },
      { title: 'Create user interface mockups', status: TaskStatus.NOT_STARTED, due: '' },
    ],
  },
];

/** "To schedule"'s groups, as its popover lists them (the popover itself is the page's). */
function ToSchedule({ hover = true }: { hover?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 348 }}>
      {TO_SCHEDULE.map(({ group, overdue, tasks }) => (
        <CalendarAgenda
          key={group}
          title={group}
          count={tasks.length}
          tone={overdue ? 'overdue' : undefined}
        >
          {tasks.map((t, i) => (
            <CalendarAgendaItem
              key={t.title}
              task={{ title: t.title, status: t.status, dueDate: null }}
              pill={t.key && <SourcePill provider="linear">{t.key}</SourcePill>}
              due={t.due}
              detailKind={t.overdue ? 'overdue' : undefined}
              dragId={t.title}
              data-state={hover && overdue && i === 0 ? 'hover' : undefined}
            />
          ))}
        </CalendarAgenda>
      ))}
    </div>
  );
}

/**
 * One-line tasks, as "To schedule" lists them: by when they're due (Overdue in red, Today, This
 * week, No date), each with its status, title, key and due date, and a grip on hover (the first).
 */
export const ToSchedulePopover: Story = {
  name: '“To schedule”',
  render: () => <ToSchedule />,
  globals: { theme: 'dark' },
};

export const ToSchedulePopoverLight: Story = {
  name: '“To schedule” (light)',
  render: () => <ToSchedule />,
  globals: { theme: 'light' },
};

/** Reduced motion: the durations at 0ms; a row's fill and grip show at once. */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  decorators: [
    (Story) => (
      <div style={{ '--duration-fast': '0ms' } as CSSProperties}>
        <Story />
      </div>
    ),
  ],
  render: () => <ToSchedule />,
  globals: { theme: 'dark' },
};
