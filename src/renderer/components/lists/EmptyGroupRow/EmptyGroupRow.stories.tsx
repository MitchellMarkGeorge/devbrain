import type { Meta, StoryObj } from '@storybook/react-vite';
import { Projects } from '../../ui/icons';
import { GroupHeading } from '../GroupHeading';
import { TaskRow } from '../TaskRow';
import { SAMPLE_TASKS } from '../TaskRow/fixtures';
import { EmptyGroupRow } from './EmptyGroupRow';

const meta = {
  title: 'Lists/EmptyGroupRow',
  component: EmptyGroupRow,
  args: { children: 'No tasks in ML Platform', onAdd: () => {} },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 880 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EmptyGroupRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** In place, under its group's band, its text in line with the rows' titles above. */
export const InAGroup: Story = {
  name: 'In a group',
  render: (args) => (
    <div>
      <GroupHeading label="Auth Overhaul" icon={Projects} color="blue" count={1} />
      <div role="grid" aria-label="Auth Overhaul">
        <TaskRow task={SAMPLE_TASKS[0]} />
      </div>
      <GroupHeading label="ML Platform" icon={Projects} color="pink" count={0} />
      <EmptyGroupRow {...args} />
    </div>
  ),
};
export const InAGroupDark: Story = {
  ...InAGroup,
  name: 'In a group (dark)',
  globals: { theme: 'dark' },
};
export const InAGroupLight: Story = {
  ...InAGroup,
  name: 'In a group (light)',
  globals: { theme: 'light' },
};
