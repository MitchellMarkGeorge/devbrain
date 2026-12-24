import type { Meta, StoryObj } from '@storybook/react-vite';
import { Stack } from '../../layout/Flex';
import { TooltipProvider } from '../../ui/Tooltip';
import { SyncStatus } from './SyncStatus';

const meta = {
  title: 'Shell/SyncStatus',
  component: SyncStatus,
  args: { state: 'syncing' },
  decorators: [
    (Story) => (
      <TooltipProvider>
        {/* the room the footer's row leaves it, beside Trash, Settings and Help */}
        <div style={{ width: 152 }}>
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof SyncStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A sync that went well says how long ago, as quietly as the footer's actions. */
export const Synced: Story = { args: { state: 'synced', syncedAt: '2m ago' } };

/**
 * The eight states, in their short form; signed out, paused, offline, sync off and set up sync say
 * the rest in a tooltip.
 */
export const States: Story = {
  render: () => (
    <Stack gap="3">
      <SyncStatus state="synced" syncedAt="2m ago" />
      <SyncStatus state="syncing" />
      <SyncStatus state="error" onRetry={() => {}} />
      <SyncStatus state="signed-out" />
      <SyncStatus state="rate-limited" retryAt="9:15 AM" />
      <SyncStatus state="offline" />
      <SyncStatus state="off" />
      <SyncStatus state="none" />
    </Stack>
  ),
};

export const StatesDark: Story = {
  ...States,
  name: 'States (dark)',
  globals: { theme: 'dark' },
};

/** Reduced motion (the toolbar's Motion: Reduce): Syncing's spinner stands still. */
export const ReducedMotion: Story = {
  args: { state: 'syncing' },
  globals: { motion: 'reduce' },
};
