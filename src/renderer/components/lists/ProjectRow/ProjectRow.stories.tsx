import type { Meta, StoryObj } from '@storybook/react-vite';
import { LinkState, Provider } from '@common/types';
import { storyAgo } from '../../lib/story-dates';
import { AUTH_OVERHAUL, SAMPLE_PROJECTS } from '../../projects/ProjectCard/fixtures';
import { ProjectRow } from './ProjectRow';
import { ProjectRowSkeleton } from './ProjectRowSkeleton';

const meta = {
  title: 'Lists/ProjectRow',
  component: ProjectRow,
  args: { ...AUTH_OVERHAUL, onSelect: () => {} },
  decorators: [
    (Story) => (
      // a row is a grid's: drawn alone, it is in one
      <div role="grid" aria-label="Projects" style={{ maxWidth: 1152 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProjectRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Hover: Story = { args: { state: 'hover' } };

/** Each status, from core's projects and their stats; a completed one shows when it was done. */
export const Statuses: Story = {
  render: () => (
    <div>
      {SAMPLE_PROJECTS.slice(1).map((sample) => (
        <ProjectRow key={sample.project.title} {...sample} />
      ))}
    </div>
  ),
};

/** A project synced from Linear shows where it comes from right after its name, as a task's key. */
export const Synced: Story = {
  args: {
    project: {
      ...AUTH_OVERHAUL.project,
      external: {
        provider: Provider.LINEAR,
        state: LinkState.SYNCED,
        key: null,
        url: 'https://linear.app/devbrain/project/auth-overhaul',
        statusLabel: 'In Progress',
        priorityLabel: null,
        lastSyncedAt: storyAgo(3),
      },
    },
  },
};

/** Without a due date the date column reads "No date". */
export const NoDate: Story = {
  args: { project: { ...AUTH_OVERHAUL.project, dueDate: null } },
};

/** Pointed at, selected (joined with its selected neighbour) and focused, then at rest. */
export const States: Story = {
  render: () => (
    <div>
      <ProjectRow {...SAMPLE_PROJECTS[0]} state="hover" onSelect={() => {}} />
      <ProjectRow {...SAMPLE_PROJECTS[1]} selected selecting joinNext onSelect={() => {}} />
      <ProjectRow {...SAMPLE_PROJECTS[2]} selected selecting joinPrev onSelect={() => {}} />
      <ProjectRow {...SAMPLE_PROJECTS[3]} state="focus" selecting onSelect={() => {}} />
      <ProjectRow {...SAMPLE_PROJECTS[4]} selecting onSelect={() => {}} />
    </div>
  ),
};
export const StatesDark: Story = {
  name: 'States (dark)',
  globals: { theme: 'dark' },
  render: States.render,
};
export const StatesLight: Story = {
  name: 'States (light)',
  globals: { theme: 'light' },
  render: States.render,
};

/** Under a status group's heading the status pill is left out: the heading names it. */
export const WithoutStatus: Story = { name: 'Without status pill', args: { showStatus: false } };

/** Reduced motion: the checkbox and the fill change at once. */
export const ReducedMotion: Story = {
  ...States,
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
};

/** `ProjectRowSkeleton`: the projects while they load, the parts where a project's will be. */
export const Loading: Story = {
  render: (args) => (
    <div>
      <ProjectRowSkeleton titleWidth={160} />
      <ProjectRowSkeleton titleWidth={220} />
      <ProjectRow {...args} />
    </div>
  ),
};
