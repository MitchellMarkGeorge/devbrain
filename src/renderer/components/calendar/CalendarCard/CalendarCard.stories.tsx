import { useEffect, type ReactElement, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import { Attendees, Check, Meeting, Notes, Scheduled, Time } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { ColourBar } from '../../ui/ColourBar';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { SwatchDot } from '../../ui/SwatchDot';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { StatusIcon } from '../../entities/StatusIcon';
import { AllDayEvent, EventBlock } from '../EventBlock';
import { CalendarCard, CalendarCardRow } from './CalendarCard';

const meta = {
  title: 'Calendar/CalendarCard',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => {};

function EventCardContent() {
  return (
    <CalendarCard
      glyph={<ColourBar color="green" height={16} />}
      title="Mitchell / Jesse 1:1"
      when={
        <>
          Today, 10:30 – 11:00 AM · <b>In 1h 44m</b> · Every Monday
        </>
      }
      actions={
        <Button size="sm" icon={Meeting}>
          Join
        </Button>
      }
      onOpen={noop}
      onClose={noop}
    >
      <CalendarCardRow icon={Attendees}>Mitchell, Jesse</CalendarCardRow>
      <CalendarCardRow icon={<SwatchDot color="green" />}>Work</CalendarCardRow>
      <CalendarCardRow icon={<StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />}>
        Implement OAuth2 PKCE flow
      </CalendarCardRow>
      <CalendarCardRow icon={Notes}>Note from last week</CalendarCardRow>
    </CalendarCard>
  );
}

function TaskCardContent() {
  return (
    <CalendarCard
      glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />}
      title="Refresh token rotation"
      when={
        <>
          In progress · Due <b>tomorrow</b> · 2h scheduled
        </>
      }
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
      onOpen={noop}
      onClose={noop}
    >
      <CalendarCardRow icon={<ProviderLogo provider="linear" size={14} />}>ENG-133</CalendarCardRow>
      <CalendarCardRow icon={<SwatchDot color="blue" />}>Auth Overhaul</CalendarCardRow>
      <CalendarCardRow icon={<PriorityIcon priority={TaskPriority.HIGH} size={14} />}>
        High
      </CalendarCardRow>
      <CalendarCardRow icon={Time}>Tue 10 – 12 PM, Wed 10 – 11:30 AM</CalendarCardRow>
    </CalendarCard>
  );
}

/** The card open beside what was clicked, ringed: as the page draws it, in a `Popover`. */
function Opened({
  trigger,
  card,
  width,
}: {
  trigger: ReactElement;
  card: ReactElement;
  width: number;
}) {
  return (
    <div style={{ height: 380, padding: 40, background: 'var(--panel)' }}>
      <div style={{ width }}>
        <Popover defaultOpen modal={false}>
          <PopoverTrigger render={trigger} nativeButton={false} />
          <PopoverContent
            size="auto"
            side="right"
            align="start"
            sideOffset={8}
            initialFocus={false}
          >
            {card}
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

const eventBlock = (
  <EventBlock
    title="Mitchell / Jesse 1:1"
    color="green"
    size="compact"
    appearance="selected"
    style={{ height: 22 }}
  />
);
const taskPill = (
  <AllDayEvent
    title="Refresh token rotation"
    kind="task"
    status={TaskStatus.IN_PROGRESS}
    appearance="selected"
  />
);

/** An event's card: what and when (how soon in the today colour), who, the calendar, its task and note; Join, Open ↵ */
export const EventCard: Story = {
  name: 'An event’s card',
  render: () => <Opened trigger={eventBlock} card={<EventCardContent />} width={156} />,
  globals: { theme: 'dark' },
};

export const EventCardLight: Story = {
  name: 'An event’s card (light)',
  render: () => <Opened trigger={eventBlock} card={<EventCardContent />} width={156} />,
  globals: { theme: 'light' },
};

/** A task's card: its status, due date and time scheduled; key, project, priority, times; Mark done, Schedule, Open ↵ */
export const TaskCard: Story = {
  name: 'A task’s card',
  render: () => <Opened trigger={taskPill} card={<TaskCardContent />} width={156} />,
  globals: { theme: 'dark' },
};

export const TaskCardLight: Story = {
  name: 'A task’s card (light)',
  render: () => <Opened trigger={taskPill} card={<TaskCardContent />} width={156} />,
  globals: { theme: 'light' },
};

/**
 * Reduced motion: the durations at 0ms, as under `prefers-reduced-motion`. The card appears and
 * goes at once, in the same place; the block's ring is there at once.
 */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  render: () => (
    <WithoutMotion>
      <Opened trigger={eventBlock} card={<EventCardContent />} width={156} />
    </WithoutMotion>
  ),
  globals: { theme: 'dark' },
};

/** Every duration at 0ms on the document, as `prefers-reduced-motion` sets them (the card is portalled). */
function WithoutMotion({ children }: { children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement.style;
    const names = ['instant', 'fast', 'normal', 'medium', 'slow'].map((d) => `--duration-${d}`);
    names.forEach((name) => root.setProperty(name, '0ms'));
    return () => names.forEach((name) => root.removeProperty(name));
  }, []);
  return children;
}
