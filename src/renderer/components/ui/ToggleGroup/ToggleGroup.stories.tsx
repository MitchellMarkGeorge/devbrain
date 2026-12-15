import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent } from 'storybook/test';
import { Calendar, Tasks, Notes, Projects, Cards, List, BoardSquare } from '../icons';
import { Flex, Stack } from '../../layout/Flex';
import { ToggleGroup, ToggleGroupItem } from './ToggleGroup';

const meta = {
  title: 'UI/ToggleGroup',
  component: ToggleGroup,
  args: {
    'aria-label': 'Layout',
    items: [
      { value: 'list', label: 'List' },
      { value: 'board', label: 'Board' },
    ],
    defaultValue: 'list',
  },
  argTypes: {
    variant: { control: 'inline-radio', options: ['default', 'views'] },
    size: { control: 'inline-radio', options: ['default', 'sm'] },
  },
} satisfies Meta<typeof ToggleGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The segmented control: a capsule track, the chosen item a thumb on it. Choose another: the thumb
 * slides to it (150ms).
 */
export const Default: Story = {};

/** A quick choice from a short set seen at once: List / Board, 12 / 24 hour, a calendar range */
export const Segmented: Story = {
  render: () => (
    <Flex gap="3" align="center">
      <ToggleGroup
        aria-label="Clock"
        defaultValue="12"
        items={[
          { value: '12', label: '12 hour' },
          { value: '24', label: '24 hour' },
        ]}
      />
      <ToggleGroup
        aria-label="Layout"
        defaultValue="list"
        items={[
          { value: 'list', label: 'List' },
          { value: 'board', label: 'Board' },
        ]}
      />
      <ToggleGroup
        aria-label="Calendar range"
        defaultValue="week"
        items={[
          { value: 'month', label: 'Month' },
          { value: 'week', label: 'Week' },
          { value: 'day', label: 'Day' },
        ]}
      />
    </Flex>
  ),
};

export const Small: Story = { args: { size: 'sm' } };

/** List, grid and board, icon only: each item is a circle, named by its value */
export const IconOnly: Story = {
  args: {
    'aria-label': 'View',
    defaultValue: 'List',
    items: [
      { value: 'List', icon: List },
      { value: 'Grid', icon: Cards },
      { value: 'Board', icon: BoardSquare },
    ],
  },
};

/**
 * The views that lead a page: plain words, the chosen one on the control surface, which slides to
 * the next one chosen (200ms). Point at one for the hover fill.
 */
export const Views: Story = {
  args: {
    variant: 'views',
    'aria-label': 'View',
    defaultValue: 'open',
    items: [
      { value: 'open', label: 'Open' },
      { value: 'upcoming', label: 'Upcoming' },
      { value: 'completed', label: 'Completed' },
      { value: 'all', label: 'All' },
    ],
  },
};

/** ⌘K's scopes: views with icons and counts */
export const ViewsWithCounts: Story = {
  args: {
    variant: 'views',
    'aria-label': 'Result type',
    defaultValue: 'all',
    items: [
      { value: 'all', label: 'All', count: 24 },
      { value: 'tasks', label: 'Tasks', icon: Tasks, count: 12 },
      { value: 'notes', label: 'Notes', icon: Notes, count: 6 },
      { value: 'projects', label: 'Projects', icon: Projects, count: 4 },
      { value: 'events', label: 'Events', icon: Calendar, count: 2 },
    ],
  },
};

/** Items as children, in both variants */
export const Composed: Story = {
  render: () => (
    <Stack gap="4">
      <ToggleGroup aria-label="Calendar range" defaultValue="week">
        <ToggleGroupItem value="month">Month</ToggleGroupItem>
        <ToggleGroupItem value="week">Week</ToggleGroupItem>
        <ToggleGroupItem value="day">Day</ToggleGroupItem>
      </ToggleGroup>
      <ToggleGroup aria-label="Project" variant="views" defaultValue="overview">
        <ToggleGroupItem value="overview">Overview</ToggleGroupItem>
        <ToggleGroupItem value="tasks" count={12}>
          Tasks
        </ToggleGroupItem>
        <ToggleGroupItem value="notes" count={3}>
          Notes
        </ToggleGroupItem>
      </ToggleGroup>
    </Stack>
  ),
};

/** The focus ring on an item, from the keyboard (arrows move between items) */
export const Focus: Story = {
  render: () => (
    <Stack gap="4">
      <ToggleGroup
        aria-label="Layout"
        defaultValue="list"
        items={[
          { value: 'list', label: 'List' },
          { value: 'board', label: 'Board' },
        ]}
      />
    </Stack>
  ),
  play: async () => {
    await userEvent.tab();
  },
};

/** Reduced motion: the thumb moves to the chosen item at once, with no slide; the end state matches */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
  render: () => (
    <Stack gap="4">
      <ToggleGroup
        aria-label="Layout"
        defaultValue="list"
        items={[
          { value: 'list', label: 'List' },
          { value: 'board', label: 'Board' },
        ]}
      />
      <ToggleGroup
        aria-label="View"
        variant="views"
        defaultValue="open"
        items={[
          { value: 'open', label: 'Open' },
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'all', label: 'All' },
        ]}
      />
    </Stack>
  ),
};

/**
 * Views short of room (a page's toolbar at 200% zoom): they scroll sideways, with no scrollbar,
 * rather than run under what follows them, and the chosen one is scrolled into view.
 */
export const ViewsNarrow: Story = {
  render: () => (
    <div style={{ display: 'flex', width: 160, minWidth: 0 }}>
      <ToggleGroup
        aria-label="View"
        variant="views"
        defaultValue="all"
        items={[
          { value: 'open', label: 'Open' },
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'completed', label: 'Completed' },
          { value: 'all', label: 'All' },
        ]}
      />
    </div>
  ),
};
