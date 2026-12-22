import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import { LinkTo, Add } from '../../ui/icons';
import { AddSlot } from '../AddSlot';
import { TaskNoteRow } from '../TaskNoteRow';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { LinkedTaskRow } from '../../lists/LinkedTaskRow';
import { ProgressRing } from '../../ui/ProgressRing';
import { DetailSection } from './DetailSection';
import { storyDay } from '../../lib/story-dates';

const meta = {
  title: 'Detail/DetailSection',
  component: DetailSection,
  decorators: [
    (Story) => (
      <div style={{ width: 348 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DetailSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A sheet's Subtasks: the progress ring and count, then "Add" */
export const Subtasks: Story = {
  args: {
    title: 'Subtasks',
    glyph: <ProgressRing value={3} total={4} size={12} />,
    count: '3/4',
    action: (
      <Button size="sm" icon={Add}>
        Add
      </Button>
    ),
    children: (
      <div>
        <LinkedTaskRow
          task={{
            title: 'Generate code verifier',
            status: TaskStatus.COMPLETED,
            dueDate: storyDay(-6),
          }}
        />
        <LinkedTaskRow
          task={{ title: 'S256 challenge', status: TaskStatus.COMPLETED, dueDate: storyDay(-5) }}
        />
        <LinkedTaskRow
          task={{
            title: 'Token exchange endpoint',
            status: TaskStatus.COMPLETED,
            dueDate: storyDay(-3),
          }}
        />
        <LinkedTaskRow
          task={{ title: 'Mobile fallback', status: TaskStatus.NOT_STARTED, dueDate: storyDay(2) }}
        />
      </div>
    ),
  },
};

/**
 * The task page's: quiet headings, as the rail names its groups. Subtasks add from an "Add
 * subtask…" row at their foot, so the heading carries no button
 */
export const Quiet: Story = {
  decorators: [
    (Story) => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 32, width: 680 }}>
        <Story />
        <DetailSection spacing="page" tone="quiet" title="Task note">
          <TaskNoteRow title="Proration working notes" updated="Yesterday" />
        </DetailSection>
      </div>
    ),
  ],
  args: {
    title: 'Subtasks',
    spacing: 'page',
    tone: 'quiet',
    glyph: <ProgressRing value={1} total={2} size={12} />,
    count: '1/2',
    children: (
      <div>
        <LinkedTaskRow
          task={{
            title: 'Credit unused days on downgrade',
            status: TaskStatus.COMPLETED,
            dueDate: storyDay(2),
          }}
        />
        <LinkedTaskRow
          task={{
            title: 'Charge the difference on upgrade',
            status: TaskStatus.IN_PROGRESS,
            dueDate: storyDay(2),
          }}
        />
      </div>
    ),
  },
};

export const Empty: Story = {
  args: { title: 'Event note', children: <AddSlot>Add a note</AddSlot> },
};

/**
 * Collapsible, on a page: the chevron folds it away, the height closing up as the rows fade
 * (`duration-medium`, `ease-move`); pressed again mid-way, it turns back from where it is
 */
export const Collapsible: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 720 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    title: 'Tasks',
    collapsible: true,
    spacing: 'page',
    count: <Badge variant="secondary">2</Badge>,
    action: (
      <>
        <Button size="sm" variant="ghost" icon={LinkTo}>
          Link Task
        </Button>
        <Button size="sm" icon={Add}>
          New task
        </Button>
      </>
    ),
    children: (
      <div>
        <LinkedTaskRow
          task={{
            title: 'Implement OAuth2 PKCE flow',
            status: TaskStatus.IN_PROGRESS,
            dueDate: storyDay(2),
          }}
        />
        <LinkedTaskRow
          task={{
            title: 'Audit token storage',
            status: TaskStatus.NOT_STARTED,
            dueDate: storyDay(-3),
          }}
        />
      </div>
    ),
  },
};

/** Folded until opened, as a sheet's Mentioned in: only the heading line, the chevron pointing right */
export const Folded: Story = {
  args: {
    title: 'Mentioned in',
    collapsible: true,
    defaultOpen: false,
    count: <Badge variant="secondary">2</Badge>,
    children: (
      <div>
        <TaskNoteRow title="Sprint retro" updated="Yesterday" />
        <TaskNoteRow title="Proration working notes" updated="Dec 18" />
      </div>
    ),
  },
};
