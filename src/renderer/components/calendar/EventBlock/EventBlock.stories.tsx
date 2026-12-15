import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import { AllDayEvent, EventBlock, NowIndicator } from './EventBlock';

const meta = {
  title: 'Calendar/EventBlock',
  component: EventBlock,
  args: { title: 'Design Review', time: '10:00 – 11:00 AM', color: 'green', meeting: true },
  argTypes: {
    color: { control: 'select', options: ['red', 'amber', 'green', 'blue', 'indigo', 'pink'] },
    kind: { control: 'inline-radio', options: ['event', 'task', 'focus'] },
  },
  decorators: [
    (Story) => (
      <div style={{ width: 180 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EventBlock>;

export default meta;
type Story = StoryObj<typeof meta>;

/** kind=event: the calendar's colour as a soft tint, its bar at the start, no outline */
export const Default: Story = { args: { style: { height: 56 } }, globals: { theme: 'dark' } };

export const DefaultLight: Story = {
  name: 'Default (light)',
  args: { style: { height: 56 } },
  globals: { theme: 'light' },
};

/** Pointed at, its tint deepens (`event-tint-amount-hover`); its card open, it's lifted off the grid too */
export const States: Story = {
  name: 'Hover and selected',
  render: (args) => (
    <div style={{ display: 'grid', gap: 12 }}>
      <EventBlock {...args} style={{ height: 46 }} />
      <EventBlock {...args} appearance="hover" style={{ height: 46 }} />
      <EventBlock {...args} appearance="selected" style={{ height: 46 }} />
      <EventBlock
        {...args}
        kind="task"
        title="Write PKCE migration guide"
        meeting={false}
        appearance="selected"
        style={{ height: 46 }}
      />
    </div>
  ),
  globals: { theme: 'dark' },
};

export const StatesLight: Story = {
  ...States,
  name: 'Hover and selected (light)',
  globals: { theme: 'light' },
};

/**
 * The deepest tints, pointed at: amber, green and two of Google's own colours (Banana, Graphite).
 * The time is in `foreground`, as the secondary grey fell under 4.5:1 on them in dark
 */
export const DeepTints: Story = {
  name: 'Deep tints, pointed at',
  render: (args) => (
    <div style={{ display: 'grid', gap: 12 }}>
      {(['amber', 'green', '#fbd75b', '#e1e1e1'] as const).map((color) => (
        <EventBlock key={color} {...args} color={color} appearance="hover" style={{ height: 46 }} />
      ))}
    </div>
  ),
  globals: { theme: 'dark' },
};

export const DeepTintsLight: Story = {
  ...DeepTints,
  name: 'Deep tints, pointed at (light)',
  globals: { theme: 'light' },
};

/** Reduced motion (the `motion: reduce` toolbar global): the tint changes at once */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  args: { appearance: 'hover', style: { height: 46 } },
  globals: { theme: 'dark', motion: 'reduce' },
};

/** kind=task: a task scheduled on the grid, on the control surface with its status icon */
export const Task: Story = {
  args: { kind: 'task', status: TaskStatus.NOT_STARTED, style: { height: 56 } },
};

export const TaskLight: Story = { ...Task, name: 'Task (light)', globals: { theme: 'light' } };

/** Focus time: neutral, a grey bar and a dashed edge */
export const Focus: Story = {
  args: {
    kind: 'focus',
    title: 'Focus time',
    time: '10:00 AM – 12:00 PM',
    meeting: false,
    style: { height: 94 },
  },
};

/** You answered "maybe": a dashed edge in its colour, faded */
export const Tentative: Story = {
  args: {
    title: 'Hiring sync',
    time: '3:00 – 4:00 PM',
    color: 'amber',
    meeting: false,
    tentative: true,
    style: { height: 46 },
  },
};

/** 30 minutes (22px) and 15 minutes (16px): the title alone */
export const Compact: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 8 }}>
      <EventBlock
        title="Mitchell / Jesse 1:1"
        time="10:30 AM"
        color="green"
        size="compact"
        style={{ height: 22 }}
      />
      <EventBlock title="Daily Standup" color="green" size="compact" style={{ height: 16 }} />
    </div>
  ),
};

/** All-day events as the blocks' tint and bar, one in a synced calendar's #rrggbb, and out of office */
export const AllDay: Story = {
  globals: { theme: 'dark' },
  render: () => (
    <div style={{ display: 'grid', gap: 8, width: 360 }}>
      <AllDayEvent title="AWS Incubator Course" color="amber" />
      <AllDayEvent title="Holiday (Google calendar colour)" color="#039be5" />
      <AllDayEvent title="Out of office" kind="out-of-office" style={{ width: 116 }} />
    </div>
  ),
};

/** Tasks on the day they are due: pills on the control surface with their status, done ones grey */
export const AllDayTask: Story = {
  globals: { theme: 'dark' },
  render: () => (
    <div style={{ display: 'grid', gap: 8, width: 240 }}>
      <AllDayEvent title="Write PKCE migration guide" kind="task" />
      <AllDayEvent title="Refresh token rotation" kind="task" status={TaskStatus.IN_PROGRESS} />
      <AllDayEvent title="Review token rotation RFC" kind="task" status={TaskStatus.COMPLETED} />
      <AllDayEvent title="Remove legacy JWT middleware" kind="task" status={TaskStatus.CANCELLED} />
      <AllDayEvent
        title="Refresh token rotation (its card open)"
        kind="task"
        status={TaskStatus.IN_PROGRESS}
        appearance="selected"
      />
    </div>
  ),
};

export const AllDayLight: Story = {
  name: 'All day (light)',
  globals: { theme: 'light' },
  render: () => (
    <div style={{ display: 'grid', gap: 8, width: 360 }}>
      <AllDayEvent title="AWS Incubator Course" color="amber" />
      <AllDayEvent title="Holiday (Google calendar colour)" color="#039be5" />
      <AllDayEvent title="Write PKCE migration guide" kind="task" />
      <AllDayEvent title="Review token rotation RFC" kind="task" status={TaskStatus.COMPLETED} />
    </div>
  ),
};

/** A slice of a day column: faint hour lines, two events and the red now line */
export const InDayColumn: Story = {
  decorators: [],
  render: () => {
    const hour = 48;
    return (
      <div
        style={{
          position: 'relative',
          width: 124,
          height: hour * 4,
          backgroundImage: `repeating-linear-gradient(to bottom, var(--grid-line) 0 1px, transparent 1px ${hour}px)`,
        }}
      >
        <EventBlock
          title="Daily Standup"
          color="green"
          size="compact"
          style={{ position: 'absolute', top: 1, left: 3, right: 3, height: 16 }}
        />
        <EventBlock
          title="Design Review"
          time="10:00 – 11:00 AM"
          color="blue"
          style={{ position: 'absolute', top: hour + 1, left: 3, right: 3, height: hour - 2 }}
        />
        <NowIndicator style={{ position: 'absolute', top: hour * 2.6 }} />
      </div>
    );
  },
};
