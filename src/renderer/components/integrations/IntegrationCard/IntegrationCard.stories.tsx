import type { Meta, StoryObj } from '@storybook/react-vite';
import { CircleCheck, KeyRound, LogIn, RotateCcw } from 'lucide-react';
import { Button } from '../../ui/Button';
import { SourceRow } from '../SourceRow';
import { Switch } from '../../ui/Switch';
import { IntegrationCard, IntegrationCardAlert, IntegrationSwitchLabel } from './IntegrationCard';

const actions = (on: boolean) => (
  <>
    <IntegrationSwitchLabel>{on ? 'On' : 'Off'}</IntegrationSwitchLabel>
    <Switch defaultChecked={on} aria-label="Account on" />
    <Button variant="outline" size="sm">
      Disconnect…
    </Button>
  </>
);

const tasks = (disabled = false) => (
  <SourceRow
    icon={CircleCheck}
    title="Tasks"
    description="Issues assigned to you, with their projects"
    status={disabled ? 'Off, mirrored items are kept' : 'Synced 3 min ago'}
    disabled={disabled}
    control={<Switch defaultChecked={!disabled} disabled={disabled} aria-label="Sync tasks" />}
  />
);

const meta = {
  title: 'Integrations/IntegrationCard',
  component: IntegrationCard,
  args: {
    provider: 'linear',
    name: 'Linear',
    state: 'connected',
    meta: 'Mitchell George, Acme',
    signIn: 'API key',
    signInIcon: KeyRound,
    actions: actions(true),
    children: tasks(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 720 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof IntegrationCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Connected: Story = {};

/** Signed in with Google rather than a key: the sign-in pill tells the two apart at a glance */
export const GoogleSignIn: Story = {
  args: {
    provider: 'google-calendar',
    name: 'Google Calendar',
    meta: 'mitchell@acme.com',
    signIn: 'Google sign-in',
    signInIcon: LogIn,
    sourcesLabel: undefined,
    children: undefined,
  },
};

/** The saved key was rejected: the amber alert and its fix */
export const NeedsReconnect: Story = {
  args: {
    state: 'needs-reconnect',
    alert: (
      <IntegrationCardAlert
        action={
          <Button variant="outline" size="sm" icon={RotateCcw}>
            Update API Key
          </Button>
        }
      >
        Linear rejected the saved API key, so nothing from this account is syncing. Tasks already in
        DevBrain stay visible.
      </IntegrationCardAlert>
    ),
  },
};

/** An offer, nothing wrong: the blue info tone, with two buttons */
export const ReattachOffer: Story = {
  args: {
    alert: (
      <IntegrationCardAlert
        tone="info"
        action={
          <span style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" size="sm">
              Keep Local
            </Button>
            <Button variant="outline" size="sm" icon={RotateCcw}>
              Reattach…
            </Button>
          </span>
        }
      >
        12 tasks from Linear are still local copies from when this account was disconnected.
        Reattach to sync them again, or keep them as your own.
      </IntegrationCardAlert>
    ),
  },
};

/** Turned off: the tile and the sources fade */
export const Off: Story = {
  args: {
    state: 'off',
    meta: 'Mitchell George, Personal',
    signIn: 'API key',
    signInIcon: KeyRound,
    actions: actions(false),
    children: tasks(true),
  },
};

/** A provider coming later: dashed, no switch, no sources */
export const ComingLater: Story = {
  args: {
    provider: 'github',
    name: 'GitHub',
    state: 'coming-later',
    meta: 'Pull requests and branches for linked tasks',
    actions: undefined,
    children: undefined,
  },
};
