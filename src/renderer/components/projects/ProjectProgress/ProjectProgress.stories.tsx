import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../../ui/Button';
import { ProjectProgress, type ProjectProgressProps } from './ProjectProgress';

const stats = (
  numOfCompleted: number,
  numOfInProgress: number,
  numOfNotStarted: number,
  numOfOverdue = 0,
): ProjectProgressProps['stats'] => ({
  numOfCompleted,
  numOfInProgress,
  numOfNotStarted,
  numOfOverdue,
  totalTasks: numOfCompleted + numOfInProgress + numOfNotStarted,
});

const meta = {
  title: 'Projects/ProjectProgress',
  component: ProjectProgress,
  args: { stats: stats(3, 2, 7), onOpenStatus: () => {}, onOpenOverdue: () => {} },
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

/** Overdue tasks: a last row in the column, only when there are some. */
export const Overdue: Story = { args: { stats: stats(18, 8, 12, 10) } };

/** Completed keeps its row at zero: it says why the ring is empty. */
export const NoneCompleted: Story = { args: { stats: stats(0, 2, 4) } };

/** The statuses with no tasks have no row; the height stays. */
export const AllCompleted: Story = { args: { stats: stats(12, 0, 0) } };

/** Three digit counts fit beside the ring in the rail's width. */
export const LargeCounts: Story = { args: { stats: stats(128, 14, 106, 11) } };

/** The ring sweeps up as it is drawn (Replay), and moves on as a task is completed. */
export const Motion: Story = {
  render: function MotionStory() {
    const [completed, setCompleted] = useState(3);
    const [run, setRun] = useState(0);
    return (
      <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
        <ProjectProgress
          key={run}
          stats={stats(completed, 2, Math.max(7 - (completed - 3), 0))}
          onOpenStatus={() => {}}
          onOpenOverdue={() => {}}
        />
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <Button onClick={() => setRun(run + 1)}>Replay</Button>
          <Button onClick={() => setCompleted(completed === 10 ? 0 : completed + 1)}>
            Complete a task
          </Button>
        </div>
      </div>
    );
  },
};

/** Under reduced motion the ring is simply there, at its value. */
export const ReducedMotion: Story = { ...Motion, globals: { motion: 'reduce' } };
