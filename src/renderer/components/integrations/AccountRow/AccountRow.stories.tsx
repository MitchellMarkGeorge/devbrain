import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { More, Restore } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { SettingsGroup, SettingsSection } from '../../settings/SettingsGroup';
import { Status } from '../Status';
import { AccountRow, AddAccountRow } from './AccountRow';

const menu = (name: string) => <IconButton icon={More} label={`${name}: more`} size="sm" />;

const meta = {
  title: 'Integrations/AccountRow',
  component: AccountRow,
  args: {
    name: 'Acme',
    description: 'Mitchell George · API key · 38 tasks, 4 projects',
    status: <Status>Synced 3 min ago</Status>,
    menu: menu('Acme'),
  },
  render: (args) => (
    <SettingsGroup>
      <AccountRow {...args} />
    </SettingsGroup>
  ),
  decorators: [
    (Story) => (
      <div style={{ width: 640 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AccountRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Syncing: Story = { globals: { theme: 'dark' } };

/** Turned off: its initial greys, its status says Off. */
export const Off: Story = {
  args: {
    name: 'Personal',
    description: 'Mitchell George · API key',
    status: <Status tone="off">Off</Status>,
    off: true,
    menu: menu('Personal'),
  },
  globals: { theme: 'dark' },
};

/** Signed out: amber, with Reconnect before its menu. */
export const SignedOut: Story = {
  name: 'Signed out',
  args: {
    name: 'mitchell@surveymonkey.com',
    description: 'Google sign-in',
    status: <Status tone="attention">Signed out</Status>,
    action: (
      <Button size="sm" variant="primary" icon={Restore}>
        Reconnect
      </Button>
    ),
    menu: menu('mitchell@surveymonkey.com'),
  },
  globals: { theme: 'light' },
};

function Accounts() {
  return (
    <SettingsSection title="Accounts">
      <SettingsGroup>
        <AccountRow
          name="Acme"
          description="Mitchell George · API key · 38 tasks, 4 projects"
          status={<Status>Synced 3 min ago</Status>}
          menu={menu('Acme')}
        />
        <AccountRow
          name="Personal"
          description="Mitchell George · API key"
          status={<Status tone="off">Off</Status>}
          off
          menu={menu('Personal')}
        />
        <AddAccountRow />
      </SettingsGroup>
    </SettingsSection>
  );
}

/** Linear's accounts: two, one turned off, then "Add another account". */
export const TwoAccounts: Story = {
  name: 'Accounts, and adding one',
  render: () => <Accounts />,
  globals: { theme: 'dark' },
};

export const TwoAccountsLight: Story = {
  name: 'Accounts, and adding one (light)',
  render: () => <Accounts />,
  globals: { theme: 'light' },
};

/** Reduced motion: "Add another account" takes its hover fill at once. */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  decorators: [
    (Story) => (
      <div style={{ '--duration-fast': '0ms' } as CSSProperties}>
        <Story />
      </div>
    ),
  ],
  render: () => <Accounts />,
  globals: { theme: 'dark' },
};
