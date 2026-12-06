import type { Meta, StoryObj } from '@storybook/react-vite';
import type { EventInput } from '@fullcalendar/react';
import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarSync,
  MapPin,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import { TaskPriority, TaskStatus } from '@common/types';
import { CalendarView, calendarEventInput } from '../../calendar/CalendarView';
import { AddSlot } from '../../detail/AddSlot';
import { DetailRow, DetailRows } from '../../detail/DetailRow';
import { DetailSection } from '../../detail/DetailSection';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { LinkedTaskRow } from '../../lists/LinkedTaskRow';
import { Button } from '../../ui/Button';
import { Calendar } from '../../ui/Calendar';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { ProgressRing } from '../../ui/ProgressRing';
import { SheetBody, SheetDivider, SheetFooter, SheetHeader, SheetItemTitle } from '../../ui/Sheet';
import { CalendarScreen } from './CalendarScreen';
import { NOW, SCHEDULED_TIME, TASKS_DUE_UNSCHEDULED, WEEK_EVENTS } from './data';

/**
 * One rule for everything on the grid: a click opens it in the sheet, where its day and time are
 * changed and it is removed. A scheduled time opens the task's sheet, the same as anywhere, its
 * Scheduled pill naming that time; an event opens its own, Date and Time its first rows.
 */
const meta = {
  title: 'Screens/Calendar/Sheets',
  parameters: { layout: 'fullscreen', now: NOW },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const TASK = 'Refresh token rotation';
const events: EventInput[] = [...WEEK_EVENTS, ...TASKS_DUE_UNSCHEDULED, ...SCHEDULED_TIME].map(
  calendarEventInput,
);
const body = 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)';

// the Time row both sheets draw: start → end
function TimeRow({ start, end }: { start: string; end: string }) {
  return (
    <DetailRow label="Time">
      <EntityPill>{start}</EntityPill>
      <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
      <EntityPill>{end}</EntityPill>
    </DetailRow>
  );
}

// a task's Scheduled pill (the app's is `ScheduledPill`): it names the time the sheet was opened
// at, and "+1" for the task's other one. Its picker is drawn open: the month with a dot under each
// day with time, then the day chosen and its times, the one clicked marked
function ScheduledPicker() {
  const end = { display: 'flex', alignItems: 'center', marginLeft: 'auto', marginRight: -6 };
  return (
    <Popover defaultOpen>
      <PopoverTrigger render={<EntityPill interactive glyph={CalendarClock} />}>
        Tue, Jun 23, 10:00 AM
        <span style={{ marginLeft: 6, color: 'var(--subtle-foreground)' }}>+1</span>
      </PopoverTrigger>
      <PopoverContent size="auto" initialFocus={false}>
        <div style={{ display: 'flex', flexDirection: 'column', width: 248 }}>
          <div style={{ padding: 'var(--space-3)' }}>
            <Calendar
              variant="picker"
              mode="single"
              required
              today={NOW}
              defaultMonth={NOW}
              selected={new Date(2026, 5, 23)}
              marked={[new Date(2026, 5, 23), new Date(2026, 5, 25)]}
            />
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              padding: 'var(--space-2) var(--space-3)',
              borderTop: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', minHeight: 24 }}>
              <span
                style={{
                  flex: 1,
                  color: 'var(--foreground)',
                  font: 'var(--font-weight-medium) var(--text-xs) / var(--text-xs-leading) var(--font-sans)',
                }}
              >
                Tue, Jun 23
              </span>
              <Button size="xs" variant="ghost" icon={Plus} style={{ marginRight: -8 }}>
                Add time
              </Button>
            </div>
            <div
              aria-current="true"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                minHeight: 28,
                margin: '0 -8px',
                padding: '0 8px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--muted)',
              }}
            >
              <EntityPill>10:00 AM</EntityPill>
              <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
              <EntityPill>12:00 PM</EntityPill>
              <span style={end}>
                <IconButton
                  size="xs"
                  tone="muted"
                  icon={CalendarSync}
                  label="Move to another day"
                />
                <IconButton size="xs" tone="muted" icon={X} label="Unschedule" />
              </span>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Grid({ selected }: { selected: string }) {
  return (
    <CalendarView
      view="week"
      date={NOW}
      now={NOW}
      events={events}
      selectedEventId={selected}
      startHour={8}
      endHour={24}
    />
  );
}

/**
 * A scheduled time (`?sheet=tbk_…`): the task's sheet opened at the time clicked, which is ringed
 * on the grid. It is the task's sheet as the board shows it: the Scheduled row's one pill names
 * the time clicked and counts the others. It opens a picker (drawn open here): the month, a dot
 * under each day with time, then the day chosen with its times, each a row of its start and end
 * changed in place, a way to another day and Unschedule, and Add time. The time clicked is marked.
 * There is no footer: Unschedule removes the time, not the task shown.
 */
export const ScheduledTime: Story = {
  name: 'A scheduled time',
  render: () => (
    <CalendarScreen
      view="week"
      sheet={
        <>
          <SheetHeader onOpenAsPage={() => undefined}>Task</SheetHeader>
          <SheetBody>
            <SheetItemTitle>{TASK}</SheetItemTitle>
            <DetailRows>
              <DetailRow label="Status">
                <EntityPill glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
                  In progress
                </EntityPill>
              </DetailRow>
              <DetailRow label="Priority">
                <EntityPill glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
                  High
                </EntityPill>
              </DetailRow>
              <DetailRow label="Dates">
                <EntityPill glyph={CalendarDays}>Jun 23</EntityPill>
              </DetailRow>
              <DetailRow label="Project">
                <EntityPill entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
              </DetailRow>
              <DetailRow label="Scheduled">
                <ScheduledPicker />
              </DetailRow>
            </DetailRows>
            <SheetDivider />
            <p style={{ margin: 0, color: 'var(--foreground)', font: body }}>
              Rotate refresh tokens on every use, and revoke the family when an old one is replayed.
            </p>
            <DetailSection
              title="Subtasks"
              glyph={<ProgressRing value={1} total={2} size={12} />}
              count="1/2"
              action={
                <Button size="xs" icon={Plus}>
                  Add
                </Button>
              }
            >
              <div>
                <LinkedTaskRow
                  task={{
                    title: 'Store the token family',
                    status: TaskStatus.COMPLETED,
                    dueDate: null,
                  }}
                />
                <LinkedTaskRow
                  task={{
                    title: 'Revoke on replay',
                    status: TaskStatus.NOT_STARTED,
                    dueDate: null,
                  }}
                />
              </div>
            </DetailSection>
            <DetailSection title="Task note" style={{ gap: 8 }}>
              <AddSlot>Add a task note</AddSlot>
            </DetailSection>
          </SheetBody>
        </>
      }
    >
      <Grid selected="b-refresh-1" />
    </CalendarScreen>
  ),
};

/** An event in the same place: Date and Time first, Delete event in the footer. */
export const AnEvent: Story = {
  name: 'An event',
  render: () => (
    <CalendarScreen
      view="week"
      sheet={
        <>
          <SheetHeader>Event</SheetHeader>
          <SheetBody>
            <SheetItemTitle barColor="blue">Design Review</SheetItemTitle>
            <DetailRows>
              <DetailRow label="Date">
                <EntityPill glyph={CalendarDays}>Mon, Jun 22</EntityPill>
              </DetailRow>
              <TimeRow start="1:00 PM" end="2:00 PM" />
              <DetailRow label="Repeats">
                <EntityPill glyph={Repeat}>Every week</EntityPill>
              </DetailRow>
              <DetailRow label="Calendar">
                <EntityPill entity={{ type: 'event', title: 'Work', color: 'blue' }} />
              </DetailRow>
              <DetailRow label="Location">
                <EntityPill glyph={MapPin}>Room 4B</EntityPill>
              </DetailRow>
            </DetailRows>
            <SheetDivider />
            <p style={{ margin: 0, color: 'var(--foreground)', font: body }}>
              Walk through the mockups and agree what ships in the first milestone.
            </p>
            <DetailSection title="Event note" style={{ gap: 8 }}>
              <AddSlot>Add a note</AddSlot>
            </DetailSection>
            <DetailSection
              title="Linked tasks"
              count={1}
              action={
                <Button size="xs" icon={Plus}>
                  Add
                </Button>
              }
            >
              <div>
                <LinkedTaskRow
                  task={{
                    title: 'Create user interface mockups',
                    status: TaskStatus.NOT_STARTED,
                    dueDate: null,
                  }}
                />
              </div>
            </DetailSection>
          </SheetBody>
          <SheetFooter>
            <Button variant="destructive-ghost" size="sm" icon={Trash2}>
              Delete event
            </Button>
          </SheetFooter>
        </>
      }
    >
      <Grid selected="design" />
    </CalendarScreen>
  ),
};
