import type { Meta, StoryObj } from '@storybook/react-vite';
import { Calendar, Tasks, Notes, Projects, Filter, Add, Trash, Close, Failed } from '../icons';
import { Button } from '../Button';
import { EmptyIllustration, type EmptyIllustrationName } from './EmptyIllustration';
import { EmptyState } from './EmptyState';

const meta = {
  title: 'UI/EmptyState',
  component: EmptyState,
  args: {
    icon: Tasks,
    title: 'No tasks yet',
    description: 'Tasks you add, and Linear issues assigned to you, show up here.',
    placement: 'inline',
    action: (
      <Button size="sm" icon={Add}>
        New task
      </Button>
    ),
  },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Figma's "EmptyState examples": tasks, notes, projects, trash, a filter with no results, an empty day. */
export const Examples: Story = {
  render: () => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 440px)', gap: 24 }}>
      <EmptyState
        placement="inline"
        icon={Tasks}
        title="No tasks yet"
        description="Tasks you add, and Linear issues assigned to you, show up here."
        action={
          <Button size="sm" icon={Add}>
            New task
          </Button>
        }
      />
      <EmptyState
        placement="inline"
        icon={Notes}
        title="No notes yet"
        description="Write things down, then link them to tasks, projects and events."
        action={
          <Button size="sm" icon={Add}>
            New note
          </Button>
        }
      />
      <EmptyState
        placement="inline"
        icon={Projects}
        title="No projects yet"
        description="Group related tasks and notes under a project to track its progress."
        action={
          <Button size="sm" icon={Add}>
            New Project
          </Button>
        }
      />
      <EmptyState
        placement="inline"
        icon={Trash}
        title="Trash is empty"
        description="Tasks, projects and notes you move to trash stay here until you delete them."
      />
      <EmptyState
        placement="inline"
        icon={Filter}
        title="No tasks match these filters"
        description="Nothing is cancelled. Clear the filters to see all 7 tasks."
        action={
          <Button size="sm" icon={Close}>
            Clear Filters
          </Button>
        }
      />
      <EmptyState
        placement="inline"
        icon={Calendar}
        title="Nothing scheduled"
        description="No events on Tuesday, June 23."
        action={
          <Button size="sm" icon={Add}>
            New Event
          </Button>
        }
      />
    </div>
  ),
};

const ILLUSTRATED: {
  name: EmptyIllustrationName;
  title: string;
  description: string;
  action?: string;
}[] = [
  {
    name: 'checklist',
    title: 'No tasks yet',
    description: 'Tasks you add, and Linear issues assigned to you, show up here.',
    action: 'New task',
  },
  {
    name: 'focus',
    title: 'Nothing in focus',
    description: 'No open task is due or scheduled in the next 7 days.',
    action: 'New task',
  },
  {
    name: 'pages',
    title: 'No notes yet',
    description: 'Write things down, then link them to tasks, projects and events.',
    action: 'New note',
  },
  {
    name: 'box',
    title: 'No projects yet',
    description: 'Group related tasks and notes under a project to track its progress.',
    action: 'New Project',
  },
  {
    name: 'calendar',
    title: 'Nothing scheduled',
    description: 'No events on Tuesday, June 23.',
    action: 'New Event',
  },
  {
    name: 'bin',
    title: 'Trash is empty',
    description: 'Tasks, projects and notes you move to trash stay here until you delete them.',
  },
  {
    name: 'search',
    title: 'No results',
    description: 'Nothing matches "roadmpa". Check the spelling or try another word.',
  },
  {
    name: 'filter',
    title: 'No tasks match these filters',
    description: 'Nothing is cancelled. Clear the filters to see all 7 tasks.',
    action: 'Clear Filters',
  },
  {
    name: 'broken-page',
    title: 'Page not found',
    description: 'It may have been deleted, or the link is out of date.',
  },
  {
    name: 'warning',
    title: 'Tasks couldn’t be loaded',
    description: 'Something went wrong reading this workspace’s tasks.',
    action: 'Retry',
  },
];

/** Every `EmptyIllustration`, in the empty state it is drawn for. */
export const Illustrated: Story = {
  render: () => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 320px)', gap: 24 }}>
      {ILLUSTRATED.map(({ name, title, description, action }) => (
        <EmptyState
          key={name}
          placement="inline"
          illustration={<EmptyIllustration name={name} />}
          title={title}
          description={description}
          action={
            action && (
              <Button size="sm" icon={action.startsWith('New') ? Add : Close}>
                {action}
              </Button>
            )
          }
        />
      ))}
    </div>
  ),
};

/**
 * The three kinds the Quiet proposal draws: nothing yet (the drawing for it), nothing matching (the
 * filter drawing; the filters' chips stay in the header, so the reason is in view), and a read that
 * failed (its icon in a tile on the control surface, so a failure never looks like an empty list).
 * A title, one line, one action.
 */
export const Kinds: Story = {
  render: () => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(3, 340px)',
        gap: 24,
        background: 'var(--panel)',
      }}
    >
      <EmptyState
        placement="inline"
        illustration={<EmptyIllustration name="checklist" />}
        title="No open tasks"
        description="Tasks you create, and those synced from Linear, show up here."
        action={<Button icon={Add}>New task</Button>}
      />
      <EmptyState
        placement="inline"
        illustration={<EmptyIllustration name="filter" />}
        title="No tasks match these filters"
        description="Try removing a filter, or clear them all."
        action={<Button>Clear filters</Button>}
      />
      <EmptyState
        placement="inline"
        icon={Failed}
        title="Tasks couldn’t be loaded"
        description="Something went wrong reading them. Try again."
        action={<Button>Retry</Button>}
      />
    </div>
  ),
};
export const KindsDark: Story = { ...Kinds, name: 'Kinds (dark)', globals: { theme: 'dark' } };
export const KindsLight: Story = { ...Kinds, name: 'Kinds (light)', globals: { theme: 'light' } };

/** ⌘K with nothing found: the search drawing at 64 x 52 (`size="sm"`), its lines still 1.5px. */
export const SmallDrawing: Story = {
  name: 'Small drawing (⌘K)',
  render: () => (
    <div style={{ display: 'flex', gap: 24, alignItems: 'end', color: 'var(--muted-foreground)' }}>
      <EmptyIllustration name="search" />
      <EmptyIllustration name="search" size="sm" />
    </div>
  ),
};
