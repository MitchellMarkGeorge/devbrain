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
