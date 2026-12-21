import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import { CalendarDate, Projects, Add } from '../icons';
import { Flex, Stack } from '../../layout/Flex';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../ProgressRing';
import { StatusIcon } from '../../entities/StatusIcon';
import { Badge } from './Badge';

const meta = {
  title: 'UI/Badge',
  component: Badge,
  args: { children: 'In progress', variant: 'outline' },
  argTypes: {
    variant: {
      control: 'inline-radio',
      options: ['outline', 'subtle', 'default', 'secondary', 'destructive'],
    },
    size: { control: 'inline-radio', options: ['default', 'sm'] },
    muted: { control: 'boolean' },
    interactive: { control: 'boolean' },
    prefix: { control: 'text' },
    barColor: {
      control: 'select',
      options: [undefined, 'red', 'amber', 'green', 'blue', 'indigo', 'pink'],
    },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <Badge variant="outline">Outline</Badge>
      <Badge variant="subtle" icon={CalendarDate}>
        Subtle
      </Badge>
      <Badge variant="default">Default</Badge>
      <Badge variant="secondary">Secondary</Badge>
      <Badge variant="destructive">Destructive</Badge>
    </Flex>
  ),
};

/**
 * The property pills: an icon node, a prefix, muted "+ Add" pills, an event bar, and a suffix kept
 * whole when the label is cut
 */
export const Properties: Story = {
  render: () => (
    <Stack gap="3">
      <Flex gap="2" wrap="wrap">
        <Badge icon={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>In progress</Badge>
        <Badge icon={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>High</Badge>
        <Badge icon={CalendarDate} prefix="Due">
          Jul 1
        </Badge>
        <Badge icon={Projects} iconColor="blue">
          Website redesign
        </Badge>
        <Badge icon={<ProgressRing value={3} total={12} size={12} />}>25%, 3 of 12 done</Badge>
      </Flex>
      <Flex gap="2" wrap="wrap">
        <Badge barColor="green" prefix="Linked to">
          Mitchell / Jesse 1:1
        </Badge>
        <Badge icon={Add} muted interactive>
          Add start date
        </Badge>
      </Flex>
      {/* a suffix is kept when a narrow column cuts the label */}
      <div style={{ width: 150 }}>
        <Badge icon={CalendarDate} suffix="+1" interactive>
          Tue, Dec 15, 12:30 PM
        </Badge>
      </div>
    </Stack>
  ),
};

/** An interactive badge is a button: its fill and edge step up on hover, and it takes the focus ring */
export const Interactive: Story = {
  args: { interactive: true, icon: Projects, iconColor: 'indigo', children: 'DevBrain app' },
};

export const Truncated: Story = {
  args: {
    icon: Projects,
    children: 'A project with a name far too long to fit in a single pill',
  },
};

/** The pill at 24px and, in a list row or a card, 22px (`size="sm"`) */
export const Sizes: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <Badge icon={Projects} iconColor="blue">
        Website redesign
      </Badge>
      <Badge size="sm" icon={Projects} iconColor="blue">
        Website redesign
      </Badge>
    </Flex>
  ),
};

/** Reduced motion: an interactive pill no longer shrinks while pressed */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
  args: { interactive: true, icon: Projects, iconColor: 'indigo', children: 'DevBrain app' },
};
