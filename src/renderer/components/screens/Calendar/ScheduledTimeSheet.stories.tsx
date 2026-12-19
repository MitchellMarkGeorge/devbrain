import type { Meta, StoryObj } from '@storybook/react-vite';
import { PropertyField, PropertyList } from '../../detail/PropertyRow';
import type { EventInput } from '@fullcalendar/react';
import {
  ArrowRight,
  Scheduled,
  CalendarDate,
  Place,
  Add,
  Repeat,
  Close,
  More,
} from '../../ui/icons';
import { TaskPriority, TaskStatus } from '@common/types';
import { CalendarView, calendarEventInput } from '../../calendar/CalendarView';
import { AddSlot } from '../../detail/AddSlot';
import { DetailSection } from '../../detail/DetailSection';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { LinkedTaskRow } from '../../lists/LinkedTaskRow';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { ProgressRing } from '../../ui/ProgressRing';
import { SheetBody, SheetDivider, SheetHeader, SheetItemTitle } from '../../ui/Sheet';
import { TaskComposerTrigger } from '../../detail/TaskComposer';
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
    <PropertyField label="Time">
      <EntityPill>{start}</EntityPill>
      <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
      <EntityPill>{end}</EntityPill>
    </PropertyField>
  );
}

// a task's Scheduled pill (the app's is `ScheduledPill`), its list drawn open, as a picker is: 13px
// rows of a time's day, its start and end, and its × (Unschedule); a hairline; the footer. In the
// sheet opened at a time it names that time and lists it alone. Anywhere else (`all`) it names the
// next one and "+1" for the other, lists both, and offers the free hours and Show on calendar.
function ScheduledTimes({ all = false }: { all?: boolean }) {
  const text = 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)';
  const row = {
    display: 'grid',
    gridTemplateColumns: 'subgrid',
    gridColumn: '1 / -1',
    alignItems: 'center',
    minHeight: 'var(--control-md)',
    padding: '0 var(--space-1) 0 var(--space-2)',
    borderRadius: 'var(--radius-lg)',
  } as const;
  const divider = (
    <div
      style={{ height: 1, margin: 'var(--space-1) var(--space-3)', background: 'var(--border)' }}
    />
  );
  const times = [
    { day: 'Tue, Jun 23', start: '10:00 AM', end: '12:00 PM' },
    { day: 'Thu, Jun 25', start: '2:00 PM', end: '3:00 PM' },
  ].slice(0, all ? 2 : 1);
  return (
    <Popover defaultOpen>
      <PopoverTrigger
        render={<EntityPill interactive glyph={Scheduled} suffix={all ? '+1' : undefined} />}
      >
        Tue, Jun 23, 10:00 AM
      </PopoverTrigger>
      <PopoverContent size="auto" initialFocus={false} aria-label="Scheduled times">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, max-content) 1fr',
            columnGap: 'var(--space-1)',
            padding: 'var(--space-1) var(--space-1) 0',
          }}
        >
          {times.map((time) => (
            <div key={time.day} style={row}>
              <span
                style={{ marginRight: 'var(--space-2)', color: 'var(--foreground)', font: text }}
              >
                {time.day}
              </span>
              <EntityPill interactive>{time.start}</EntityPill>
              <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
              <EntityPill interactive>{time.end}</EntityPill>
              <IconButton
                size="sm"
                tone="muted"
                icon={Close}
                label="Unschedule"
                style={{ justifySelf: 'end', marginLeft: 'var(--space-2)' }}
              />
            </div>
          ))}
        </div>
        {/* the free hours Schedule time offers: one click schedules one */}
        {all && divider}
        {all &&
          [
            ['Today', '11:00 AM – 12:00 PM'],
            ['Tomorrow', '12:00 – 1:00 PM'],
          ].map(([day, hours]) => (
            <button
              key={day}
              type="button"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
                width: 'calc(100% - 2 * var(--space-1))',
                height: 'var(--control-md)',
                margin: '0 var(--space-1)',
                padding: '0 var(--space-2)',
                border: 'none',
                borderRadius: 'var(--radius-lg)',
                background: 'none',
                color: 'var(--foreground)',
                font: text,
              }}
            >
              <Icon icon={Add} style={{ color: 'var(--muted-foreground)' }} />
              <span style={{ flex: 1, textAlign: 'start' }}>{day}</span>
              <span
                style={{
                  paddingLeft: 'var(--space-4)',
                  color: 'var(--muted-foreground)',
                  fontSize: 'var(--text-xs)',
                }}
              >
                {hours}
              </span>
            </button>
          ))}
        {divider}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-1)',
            minHeight: 'var(--control-lg)',
            padding: '0 var(--space-2) var(--space-1)',
          }}
        >
          <Button size="sm" variant="ghost" icon={CalendarDate}>
            Pick on the week…
          </Button>
          {all && (
            <Button size="sm" variant="ghost" style={{ marginLeft: 'auto' }}>
              Show on calendar
            </Button>
          )}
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
 * the time clicked. It opens that time alone (drawn open here): its day, its start and end changed
 * in place, and Unschedule; then Pick on the week…, which opens Schedule time's dialog, where the
 * task's other times are. There is no footer: Unschedule removes the time, not the task shown.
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
            <PropertyList>
              <PropertyField label="Status">
                <EntityPill glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
                  In progress
                </EntityPill>
              </PropertyField>
              <PropertyField label="Priority">
                <EntityPill glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
                  High
                </EntityPill>
              </PropertyField>
              <PropertyField label="Dates">
                <EntityPill glyph={CalendarDate}>Jun 23</EntityPill>
              </PropertyField>
              <PropertyField label="Project">
                <EntityPill entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
              </PropertyField>
              <PropertyField label="Scheduled">
                <ScheduledTimes />
              </PropertyField>
            </PropertyList>
            <SheetDivider />
            <p style={{ margin: 0, color: 'var(--foreground)', font: body }}>
              Rotate refresh tokens on every use, and revoke the family when an old one is replayed.
            </p>
            <DetailSection
              title="Subtasks"
              glyph={<ProgressRing value={1} total={2} size={12} />}
              count="1/2"
              action={
                <Button size="sm" icon={Add}>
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

/** An event in the same place: Date and Time first, Delete event in its "…". */
export const AnEvent: Story = {
  name: 'An event',
  render: () => (
    <CalendarScreen
      view="week"
      sheet={
        <>
          <SheetHeader actions={<IconButton tone="muted" icon={More} label="More actions" />}>
            Event
          </SheetHeader>
          <SheetBody>
            <SheetItemTitle barColor="blue">Design Review</SheetItemTitle>
            <PropertyList>
              <PropertyField label="Date">
                <EntityPill glyph={CalendarDate}>Mon, Jun 22</EntityPill>
              </PropertyField>
              <TimeRow start="1:00 PM" end="2:00 PM" />
              <PropertyField label="Repeats">
                <EntityPill glyph={Repeat}>Every week</EntityPill>
              </PropertyField>
              <PropertyField label="Calendar">
                <EntityPill entity={{ type: 'event', title: 'Work', color: 'blue' }} />
              </PropertyField>
              <PropertyField label="Location">
                <EntityPill glyph={Place}>Room 4B</EntityPill>
              </PropertyField>
            </PropertyList>
            <SheetDivider />
            <p style={{ margin: 0, color: 'var(--foreground)', font: body }}>
              Walk through the mockups and agree what ships in the first milestone.
            </p>
            <DetailSection spacing="page" tone="quiet" title="Note">
              <AddSlot>Add a note</AddSlot>
            </DetailSection>
            <DetailSection spacing="page" tone="quiet" title="Tasks" count={1}>
              <div>
                <LinkedTaskRow
                  task={{
                    title: 'Create user interface mockups',
                    status: TaskStatus.NOT_STARTED,
                    dueDate: null,
                  }}
                />
              </div>
              <TaskComposerTrigger>Add task</TaskComposerTrigger>
            </DetailSection>
          </SheetBody>
        </>
      }
    >
      <Grid selected="design" />
    </CalendarScreen>
  ),
};

/**
 * The same pill away from the calendar (a task's page, its sheet on a list): it names the next
 * time and counts the others ("+1"), and lists every time, then the free hours to take, then Pick
 * on the week… and Show on calendar.
 */
export const EveryTime: Story = {
  name: 'A task’s times',
  parameters: { layout: 'padded' },
  render: () => (
    <div style={{ minHeight: 240 }}>
      <ScheduledTimes all />
    </div>
  ),
};
