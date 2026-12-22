import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import { StatusIcon } from '../../entities/StatusIcon';
import { GroupHeading } from '../GroupHeading';
import { TaskList, type TaskListGroup } from '../TaskList';
import { SAMPLE_TASKS } from '../TaskRow/fixtures';
import { GroupLoadError } from './GroupLoadError';

const meta = {
  title: 'Lists/GroupLoadError',
  component: GroupLoadError,
  args: { noun: 'tasks', onRetry: () => undefined },
} satisfies Meta<typeof GroupLoadError>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** While Retry reads the group again */
export const Retrying: Story = { args: { retrying: true } };

/**
 * In a grouped list: the group whose read failed keeps its heading, with the line in place of its
 * rows; the groups around it are as they were.
 */
export const InAList: Story = {
  name: 'In a grouped list',
  decorators: [
    (Story) => (
      <div style={{ height: 360, width: 880 }}>
        <Story />
      </div>
    ),
  ],
  render: (args) => {
    const groups: TaskListGroup[] = [
      {
        id: 'in-progress',
        heading: (
          <GroupHeading
            label="In progress"
            icon={<StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />}
            color="var(--status-in-progress)"
            count={2}
          />
        ),
        tasks: [SAMPLE_TASKS[0], SAMPLE_TASKS[3]],
      },
      {
        id: 'not-started',
        heading: (
          <GroupHeading
            label="Not started"
            icon={<StatusIcon status={TaskStatus.NOT_STARTED} size={14} />}
          />
        ),
        tasks: [],
        footer: <GroupLoadError {...args} />,
      },
      {
        id: 'completed',
        heading: (
          <GroupHeading
            label="Completed"
            icon={<StatusIcon status={TaskStatus.COMPLETED} size={14} />}
            color="var(--status-completed)"
            count={1}
          />
        ),
        tasks: [{ ...SAMPLE_TASKS[1], status: TaskStatus.COMPLETED }],
      },
    ];
    return <TaskList groups={groups} />;
  },
};
