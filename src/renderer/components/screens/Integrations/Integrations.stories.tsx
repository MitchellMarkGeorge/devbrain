import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronLeft, More, Restore } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { ColourBar } from '../../ui/ColourBar';
import { IconButton } from '../../ui/IconButton';
import { Switch } from '../../ui/Switch';
import { ProviderTile, type IntegrationProvider } from '../../entities/ProviderTile';
import { AccountRow, AddAccountRow } from '../../integrations/AccountRow';
import { IntegrationNotice } from '../../integrations/IntegrationNotice';
import { IntegrationRow } from '../../integrations/IntegrationRow';
import { Status } from '../../integrations/Status';
import { SettingsGroup, SettingsRow, SettingsSection } from '../../settings/SettingsGroup';
import { PageContent } from '../../shell/Page';
import { DemoSettingsSidebar, ScreenFrame } from '../Shell/AppFrame';

/*
 * Settings › Integrations in two levels (Proposals/Quiet/Settings): an index listing each
 * integration once, in groups by what it brings in, and a page for each, with its accounts and
 * what it brings in. The page's own frame (its column, the views and search over the index, the
 * way back) is phase 3's; these rebuild what the components draw.
 */

const meta = {
  title: 'Screens/Integrations/Integrations',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const title: CSSProperties = {
  margin: 0,
  color: 'var(--foreground-strong)',
  font: 'var(--font-weight-semibold) var(--text-title-section) / var(--text-title-section-leading) var(--font-sans)',
};
const lead: CSSProperties = {
  margin: '6px 0 0',
  color: 'var(--muted-foreground)',
  font: 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
};

function Frame({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <ScreenFrame sidebar={<DemoSettingsSidebar active="Integrations" />} title="Settings">
      <PageContent layout="document">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          {header}
          {children}
        </div>
      </PageContent>
    </ScreenFrame>
  );
}

const reconnect = (
  <Button size="sm" variant="primary" icon={Restore}>
    Reconnect
  </Button>
);

function Index({ linearKeyRejected = false }: { linearKeyRejected?: boolean }) {
  return (
    <Frame
      header={
        <header>
          <h1 style={title}>Integrations</h1>
          <p style={lead}>
            Your meetings and issues, brought into this workspace and kept in sync. They’re
            read-only here.
          </p>
        </header>
      }
    >
      <SettingsSection title="Calendars">
        <SettingsGroup>
          <IntegrationRow
            name="Google Calendar"
            provider="google-calendar"
            description="mitchell@surveymonkey.com"
            status={<Status>Synced 2 min ago</Status>}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Issues & tasks">
        <SettingsGroup>
          <IntegrationRow
            name="Linear"
            provider="linear"
            description="2 accounts · Acme, Personal"
            status={
              linearKeyRejected ? (
                <Status tone="attention">Key rejected</Status>
              ) : (
                <Status>Synced 3 min ago</Status>
              )
            }
            action={linearKeyRejected ? <Button size="sm">Update key…</Button> : undefined}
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
    </Frame>
  );
}

function IntegrationPage({
  provider,
  name,
  tagline,
  children,
}: {
  provider: IntegrationProvider;
  name: string;
  tagline: string;
  children: ReactNode;
}) {
  return (
    <Frame
      header={
        <header style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Button variant="ghost" size="xs" icon={ChevronLeft} style={{ alignSelf: 'flex-start' }}>
            Integrations
          </Button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <ProviderTile provider={provider} size={44} />
            <div>
              <h1 style={title}>{name}</h1>
              <p style={{ ...lead, marginTop: 2 }}>{tagline}</p>
            </div>
          </div>
        </header>
      }
    >
      {children}
    </Frame>
  );
}

const menu = (name: string) => <IconButton icon={More} label={`${name}: more`} size="sm" />;

const CALENDARS = [
  { name: 'Work', color: 'green', on: true, events: '112 events' },
  { name: 'Team events', color: 'blue', on: true, events: '34 events' },
  { name: 'Holidays in United Kingdom', color: 'red', on: false, events: 'Hidden' },
] as const;

function GoogleCalendar({ signedOut = false }: { signedOut?: boolean }) {
  return (
    <IntegrationPage
      provider="google-calendar"
      name="Google Calendar"
      tagline="Your meetings beside your tasks, with a note for each."
    >
      {signedOut && (
        <IntegrationNotice action={reconnect}>
          <b>Google signed DevBrain out.</b> Nothing is syncing until you sign in again; events
          already here stay.
        </IntegrationNotice>
      )}
      <SettingsSection title="Accounts">
        <SettingsGroup>
          <AccountRow
            name="mitchell@surveymonkey.com"
            description="Google sign-in"
            status={
              signedOut ? (
                <Status tone="attention">Signed out</Status>
              ) : (
                <Status>Synced 2 min ago</Status>
              )
            }
            menu={menu('mitchell@surveymonkey.com')}
          />
          <AddAccountRow />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="Calendars">
        <SettingsGroup>
          {CALENDARS.map((c) => (
            <SettingsRow
              key={c.name}
              compact
              leading={<ColourBar color={c.color} height={18} />}
              label={c.name}
              value={c.events}
              control={<Switch defaultChecked={c.on} aria-label={c.name} />}
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="In DevBrain">
        <SettingsGroup>
          <SettingsRow
            label="Show tasks on the calendar"
            description="Tasks with a due date sit on their day."
            control={<Switch defaultChecked aria-label="Show tasks on the calendar" />}
          />
        </SettingsGroup>
      </SettingsSection>
    </IntegrationPage>
  );
}

function Linear() {
  return (
    <IntegrationPage
      provider="linear"
      name="Linear"
      tagline="Issues assigned to you, as tasks with their projects."
    >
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
      <SettingsSection title="What comes in">
        <SettingsGroup>
          <SettingsRow
            label="Tasks"
            description="Issues assigned to you, with their projects."
            control={<Switch defaultChecked aria-label="Tasks" />}
          />
        </SettingsGroup>
      </SettingsSection>
    </IntegrationPage>
  );
}

/** The index: each integration once, in groups by what it brings in */
export const Default: Story = { render: () => <Index /> };

export const DefaultDark: Story = {
  name: 'Default (dark)',
  render: () => <Index />,
  globals: { theme: 'dark' },
};

/** Linear's key turned down: the row's status in amber, and its fix */
export const LinearKeyRejected: Story = {
  name: 'Linear API key rejected',
  render: () => <Index linearKeyRejected />,
};

/** Google Calendar's page, signed out: the notice above its accounts */
export const GoogleCalendarSignedOut: Story = {
  name: 'Google Calendar, signed out',
  render: () => <GoogleCalendar signedOut />,
  globals: { theme: 'dark' },
};

export const GoogleCalendarPage: Story = {
  name: 'Google Calendar',
  render: () => <GoogleCalendar />,
};

/** Linear's page with two accounts, one turned off */
export const LinearPage: Story = {
  name: 'Linear, two accounts',
  render: () => <Linear />,
  globals: { theme: 'dark' },
};
