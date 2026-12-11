import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronLeft, More, Restore, Search } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { ColourBar } from '../../ui/ColourBar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/Dialog';
import { Spinner } from '../../ui/Spinner';
import { IconButton } from '../../ui/IconButton';
import { Input } from '../../ui/Input';
import { ToggleGroup } from '../../ui/ToggleGroup';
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
 * what it brings in, as the app draws them (features/integrations): the settings' 640px column, All /
 * Connected and the search over the index, and "‹ Integrations" back from a page.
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
  font: 'var(--font-weight-semibold) var(--text-2xl) / var(--text-2xl-leading) var(--font-sans)',
  letterSpacing: 'var(--tracking-tight)',
};
const lead: CSSProperties = {
  margin: '6px 0 0',
  color: 'var(--muted-foreground)',
  font: 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
};

function Frame({
  name = 'Integrations',
  header,
  children,
}: {
  name?: string;
  header: ReactNode;
  children: ReactNode;
}) {
  return (
    <ScreenFrame
      sidebar={<DemoSettingsSidebar active="Integrations" />}
      title={`Settings · ${name}`}
    >
      <PageContent layout="settings">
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

/** All / Connected, then the search, over the index's groups. */
const IndexBar = ({ connected }: { connected: number }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
    <ToggleGroup
      variant="views"
      aria-label="Show"
      defaultValue="all"
      items={[
        { value: 'all', label: 'All' },
        { value: 'connected', label: 'Connected', count: connected },
      ]}
    />
    <div style={{ width: 'var(--picker-width)' }}>
      <Input icon={Search} aria-label="Search integrations" placeholder="Search integrations" />
    </div>
  </div>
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
      <IndexBar connected={2} />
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
                <Status tone="attention">Key turned down</Status>
              ) : (
                <Status>Synced 3 min ago</Status>
              )
            }
            action={
              linearKeyRejected ? (
                <Button size="sm" variant="primary">
                  Update key…
                </Button>
              ) : undefined
            }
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
      name={name}
      header={
        <header style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Button variant="ghost" size="sm" icon={ChevronLeft} style={{ alignSelf: 'flex-start' }}>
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
  { name: 'Work', color: 'green', on: true, primary: true },
  { name: 'Team events', color: 'blue', on: true, primary: false },
  { name: 'Holidays in United Kingdom', color: 'red', on: false, primary: false },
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
          <b>Google signed DevBrain out.</b> Nothing from this account is syncing until you sign in
          again; events already here stay.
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
              value={c.primary ? 'Primary' : undefined}
              control={<Switch defaultChecked={c.on} aria-label={c.name} />}
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title="What comes in">
        <SettingsGroup>
          <SettingsRow
            label="Events"
            description="Events from the calendars turned on above."
            control={<Switch defaultChecked aria-label="Sync events" />}
          />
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

function Linear({ kept = false }: { kept?: boolean }) {
  return (
    <IntegrationPage
      provider="linear"
      name="Linear"
      tagline="Issues assigned to you, as tasks with their projects."
    >
      {kept && (
        <IntegrationNotice
          tone="info"
          action={
            <span style={{ display: 'flex', gap: 8 }}>
              <Button size="sm" variant="ghost">
                Keep local
              </Button>
              <Button size="sm" icon={Restore}>
                Reattach…
              </Button>
            </span>
          }
        >
          3 tasks from Linear are still local copies from when this account was disconnected.
          Reattach to sync them again, or keep them as your own.
        </IntegrationNotice>
      )}
      <SettingsSection title="Accounts">
        <SettingsGroup>
          <AccountRow
            name="Acme"
            description="API key"
            status={<Status>Synced 3 min ago</Status>}
            menu={menu('Acme')}
          />
          <AccountRow
            name="Personal"
            description="Linear sign-in"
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
            label="Tasks · Acme"
            description="Issues assigned to you, with their projects."
            control={<Switch defaultChecked aria-label="Sync tasks from Acme" />}
          />
          <SettingsRow
            label="Tasks · Personal"
            description="Issues assigned to you, with their projects."
            control={<Switch defaultChecked disabled aria-label="Sync tasks from Personal" />}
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

/** Linear's page offering to reattach the tasks a disconnect kept: an offer, neutral */
export const LinearKeptCopies: Story = {
  name: 'Linear, kept tasks to reattach',
  render: () => <Linear kept />,
  globals: { theme: 'light' },
};

/**
 * Connecting Google Calendar: waiting while Google's sign-in page is open in the browser, the
 * Spinner over what to do there (features/integrations' SignInDialog).
 */
export const SigningIn: Story = {
  name: 'Google Calendar, signing in',
  render: () => (
    <>
      <GoogleCalendar />
      <Dialog defaultOpen>
        <DialogContent showClose={false}>
          <DialogHeader
            style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <ProviderTile provider="google-calendar" size={32} />
            <div>
              <DialogTitle>Connect Google Calendar</DialogTitle>
              <DialogDescription>To the Dev workspace</DialogDescription>
            </div>
          </DialogHeader>
          <div
            role="status"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
              padding: '24px 16px',
              textAlign: 'center',
            }}
          >
            <span style={{ display: 'inline-flex', marginBottom: 4, color: 'var(--foreground)' }}>
              <Spinner size={20} />
            </span>
            <p style={{ margin: 0, color: 'var(--foreground-strong)', fontWeight: 500 }}>
              Finish signing in in your browser…
            </p>
            <p style={{ margin: 0, color: 'var(--muted-foreground)' }}>
              Google’s sign-in page opened in your default browser. Allow access there and DevBrain
              picks up from here.
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost">Cancel</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  ),
  globals: { theme: 'light' },
};
