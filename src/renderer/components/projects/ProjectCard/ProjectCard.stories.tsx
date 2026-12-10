import type { Meta, StoryObj } from '@storybook/react-vite';
import { ReducedMotion } from '../../lib/story-motion';
import { ProjectCard } from './ProjectCard';
import { AUTH_OVERHAUL, SAMPLE_PROJECTS } from './fixtures';

const meta = {
  title: 'Projects/ProjectCard',
  component: ProjectCard,
  args: AUTH_OVERHAUL,
  decorators: [
    (Story) => (
      <div style={{ width: 300 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProjectCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Active: Story = {};
/** No description yet: "No description", held at two lines so cards in a row line up. */
export const NoDescription: Story = { args: SAMPLE_PROJECTS[3] };
export const OnHold: Story = { args: SAMPLE_PROJECTS[3] };
export const NotStarted: Story = { args: SAMPLE_PROJECTS[4] };
export const Completed: Story = { args: SAMPLE_PROJECTS[5] };
/** Before `projects.stats` loads: no progress yet. */
export const NoStats: Story = { args: { stats: undefined } };

/** The Projects cards view: columns of at least 300px, 16px apart */
export const Grid: Story = {
  decorators: [],
  render: () => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
        gap: 16,
        width: 1000,
      }}
    >
      {SAMPLE_PROJECTS.slice(0, 4).map((sample) => (
        <ProjectCard key={sample.project.title} {...sample} />
      ))}
    </div>
  ),
};

export const GridDark: Story = { ...Grid, name: 'Grid (dark)', globals: { theme: 'dark' } };
export const GridLight: Story = { ...Grid, name: 'Grid (light)', globals: { theme: 'light' } };

/** Reduced motion: the edge lifts on hover at once. */
export const ReducedMotionCheck: Story = {
  name: 'Reduced motion',
  render: (args) => (
    <ReducedMotion>
      <ProjectCard {...args} />
    </ReducedMotion>
  ),
};
