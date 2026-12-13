import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import { storyDay } from '../../lib/story-dates';
import { sampleLinear } from '../TaskRow/fixtures';
import { LinkedTaskRow } from './LinkedTaskRow';

const meta = {
  title: 'Lists/LinkedTaskRow',
  component: LinkedTaskRow,
  args: {
    task: {
      title: 'Write PKCE migration guide',
      status: TaskStatus.NOT_STARTED,
      dueDate: storyDay(2),
    },
    onStatusChange: () => {},
    onOpen: () => {},
  },
  decorators: [
    (Story) => (
      <div style={{ width: 280 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LinkedTaskRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Hover: Story = { args: { state: 'hover' } };
export const Focus: Story = { args: { state: 'focus' } };

/** A synced task: its key as a source pill before the date, and its status the icon alone. */
export const Synced: Story = {
  args: {
    task: {
      title: 'Implement OAuth2 PKCE flow',
      status: TaskStatus.IN_PROGRESS,
      dueDate: storyDay(0),
      external: sampleLinear('ENG-124'),
    },
  },
};

/**
 * A sheet's Linked tasks: later, due today, overdue (its date in red), synced (its status icon
 * opens no menu), completed
 */
export const Panel: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 348 }}>
        <Story />
      </div>
    ),
  ],
  render: () => (
    <div>
      <LinkedTaskRow
        task={{
          title: 'Create user interface mockups',
          status: TaskStatus.NOT_STARTED,
          dueDate: storyDay(8),
        }}
      />
      <LinkedTaskRow
        task={{
          title: 'Write PKCE migration guide',
          status: TaskStatus.NOT_STARTED,
          dueDate: storyDay(0),
        }}
      />
      <LinkedTaskRow
        task={{
          title: 'Audit token storage',
          status: TaskStatus.NOT_STARTED,
          dueDate: storyDay(-3),
        }}
      />
      <LinkedTaskRow
        task={{
          title: 'Rotate the webhook signing secret',
          status: TaskStatus.IN_PROGRESS,
          dueDate: storyDay(3),
          external: sampleLinear('ENG-150'),
        }}
      />
      <LinkedTaskRow
        task={{
          title: 'Generate code verifier',
          status: TaskStatus.COMPLETED,
          dueDate: storyDay(-6),
        }}
      />
    </div>
  ),
};
