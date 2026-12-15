import type { Meta, StoryObj } from '@storybook/react-vite';
import { EntityPill } from '../../entities/EntityPill';
import { PROJECT_STATUS_LABELS, ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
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

/**
 * As the Projects page draws it: `onOpen` makes the name the button that opens the project,
 * stretched over the card, so the status pill (a menu's trigger there) is a control of its own
 * beside it. A click anywhere else on the card, or Enter on the name, opens it.
 */
export const OpensFromItsName: Story = {
  name: 'Opens from its name',
  args: {
    onOpen: () => {},
    statusPill: (
      <EntityPill
        interactive
        glyph={<ProjectStatusIcon status={AUTH_OVERHAUL.project.status} size={12} decorative />}
      >
        {PROJECT_STATUS_LABELS[AUTH_OVERHAUL.project.status]}
      </EntityPill>
    ),
  },
};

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
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
};
