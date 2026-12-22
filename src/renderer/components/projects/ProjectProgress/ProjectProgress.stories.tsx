import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectProgress, type ProjectProgressProps } from './ProjectProgress';

const stats = (
  numOfCompleted: number,
  numOfInProgress: number,
  numOfNotStarted: number,
): ProjectProgressProps['stats'] => ({
  numOfCompleted,
  numOfInProgress,
  numOfNotStarted,
  totalTasks: numOfCompleted + numOfInProgress + numOfNotStarted,
});

const meta = {
  title: 'Projects/ProjectProgress',
  component: ProjectProgress,
  args: { stats: stats(3, 2, 7), onOpenStatus: () => {} },
  decorators: [
    (Story) => (
      <div style={{ width: 'var(--detail-rail-width)' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProjectProgress>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Completed keeps its row at zero: it says why the ring is empty. */
export const NoneCompleted: Story = { args: { stats: stats(0, 2, 4) } };

/** The statuses with no tasks have no row; the height stays. */
export const AllCompleted: Story = { args: { stats: stats(12, 0, 0) } };

/** Three digit counts fit beside the ring in the rail's width. */
export const LargeCounts: Story = { args: { stats: stats(128, 14, 106) } };
