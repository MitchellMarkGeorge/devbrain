import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../../ui/Button';
import { Flex, Stack } from '../../layout/Flex';
import { Text } from '../../layout/Text';
import { TaskStatus } from '@common/types';
import { TASK_STATUS_LABELS } from '../../types';
import { StatusIcon } from './StatusIcon';

const STATUSES = [
  TaskStatus.NOT_STARTED,
  TaskStatus.IN_PROGRESS,
  TaskStatus.COMPLETED,
  TaskStatus.CANCELLED,
];

const meta = {
  title: 'Entities/StatusIcon',
  component: StatusIcon,
  args: { status: TaskStatus.IN_PROGRESS, size: 16 },
  argTypes: {
    status: { control: { type: 'select', labels: TASK_STATUS_LABELS }, options: STATUSES },
    size: { control: 'inline-radio', options: [12, 16, 24] },
  },
} satisfies Meta<typeof StatusIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Core's four statuses */
export const AllStatuses: Story = {
  render: () => (
    <Stack gap="3">
      {STATUSES.map((status) => (
        <Flex key={status} gap="2" align="center">
          <StatusIcon status={status} />
          <Text>{TASK_STATUS_LABELS[status]}</Text>
        </Flex>
      ))}
    </Stack>
  ),
};

/** 12px inside badges and pills */
export const Small: Story = {
  render: () => (
    <Flex gap="3" align="center">
      {STATUSES.map((status) => (
        <StatusIcon key={status} status={status} size={12} />
      ))}
    </Flex>
  ),
};

function CompletingDemo() {
  const [status, setStatus] = useState(TaskStatus.IN_PROGRESS);
  const done = status === TaskStatus.COMPLETED;
  return (
    <Flex gap="3" align="center">
      <StatusIcon status={status} size={24} />
      <Button
        size="sm"
        onClick={() => setStatus(done ? TaskStatus.IN_PROGRESS : TaskStatus.COMPLETED)}
      >
        {done ? 'Reopen' : 'Complete'}
      </Button>
    </Flex>
  );
}

/**
 * Completing, in place: an icon whose status turns to completed fills, the check growing from
 * `complete-scale` (60%) in `duration-normal`, with no overshoot. Reopening swaps the glyph back
 * at once, and a check drawn completed from the start (the stories above) doesn't move. Under
 * reduced motion (Storybook's Motion toolbar) the check is simply there.
 */
export const Completing: Story = { render: () => <CompletingDemo /> };
