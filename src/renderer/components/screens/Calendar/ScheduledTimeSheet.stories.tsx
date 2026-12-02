import type { Meta, StoryObj } from '@storybook/react-vite';
import type { EventInput } from '@fullcalendar/react';
import { ArrowRight, CalendarDays, MapPin, Plus, Repeat, Trash2 } from 'lucide-react';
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
import { Icon } from '../../ui/Icon';
import { ProgressRing } from '../../ui/ProgressRing';
import { SheetBody, SheetDivider, SheetFooter, SheetHeader, SheetItemTitle } from '../../ui/Sheet';
import { CalendarScreen } from './CalendarScreen';
import { NOW, SCHEDULED_TIME, TASKS_DUE_UNSCHEDULED, WEEK_EVENTS } from './data';

/**
 * One rule for everything on the grid: a click opens it in the sheet, where its Date and Time are
 * changed in place and removing it is the sheet's footer. A scheduled time opens the task's sheet
 * at that time; an event opens its own.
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
 * on the grid. Its day and time are rows over the task's own, Scheduled and Time, a divider under
 * them, changed in place; Unschedule is the footer. It names that one time only, as an event's sheet names one
 * event. The rest is the task's sheet as anywhere.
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
              <DetailRow label="Scheduled">
                <EntityPill>Tue, Jun 23</EntityPill>
              </DetailRow>
              <TimeRow start="10:00 AM" end="12:00 PM" />
            </DetailRows>
            <SheetDivider />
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
          <SheetFooter>
            <Button variant="destructive-ghost" size="sm" icon={Trash2}>
              Unschedule
            </Button>
          </SheetFooter>
        </>
      }
    >
      <Grid selected="b-refresh-1" />
    </CalendarScreen>
  ),
};

/** An event in the same place: Date and Time first, Delete event in the same footer. */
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
