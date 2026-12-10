import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Restore } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { SettingsGroup, SettingsSection } from '../../settings/SettingsGroup';
import { Status } from '../Status';
import { IntegrationRow } from './IntegrationRow';

const meta = {
  title: 'Integrations/IntegrationRow',
  component: IntegrationRow,
  args: {
    name: 'Linear',
    provider: 'linear',
    description: '2 accounts · Acme, Personal',
    status: <Status>Synced 3 min ago</Status>,
  },
  render: (args) => (
    <SettingsGroup>
      <IntegrationRow {...args} />
    </SettingsGroup>
  ),
  decorators: [
    (Story) => (
      <div style={{ width: 640 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof IntegrationRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Connected and well: whose it is, its status, the chevron. */
export const Connected: Story = { globals: { theme: 'dark' } };

/** Pointed at: the whole row opens the integration's page. */
export const Hover: Story = { args: { appearance: 'hover' }, globals: { theme: 'dark' } };

export const Focus: Story = { args: { appearance: 'focus' }, globals: { theme: 'light' } };

/** Needs you: the status in amber, and Reconnect, the page's one primary. */
export const SignedOut: Story = {
  name: 'Signed out',
  args: {
    name: 'Google Calendar',
    provider: 'google-calendar',
    description: 'mitchell@surveymonkey.com',
    status: <Status tone="attention">Signed out</Status>,
    action: (
      <Button size="sm" variant="primary" icon={Restore}>
        Reconnect
      </Button>
    ),
  },
  globals: { theme: 'dark' },
};

/** Not connected yet: what it brings, and "Connect" in the accent. */
export const Available: Story = {
  name: 'Not connected',
  args: {
    state: 'available',
    description: 'Issues assigned to you, as tasks with their projects.',
    status: undefined,
  },
  globals: { theme: 'dark' },
};

/** Still to come: "Coming later", no chevron, and it opens nothing. */
export const Later: Story = {
  name: 'Coming later',
  args: {
    name: 'GitHub',
    provider: 'github',
    state: 'later',
    description: 'Pull requests and branches for the tasks they belong to.',
    status: undefined,
  },
  globals: { theme: 'dark' },
};

/** A provider without a tile of its own: its initial on the control surface. */
export const Letter: Story = {
  name: 'Without a tile',
  args: {
    name: 'Slack',
    provider: undefined,
    state: 'later',
    description: 'Save a message as a task or a note.',
    status: undefined,
  },
  globals: { theme: 'light' },
};

function Index() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
      <SettingsSection title="Calendars">
        <SettingsGroup>
          <IntegrationRow
            name="Google Calendar"
            provider="google-calendar"
            description="mitchell@surveymonkey.com"
            status={<Status tone="attention">Signed out</Status>}
            action={
              <Button size="sm" variant="primary" icon={Restore}>
                Reconnect
              </Button>
            }
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Issues & tasks">
        <SettingsGroup>
          <IntegrationRow
            name="Linear"
            provider="linear"
            description="Mitchell George, Acme"
            status={<Status>Synced 3 min ago</Status>}
          />
          <IntegrationRow
            name="Jira"
            state="later"
            description="Issues assigned to you, as tasks."
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Code">
        <SettingsGroup>
          <IntegrationRow
            name="GitHub"
            provider="github"
            state="later"
            description="Pull requests and branches for the tasks they belong to."
          />
        </SettingsGroup>
      </SettingsSection>
    </div>
  );
}

/** The index: rows in groups by what they bring in, each integration once. */
export const InGroups: Story = {
  name: 'The index, in groups',
  render: () => <Index />,
  globals: { theme: 'dark' },
};

export const InGroupsLight: Story = {
  name: 'The index, in groups (light)',
  render: () => <Index />,
  globals: { theme: 'light' },
};

/** Reduced motion: the durations at 0ms, as under `prefers-reduced-motion`; hover fills at once. */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  args: { appearance: 'hover' },
  decorators: [
    (Story) => (
      <div style={{ '--duration-fast': '0ms' } as CSSProperties}>
        <Story />
      </div>
    ),
  ],
  globals: { theme: 'dark' },
};
