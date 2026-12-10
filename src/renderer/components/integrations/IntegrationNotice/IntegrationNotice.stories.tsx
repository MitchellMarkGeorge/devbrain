import type { Meta, StoryObj } from '@storybook/react-vite';
import { Restore } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { IntegrationNotice } from './IntegrationNotice';

const meta = {
  title: 'Integrations/IntegrationNotice',
  component: IntegrationNotice,
  args: {
    children: (
      <>
        <b>Google signed DevBrain out.</b> Nothing is syncing until you sign in again; events
        already here stay.
      </>
    ),
    action: (
      <Button size="sm" variant="primary" icon={Restore}>
        Reconnect
      </Button>
    ),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 640 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof IntegrationNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SignedOut: Story = { name: 'Signed out', globals: { theme: 'dark' } };

export const SignedOutLight: Story = { name: 'Signed out (light)', globals: { theme: 'light' } };

/** A key Linear turned down: the fix is a new key. */
export const KeyRejected: Story = {
  name: 'A key rejected',
  args: {
    children: (
      <>
        <b>Linear turned down the API key for Acme.</b> Its tasks stay here, read-only, until you
        add a new one.
      </>
    ),
    action: <Button size="sm">Update key…</Button>,
  },
  globals: { theme: 'dark' },
};

/** An offer that can wait, on the accent: the tasks a disconnect kept, to reattach or keep. */
export const Info: Story = {
  name: 'An offer (info)',
  args: {
    tone: 'info',
    children:
      '3 tasks from Linear are still local copies from when this account was disconnected. Reattach to sync them again, or keep them as your own.',
    action: (
      <span style={{ display: 'flex', gap: 8 }}>
        <Button size="sm" variant="ghost">
          Keep local
        </Button>
        <Button size="sm">Reattach…</Button>
      </span>
    ),
  },
  globals: { theme: 'dark' },
};

export const InfoLight: Story = {
  ...Info,
  name: 'An offer (info, light)',
  globals: { theme: 'light' },
};
