import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import { NoteCard } from '../../notes/NoteCard';
import { TaskRow } from '../../lists/TaskRow';
import { HomeCards, HomeSection } from './HomeSection';
import {
  sampleEventLink,
  sampleLinear,
  sampleProject,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import { storyAgo, storyDay } from '../../lib/story-dates';
import { sampleNote } from '../../notes/NoteCard/fixtures';
import type { TaskId } from '@common/ids';
import { HomeMeetingRow } from '../HomeRow';
import { SAMPLE_MEETINGS } from '../HomeRow/fixtures';

const meta = {
  title: 'Home/HomeSection',
  component: HomeSection,
  args: {
    title: 'Meetings',
    count: 4,
    link: 'Calendar',
    more: '1 more meeting today',
    children: null,
  },
  decorators: [
    (Story) => (
      <div style={{ width: 720, padding: 24 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HomeSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Three `HomeMeetingRow`s and the line for the rest, under the name, count and link. */
export const Meetings: Story = {
  render: (args) => (
    <HomeSection {...args}>
      {SAMPLE_MEETINGS.map((meeting, i) => (
        <HomeMeetingRow
          key={meeting.title}
          event={meeting}
          current={i === 0}
          onJoin={i === 0 ? () => {} : undefined}
        />
      ))}
    </HomeSection>
  ),
};

const TASKS = [
  sampleTask({
    id: 'tsk_refresh' as TaskId,
    title: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(-4),
    external: sampleLinear('ENG-131'),
    project: sampleProject('Auth Overhaul', 'blue'),
  }),
  sampleTask({
    id: 'tsk_audit' as TaskId,
    title: 'Audit token storage',
    priority: TaskPriority.HIGH,
    dueDate: storyDay(-3),
    external: sampleLinear('ENG-118'),
    project: sampleProject('Auth Overhaul', 'blue'),
  }),
  sampleTask({
    id: 'tsk_pkce' as TaskId,
    title: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(0),
    external: sampleLinear('ENG-124'),
    subtaskProgress: { completed: 3, total: 4 },
    project: sampleProject('Auth Overhaul', 'blue'),
    link: sampleEventLink('Mitchell / Jesse 1:1', 'green'),
  }),
];

/**
 * Today's tasks: the Tasks page's rows, with their selection strip, and without the link pill
 * (`showLink={false}`), so the title keeps its room.
 */
export const Tasks: Story = {
  render: () => (
    <HomeSection title="Due today" count={4} link="All tasks" more="1 more due today">
      {TASKS.map((task) => (
        <TaskRow key={task.id} task={task} showLink={false} />
      ))}
    </HomeSection>
  ),
};

/** Two of today's tasks selected: the strip shows on every row, and the selected two join. */
export const TasksSelected: Story = {
  render: () => (
    <HomeSection title="Due today" count={4} link="All tasks" more="1 more due today">
      {TASKS.map((task, i) => (
        <TaskRow
          key={task.id}
          task={task}
          showLink={false}
          selecting
          selected={i < 2}
          joinPrev={i === 1}
          joinNext={i === 0}
        />
      ))}
    </HomeSection>
  ),
};

/** Recent notes: small cards three across, in line with the column. */
export const Cards: Story = {
  render: () => (
    <HomeSection title="Recent notes" link="All notes">
      <HomeCards>
        <NoteCard
          size="sm"
          note={sampleNote({
            title: 'PKCE design notes',
            updatedAt: storyAgo(60 * 24),
            preview:
              'S256 challenge, 96-char verifier and a 10-minute code TTL, behind a feature flag.',
          })}
        />
        <NoteCard
          size="sm"
          note={sampleNote({
            title: 'Sprint 15 planning',
            updatedAt: storyAgo(60 * 24),
            preview: 'Ship PKCE behind a flag, finish the token audit, start the rate-limit spike.',
          })}
        />
        <NoteCard
          size="sm"
          note={sampleNote({
            title: 'Architecture ADR #4 — PKCE',
            updatedAt: storyAgo(60 * 24 * 3),
            preview: 'Adopt PKCE for every public client and retire the implicit flow.',
          })}
        />
      </HomeCards>
    </HomeSection>
  ),
};
