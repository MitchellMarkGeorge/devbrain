import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { EventInput } from '@fullcalendar/react';
import { ChevronLeft, ChevronRight } from '../../ui/Icon/icons';
import { TaskStatus } from '@common/types';
import { CalendarAgenda, CalendarAgendaItem } from '../../calendar/CalendarAgenda';
import {
  CalendarView,
  calendarEventInput,
  useCalendarDragSource,
} from '../../calendar/CalendarView';
import { CalendarUpNext } from '../../calendar/CalendarUpNext';
import { StatusIcon } from '../../entities/StatusIcon';
import { storyDate } from '../../lib/story-dates';
import type { CalendarEvent } from '../../types';
import { Button } from '../../ui/Button';
import { Dialog, DialogClose, DialogContent } from '../../ui/Dialog';
import { CalendarScreen } from './CalendarScreen';
import { NOW, SCHEDULED_TIME, TASKS_DUE_UNSCHEDULED, WEEK_EVENTS } from './data';

/**
 * Putting tasks on the calendar from the calendar itself, so several can be scheduled in one
 * sitting: the panel's tasks to schedule, and the dialog a task opens.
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

interface Line {
  title: string;
  status: TaskStatus;
  /** the right of the line: when it is due, or when it is scheduled */
  note: string;
  /** its project, before the note */
  project?: string;
}

const TO_SCHEDULE: Line[] = [
  {
    title: 'Fix flaky session test',
    status: TaskStatus.IN_PROGRESS,
    note: 'Was due Fri, Jun 19',
  },
  { title: 'Ship auth overhaul to staging', status: TaskStatus.NOT_STARTED, note: 'Due Jun 30' },
  { title: 'Rate limit dashboards', status: TaskStatus.IN_PROGRESS, note: 'No due date' },
];

const SCHEDULED: Line[] = [
  {
    title: 'Write PKCE migration guide',
    status: TaskStatus.NOT_STARTED,
    note: 'Today, 2:00 – 3:30 PM',
  },
  {
    title: 'Refresh token rotation',
    status: TaskStatus.IN_PROGRESS,
    note: 'Tue, 10:00 AM – 12:00 PM +1 more',
  },
  {
    title: 'Update on-call runbook',
    status: TaskStatus.NOT_STARTED,
    note: 'Thu, 11:00 – 11:30 AM',
  },
  { title: 'Audit OAuth scopes', status: TaskStatus.NOT_STARTED, note: 'Thu, 3:00 – 4:00 PM' },
];

function Panel() {
  const list = useRef<HTMLElement>(null);
  useCalendarDragSource(list);
  return (
    <>
      <CalendarUpNext
        event={{
          title: 'Sprint Planning',
          startAt: storyDate(0, 9, 0),
          endAt: storyDate(0, 10, 0),
          allDay: false,
          color: 'green',
          meetingUrl: 'https://meet.example.com/sprint',
        }}
        onOpen={() => {}}
        onJoin={() => {}}
      />
      <CalendarAgenda ref={list} title="To schedule">
        {TO_SCHEDULE.map((line, index) => (
          <CalendarAgendaItem
            key={line.title}
            task={{ title: line.title, status: line.status, dueDate: null }}
            detail={line.note}
            detailKind={index === 0 ? 'overdue' : undefined}
            dragId={line.title}
          />
        ))}
      </CalendarAgenda>
      <CalendarAgenda title="Scheduled">
        {SCHEDULED.map((line) => (
          <CalendarAgendaItem
            key={line.title}
            task={{ title: line.title, status: line.status, dueDate: null }}
            detail={line.note}
            detailKind="scheduled"
          />
        ))}
      </CalendarAgenda>
    </>
  );
}

/**
 * The right panel while the grid draws scheduled time, in place of the agenda's event lines (which
 * the grid already shows): the tasks to schedule (overdue, due soon or in progress, with no time
 * yet), each dragged onto the grid, where it is previewed as an hour and `onDrop` hears where it
 * was let go; then the tasks scheduled on the days shown, each with its next time. The month
 * picker and the meeting up next stay. Drag a row here to see the preview.
 */
export const PlanningPanel: Story = {
  name: 'The panel — tasks to schedule',
  render: () => (
    <CalendarScreen view="week" panel={<Panel />}>
      <CalendarView
        view="week"
        date={NOW}
        now={NOW}
        events={[...WEEK_EVENTS, ...TASKS_DUE_UNSCHEDULED, ...SCHEDULED_TIME].map(
          calendarEventInput,
        )}
        startHour={8}
        endHour={24}
        onDrop={() => {}}
      />
    </CalendarScreen>
  ),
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
          <Button variant="outline" size="sm">
            Today
          </Button>
          <span style={{ display: 'flex' }}>
            <Button variant="ghost" size="icon-sm" icon={ChevronLeft} aria-label="Previous week" />
            <Button variant="ghost" size="icon-sm" icon={ChevronRight} aria-label="Next week" />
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
          <span style={{ color: 'var(--subtle-foreground)', font: text.sm }}>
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
    <div style={{ height: '100vh', background: 'var(--background)' }}>
      <ScheduleDialog />
    </div>
  ),
};
