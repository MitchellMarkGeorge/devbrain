import { useEffect, useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import { Attendees, Check, Meeting, Notes, Scheduled, Time } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { ColourBar } from '../../ui/ColourBar';
import { Popover, PopoverContent } from '../../ui/Popover';
import { SwatchDot } from '../../ui/SwatchDot';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { StatusIcon } from '../../entities/StatusIcon';
import { CalendarCard, CalendarCardRow } from '../../calendar/CalendarCard';
import type { EventInput } from '@fullcalendar/react';
import { CalendarView, calendarEventInput } from '../../calendar/CalendarView';
import type { CalendarEvent } from '../../types';
import { CalendarScreen } from './CalendarScreen';
import {
  MONTH_EVENTS,
  NOW,
  SCHEDULED_TIME,
  TASKS_DUE,
  TASKS_DUE_UNSCHEDULED,
  WEEK_EVENTS,
  WEEK_EVENTS_MORE,
} from './data';

const meta = {
  title: 'Screens/Calendar/Calendar',
  // the screens' "now" (8:46 AM), so the panel's next meeting reads "In 14m"
  parameters: { layout: 'fullscreen', now: NOW },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const inputs = (events: CalendarEvent[]): EventInput[] => events.map(calendarEventInput);

/** Figma "Calendar (week)" (7158:13273) */
export const Week: Story = {
  render: () => (
    <CalendarScreen view="week">
      <CalendarView
        view="week"
        date={NOW}
        now={NOW}
        events={inputs(WEEK_EVENTS)}
        startHour={8}
        endHour={24}
      />
    </CalendarScreen>
  ),
};

/** Figma "Calendar (week) — focus time, tentative, out of office" (7424:45312) */
export const WeekFocusTentativeOutOfOffice: Story = {
  name: 'Week — focus time, tentative, out of office',
  render: () => (
    <CalendarScreen view="week">
      <CalendarView
        view="week"
        date={NOW}
        now={NOW}
        events={inputs(WEEK_EVENTS_MORE)}
        startHour={8}
        endHour={24}
      />
    </CalendarScreen>
  ),
};

/** Figma "Calendar (day)" (7158:13856) */
export const Day: Story = {
  render: () => (
    <CalendarScreen view="day">
      <CalendarView
        view="day"
        date={NOW}
        now={NOW}
        events={inputs(WEEK_EVENTS)}
        startHour={8}
        endHour={24}
      />
    </CalendarScreen>
  ),
};

/** Figma "Calendar (month)" (7158:18439) */
export const Month: Story = {
  render: () => (
    <CalendarScreen view="month">
      <CalendarView
        view="month"
        date={NOW}
        now={NOW}
        events={inputs(MONTH_EVENTS)}
        onDayClick={() => {}}
      />
    </CalendarScreen>
  ),
};

// the tasks due follow the calendars' events, as the page passes them
const withTasks = (events: CalendarEvent[]): EventInput[] => inputs([...events, ...TASKS_DUE]);

/** The tasks due each day in the week's all-day row, under the all-day events */
export const WeekWithTasks: Story = {
  name: 'Week — tasks due',
  render: () => (
    <CalendarScreen view="week">
      <CalendarView
        view="week"
        date={NOW}
        now={NOW}
        events={withTasks(WEEK_EVENTS)}
        startHour={8}
        endHour={24}
      />
    </CalendarScreen>
  ),
};

/** The tasks due each day as lines in the month's cells, after the all-day events */
export const MonthWithTasks: Story = {
  name: 'Month — tasks due',
  render: () => (
    <CalendarScreen view="month">
      <CalendarView
        view="month"
        date={NOW}
        now={NOW}
        events={withTasks(MONTH_EVENTS)}
        onDayClick={() => {}}
      />
    </CalendarScreen>
  ),
};

const withScheduledTime = (events: CalendarEvent[]): EventInput[] =>
  inputs([...events, ...TASKS_DUE_UNSCHEDULED, ...SCHEDULED_TIME]);

/** The time scheduled for tasks on the week's grid, beside the tasks due each day */
export const WeekWithScheduledTime: Story = {
  name: 'Week — scheduled time',
  render: () => (
    <CalendarScreen view="week">
      <CalendarView
        view="week"
        date={NOW}
        now={NOW}
        events={withScheduledTime(WEEK_EVENTS)}
        startHour={8}
        endHour={24}
      />
    </CalendarScreen>
  ),
};

/** The same scheduled time in the day view */
export const DayWithScheduledTime: Story = {
  name: 'Day — scheduled time',
  render: () => (
    <CalendarScreen view="day">
      <CalendarView
        view="day"
        date={NOW}
        now={NOW}
        events={withScheduledTime(WEEK_EVENTS)}
        startHour={8}
        endHour={24}
      />
    </CalendarScreen>
  ),
};

/**
 * A card open beside the grid's block titled `title`, as the page opens it on a click: a `Popover`
 * anchored to the block, which is ringed (`selectedEventId`). Found once the grid has drawn it.
 */
function CardBeside({ title, children }: { title: string; children: ReactNode }) {
  const [block, setBlock] = useState<Element | null>(null);
  useEffect(() => {
    const id = setInterval(() => {
      const found = [...document.querySelectorAll('[role="listitem"]')].find((el) =>
        el.textContent?.includes(title),
      );
      if (found) {
        setBlock(found);
        clearInterval(id);
      }
    }, 50);
    return () => clearInterval(id);
  }, [title]);
  if (!block) return null;
  return (
    <Popover open modal={false}>
      <PopoverContent
        anchor={block}
        size="auto"
        side="right"
        align="start"
        sideOffset={8}
        initialFocus={false}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Clicking "Mitchell / Jesse 1:1" opens its card beside it, the event ringed in its colour: when
 * and how soon, whether it repeats, its calendar, task and note; Join, and Open ↵. Nothing docks.
 */
export const EventCard: Story = {
  name: 'Week — an event’s card',
  render: () => (
    <CalendarScreen view="week" toSchedule={{ count: 7 }}>
      <CalendarView
        view="week"
        date={NOW}
        now={NOW}
        events={withTasks(WEEK_EVENTS)}
        startHour={8}
        endHour={24}
        selectedEventId="1on1"
      />
      <CardBeside title="Mitchell / Jesse 1:1">
        <CalendarCard
          glyph={<ColourBar color="green" height={16} />}
          title="Mitchell / Jesse 1:1"
          when={
            <>
              Today, 10:30 AM – 11:00 AM · <b>In 1h 44m</b> · Every week on Monday
            </>
          }
          actions={
            <Button size="sm" icon={Meeting}>
              Join
            </Button>
          }
          onOpen={() => {}}
          onClose={() => {}}
        >
          <CalendarCardRow icon={<SwatchDot color="green" />}>Work</CalendarCardRow>
          <CalendarCardRow icon={Attendees}>Mitchell, Jesse</CalendarCardRow>
          <CalendarCardRow icon={<StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />}>
            Implement OAuth2 PKCE flow
          </CalendarCardRow>
          <CalendarCardRow icon={Notes}>Mitchell / Jesse 1:1, Jun 15</CalendarCardRow>
        </CalendarCard>
      </CardBeside>
    </CalendarScreen>
  ),
  globals: { theme: 'dark' },
};

export const EventCardLight: Story = {
  ...EventCard,
  name: 'Week — an event’s card (light)',
  globals: { theme: 'light' },
};

/**
 * Clicking the task due Tuesday opens its card, the pill ringed in the accent: its status, due date
 * and time scheduled; its key, project, priority and times; Mark done, Schedule, Open ↵.
 */
export const TaskCard: Story = {
  name: 'Week — a task’s card',
  render: () => (
    <CalendarScreen view="week" toSchedule={{ count: 7 }}>
      <CalendarView
        view="week"
        date={NOW}
        now={NOW}
        events={withTasks(WEEK_EVENTS)}
        startHour={8}
        endHour={24}
        selectedEventId="t-refresh"
      />
      <CardBeside title="Refresh token rotation">
        <CalendarCard
          glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />}
          title="Refresh token rotation"
          when={<>In progress · Due tomorrow · 2 hr scheduled</>}
          actions={
            <>
              <Button size="sm" icon={Check}>
                Mark done
              </Button>
              <Button size="sm" variant="ghost" icon={Scheduled}>
                Schedule
              </Button>
            </>
          }
          onOpen={() => {}}
          onClose={() => {}}
        >
          <CalendarCardRow icon={<ProviderLogo provider="linear" size={14} />}>
            ENG-133
          </CalendarCardRow>
          <CalendarCardRow icon={<SwatchDot color="blue" />}>Auth Overhaul</CalendarCardRow>
          <CalendarCardRow icon={<PriorityIcon priority={TaskPriority.HIGH} size={14} />}>
            High
          </CalendarCardRow>
          <CalendarCardRow icon={Time}>Tue 10:00 AM – 12:00 PM</CalendarCardRow>
        </CalendarCard>
      </CardBeside>
    </CalendarScreen>
  ),
  globals: { theme: 'dark' },
};
