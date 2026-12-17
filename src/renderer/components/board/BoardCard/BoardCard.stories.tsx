import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import { storyDay } from '../../lib/story-dates';
import {
  sampleEventLink,
  sampleLinear,
  sampleNoteLink,
  sampleParent,
  sampleProject,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import { BoardCard } from './BoardCard';

const task = sampleTask({
  title: 'Ship the onboarding flow',
  status: TaskStatus.IN_PROGRESS,
  priority: TaskPriority.HIGH,
  external: sampleLinear('ENG-124'),
  link: sampleEventLink('Mitchell / Jesse 1:1', 'indigo'),
  project: sampleProject('DevBrain 1.0', 'blue'),
  subtaskProgress: { completed: 3, total: 4 },
  dueDate: storyDay(0),
});

const meta = {
  title: 'Board/BoardCard',
  component: BoardCard,
  args: { task },
  argTypes: { state: { control: 'inline-radio', options: [undefined, 'hover', 'focus'] } },
  decorators: [
    (Story) => (
      // a row is a grid's: drawn alone, it is in one
      <div role="grid" aria-label="Tasks" style={{ width: 300 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof BoardCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** On a project's board, where every task is that project's, the card leaves its project pill off. */
export const WithoutProject: Story = {
  name: 'Without project pill',
  args: { showProject: false },
};

/** A synced task with no link: its source and project pills */
export const SourceOnly: Story = {
  args: {
    task: sampleTask({
      title: 'Fix calendar sync for recurring events',
      priority: TaskPriority.MEDIUM,
      external: sampleLinear('ENG-131'),
      project: sampleProject('Calendar', 'green'),
      dueDate: storyDay(10),
    }),
  },
};

/** A local task linked to a note, overdue: its date in red */
export const LinkedNote: Story = {
  args: {
    task: sampleTask({
      title: 'Write the Q4 planning doc',
      status: TaskStatus.IN_PROGRESS,
      link: sampleNoteLink('Q4 planning notes'),
      project: sampleProject('Planning', 'amber'),
      dueDate: storyDay(-3),
    }),
  },
};

/**
 * A subtask: its parent's pill first, as on its row, since the board shows it as a card of its own,
 * often in another column than its parent's
 */
export const Subtask: Story = {
  args: {
    task: sampleTask({
      title: 'Write the migration guide',
      status: TaskStatus.IN_PROGRESS,
      priority: TaskPriority.MEDIUM,
      parentTask: sampleParent('Ship the onboarding flow', TaskStatus.NOT_STARTED),
      project: sampleProject('DevBrain 1.0', 'blue'),
      dueDate: storyDay(2),
    }),
  },
};

/** A local task with no links has no pills */
export const Local: Story = {
  args: { task: sampleTask({ title: 'Renew the domain', priority: TaskPriority.MEDIUM }) },
};

/** Long names wrap onto another line of pills, and a name too long for the card ellipsises */
export const ManyPills: Story = {
  args: {
    task: sampleTask({
      title: 'Migrate the calendar sync to the new provider API',
      status: TaskStatus.IN_PROGRESS,
      priority: TaskPriority.HIGH,
      external: sampleLinear('ENG-212'),
      subtaskProgress: { completed: 1, total: 5 },
      link: sampleEventLink('Platform planning with the calendar and integrations teams', 'pink'),
      project: sampleProject('Integrations', 'indigo'),
      dueDate: storyDay(-3),
    }),
  },
};

export const Hover: Story = { args: { state: 'hover' } };
/** The task open in the sheet beside the board: lifted off its lane, as the calendar lifts its item */
export const Open: Story = { args: { open: true } };
export const Focus: Story = { args: { state: 'focus' } };

/** Completed: the card goes darker and keeps its priority */
export const Completed: Story = {
  args: {
    task: {
      ...task,
      status: TaskStatus.COMPLETED,
      subtaskProgress: { completed: 4, total: 4 },
      dueDate: storyDay(-1),
    },
  },
};

/**
 * A card without a due date: nothing at rest; "Set due date" at the end of the meta line while
 * pointed at or focused.
 */
export const NoDueDate: Story = {
  name: 'No due date',
  args: {
    task: { ...task, dueDate: null, external: null },
    state: 'hover',
    onDueDateChange: () => {},
  },
};

/**
 * Rest, hover, selected (its checkbox ticked), open in the sheet (lifted off its lane), focus,
 * then lifted and its place while dragged.
 */
export const States: Story = {
  render: (args) => (
    <div style={{ display: 'grid', gap: 12, padding: 12, background: 'var(--board-lane)' }}>
      <BoardCard {...args} />
      <BoardCard {...args} state="hover" onSelect={() => {}} />
      <BoardCard {...args} selected selecting onSelect={() => {}} />
      <BoardCard {...args} open />
      <BoardCard {...args} state="focus" />
      <BoardCard {...args} lifted />
      <BoardCard {...args} placeholder />
    </div>
  ),
};
export const StatesDark: Story = { ...States, name: 'States (dark)', globals: { theme: 'dark' } };
export const StatesLight: Story = {
  ...States,
  name: 'States (light)',
  globals: { theme: 'light' },
};

/** Every card shows its priority; an undated one shows it alone on the meta line. */
export const NoPriorityNoDate: Story = {
  name: 'Medium priority, no date',
  args: { task: { ...task, priority: TaskPriority.MEDIUM, dueDate: null } },
};

/** Reduced motion: a lifted card is lifted at once, with no growing or tilting. */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  args: { lifted: true },
  globals: { motion: 'reduce' },
};
