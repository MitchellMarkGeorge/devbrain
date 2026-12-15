import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../../ui/Button';
import {
  Calendar,
  Copy,
  Delete,
  Favorite,
  Flag,
  ImportExport,
  Projects,
  Restore,
  Status,
} from '../../ui/icons';
import { DropdownMenuItem, DropdownMenuSeparator } from '../../ui/DropdownMenu';
import { SelectionBar, SelectionBarAction } from './SelectionBar';

/** The tasks list's actions, with their keys, as the proposal draws them. */
const TASK_ACTIONS = (
  <>
    <SelectionBarAction icon={Status} label="Status" keys="S" />
    <SelectionBarAction icon={Flag} label="Priority" keys="P" />
    <SelectionBarAction icon={Calendar} label="Due" keys="D" />
    <SelectionBarAction icon={ImportExport} label="Move" keys="M" />
  </>
);

const MORE = (
  <>
    <DropdownMenuItem icon={Projects}>Move to project</DropdownMenuItem>
    <DropdownMenuItem icon={Copy} shortcut="⌘D">
      Duplicate
    </DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuItem icon={Delete} variant="destructive">
      Move to trash
    </DropdownMenuItem>
  </>
);

/** A panel-coloured ground under the bar, so its glass reads as it does over a list. */
const Ground = ({ children }: { children: React.ReactNode }) => (
  <div
    style={{
      display: 'flex',
      justifyContent: 'center',
      padding: '160px 24px 24px',
      background: 'var(--panel)',
    }}
  >
    {children}
  </div>
);

const meta = {
  title: 'Lists/SelectionBar',
  component: SelectionBar,
  args: { count: 3, floating: false, actions: TASK_ACTIONS, more: MORE },
  decorators: [
    (Story) => (
      <Ground>
        <Story />
      </Ground>
    ),
  ],
} satisfies Meta<typeof SelectionBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Tasks: Status, Priority, Due and Move with their keys, then "more" and clear. */
export const Tasks: Story = {};
export const TasksDark: Story = { name: 'Tasks (dark)', globals: { theme: 'dark' } };
export const TasksLight: Story = { name: 'Tasks (light)', globals: { theme: 'light' } };

/** Projects: each list passes its own actions. */
export const ProjectsBar: Story = {
  name: 'Projects',
  args: {
    actions: (
      <>
        <SelectionBarAction icon={Status} label="Status" />
        <SelectionBarAction icon={Calendar} label="Due" />
        <SelectionBarAction icon={Favorite} label="Favorite" />
      </>
    ),
  },
};

/** Trash's: every action shown, so no "more" button (`showMore={false}`). */
export const AllActionsShown: Story = {
  args: {
    showMore: false,
    more: undefined,
    actions: (
      <>
        <SelectionBarAction icon={Restore} label="Restore" />
        <SelectionBarAction icon={Delete} label="Delete forever" />
      </>
    ),
  },
};

function Animated(args: Story['args']) {
  const [count, setCount] = useState(0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button size="sm" onClick={() => setCount((n) => n + 1)}>
          Select a row
        </Button>
        <Button size="sm" onClick={() => setCount(0)}>
          Clear
        </Button>
      </div>
      <div style={{ height: 48 }}>
        <SelectionBar {...args} count={count} open={count > 0} onClear={() => setCount(0)} />
      </div>
    </div>
  );
}

/**
 * It rises 12px from the foot as the first row is picked (200ms, `ease-out`), then only its count
 * changes; it fades out a third quicker once the selection is cleared.
 */
export const Rising: Story = { render: (args) => <Animated {...args} /> };

/** Reduced motion: it appears and goes without moving, and ends the same. */
export const ReducedMotion: Story = {
  ...Rising,
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
};

/**
 * The keys: the bar is one Tab stop, ← → (Home End) move along its buttons, and Esc on it clears
 * the selection (here, the bar goes; in a page, focus goes back to the list).
 */
export const Keys: Story = {
  render: (args) => <Animated {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Select a row' }));
    const status = await canvas.findByRole('button', { name: /Status/ });
    status.focus();
    await userEvent.keyboard('{ArrowRight}');
    // Base UI's toolbar moves focus a tick after the key
    await waitFor(() => expect(canvas.getByRole('button', { name: /Priority/ })).toHaveFocus());
    // ← wraps from the first button round to the last, the bar's clear
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: 'Clear selection' })).toHaveFocus(),
    );
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(status).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(canvas.queryByText('1 selected')).toBeNull());
  },
};
