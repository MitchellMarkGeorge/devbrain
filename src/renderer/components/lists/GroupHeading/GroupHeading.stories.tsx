import { useState } from 'react';
import { TaskPriority, TaskStatus } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Calendar, Alert, Time, Notes, Projects, Minus } from '../../ui/icons';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { GroupHeading, GroupHeadingSkeleton } from './GroupHeading';

const meta = {
  title: 'Lists/GroupHeading',
  component: GroupHeading,
  args: {
    label: 'Auth Overhaul',
    icon: Projects,
    color: 'blue',
    count: 12,
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 880 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof GroupHeading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The "+" at the band's end adds a task to the group; date groups leave it out. */
export const WithAdd: Story = { args: { onAddTask: () => {} } };

/** A group that is only a date (the notes' Today, Yesterday): no glyph, and no "+". */
export const DateOnly: Story = {
  render: () => (
    <GroupHeading label="Yesterday" icon={null} count={3} onCollapsedChange={() => {}} />
  ),
};

/**
 * One heading per way the list groups: project, status, priority, due date, linked event or note.
 * Every band is the same neutral fill; a group's colour is only on its 14px glyph or bar.
 */
export const Kinds: Story = {
  render: () => (
    <div>
      <GroupHeading label="Auth Overhaul" icon={Projects} color="blue" count={12} />
      <GroupHeading
        label="In progress"
        icon={<StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />}
        color="var(--status-in-progress)"
        count={3}
      />
      <GroupHeading
        label="Not started"
        icon={<StatusIcon status={TaskStatus.NOT_STARTED} size={14} />}
        count={2}
      />
      <GroupHeading
        label="High"
        icon={<PriorityIcon priority={TaskPriority.HIGH} size={14} />}
        color="var(--priority-high)"
        count={3}
      />
      <GroupHeading label="No priority" icon={Minus} count={1} />
      <GroupHeading label="Overdue" icon={Alert} color="var(--status-overdue)" count={2} />
      <GroupHeading label="Today" icon={Time} color="var(--date-today)" count={1} />
      <GroupHeading label="This week" icon={Calendar} count={3} />
      <GroupHeading label="Mitchell / Jesse 1:1" subtitle="Today, 10:00 AM" bar="green" count={1} />
      <GroupHeading label="PKCE design notes" icon={Notes} count={1} />
    </div>
  ),
};

export const Collapsible: Story = {
  render: function Render(args) {
    const [collapsed, setCollapsed] = useState(false);
    return (
      <GroupHeading
        {...args}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        onAddTask={() => {}}
      />
    );
  },
};

export const Collapsed: Story = { args: { collapsed: true, onCollapsedChange: () => {} } };

/** The kinds in dark and light, for side-by-side checks. */
export const KindsDark: Story = {
  name: 'Kinds (dark)',
  globals: { theme: 'dark' },
  render: Kinds.render,
};
export const KindsLight: Story = {
  name: 'Kinds (light)',
  globals: { theme: 'light' },
  render: Kinds.render,
};

/** Reduced motion: the chevron turns at once as the group folds. */
export const ReducedMotion: Story = {
  ...Collapsible,
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
};

/** `GroupHeadingSkeleton`: the band while a grouped list loads, its glyph, label and count as bars */
export const Skeleton: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', width: 480 }}>
      <GroupHeadingSkeleton labelWidth={88} />
      <GroupHeadingSkeleton labelWidth={72} />
    </div>
  ),
};
