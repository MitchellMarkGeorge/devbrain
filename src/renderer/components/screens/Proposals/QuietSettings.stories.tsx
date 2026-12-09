/**
 * A proposal, not the design system: Settings in the "Quiet" direction. Settings' own sidebar
 * takes the app's (Back to app, then Current workspace and All workspaces); a section's page is a
 * 640px column: its title and what it covers, then its groups. A group is a card of rows, split by
 * inset hairlines; each row is a label, a line on what it does, and its control: a switch, a
 * segmented control, a select (the default button with a chevron, opening a menu), a field.
 *
 * Compare with Screens/Settings/Settings and Screens/Integrations, which show the same today.
 */
import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react';
import { ProviderTile } from '../../entities/ProviderTile';
import { resolveColor } from '../../types';
import styles from './QuietSettings.module.css';
import { cx, QButton, QField, QMenu, QMenuItem, QSegmented, QSwitch } from './QuietComponents';
import { QuietSettingsSidebar, QuietWindow, type SettingsSection } from './QuietFrame';

const meta = {
  title: 'Proposals/Quiet/Settings',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** A section's page: the settings' sidebar, then its title, its lead, and its groups. */
function SettingsPage({
  section,
  lead,
  title,
  header,
  children,
}: {
  section: SettingsSection;
  lead?: string;
  /** the window's title, when the page is deeper than the section (an integration's) */
  title?: string;
  /** a header of the page's own, in place of the section's title and lead */
  header?: ReactNode;
  children: ReactNode;
}) {
  return (
    <QuietWindow
      title={title ?? `Settings · ${section}`}
      sidebar={<QuietSettingsSidebar active={section} />}
    >
      <div className={styles.page}>
        <div className={styles.column}>
          {header ?? (
            <header>
              <h1 className={styles.title}>{section}</h1>
              <p className={styles.lead}>{lead}</p>
            </header>
          )}
          {children}
        </div>
      </div>
    </QuietWindow>
  );
}

/** A group: its name in the secondary grey, then its card. */
function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className={styles.group} aria-label={title}>
      {title && <h2 className={styles.groupTitle}>{title}</h2>}
      <div className={styles.card}>{children}</div>
    </section>
  );
}

/** A row: its label and what it does, its control at the end (or under it, `stacked`). */
function Row({
  label,
  hint,
  danger,
  stacked,
  children,
}: {
  label: string;
  hint?: ReactNode;
  danger?: boolean;
  stacked?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cx(styles.row, stacked && styles.rowStacked)}>
      <span className={styles.text}>
        <span className={cx(danger && styles.danger)}>{label}</span>
        {hint && <span className={styles.hint}>{hint}</span>}
      </span>
      <span className={styles.control}>{children}</span>
    </div>
  );
}

/** A select: the default button, its value and a chevron; it opens a menu of the choices. */
const Select = ({ value }: { value: string }) => (
  <QButton>
    {value}
    <ChevronDown size={14} strokeWidth={1.75} className={styles.chevron} />
  </QButton>
);

/** Appearance: three small windows, Dark, Light and System, the current one ringed. */
function ThemePicker({ current = 'Dark' }: { current?: 'Dark' | 'Light' | 'System' }) {
  const preview = (kind: string) => (
    <span
      className={cx(
        styles.preview,
        kind === 'Dark' && styles.previewDark,
        kind === 'Light' && styles.previewLight,
        kind === 'System' && styles.previewSystem,
      )}
    >
      {kind !== 'System' && (
        <>
          <span className={styles.previewSide}>
            <span />
            <span />
            <span />
          </span>
          <span className={styles.previewPanel}>
            <span />
            <span />
            <span />
            <span />
          </span>
        </>
      )}
    </span>
  );
  return (
    <div className={styles.themes} role="group" aria-label="Appearance">
      {(['Dark', 'Light', 'System'] as const).map((kind) => (
        <button key={kind} type="button" className={styles.theme} aria-pressed={kind === current}>
          {preview(kind)}
          {kind}
        </button>
      ))}
    </div>
  );
}

function Preferences({
  theme,
  startMenu = false,
}: {
  theme?: 'Dark' | 'Light';
  /** the start page's menu drawn open */
  startMenu?: boolean;
}) {
  return (
    <SettingsPage
      section="Preferences"
      lead="How DevBrain looks, opens and asks before it acts, in every workspace."
    >
      <Group title="Appearance">
        <Row label="Theme" hint="Pick one, or follow your system." stacked>
          <ThemePicker current={theme} />
        </Row>
        <Row label="Time format" hint="Used for times across DevBrain.">
          <QSegmented options={['12 hour', '24 hour']} value="12 hour" />
        </Row>
      </Group>
      <Group title="Opening">
        <Row label="Start page" hint="The page DevBrain opens to.">
          <span className={styles.anchor}>
            <Select value="Home" />
            {startMenu && (
              <span className={styles.hanging}>
                <QMenu>
                  <QMenuItem checked highlighted>
                    Home
                  </QMenuItem>
                  <QMenuItem>Focus</QMenuItem>
                  <QMenuItem>Tasks</QMenuItem>
                  <QMenuItem>Calendar</QMenuItem>
                </QMenu>
              </span>
            )}
          </span>
        </Row>
        <Row label="Reopen last page" hint="Open where you left off instead of the start page.">
          <QSwitch on />
        </Row>
        <Row label="Launch at login" hint="Open DevBrain when you log in.">
          <QSwitch on />
        </Row>
      </Group>
      <Group title="Confirmations">
        <Row
          label="Ask before moving to trash"
          hint="Confirm before a task, project or note goes to the trash."
        >
          <QSwitch />
        </Row>
        <Row label="Ask before deleting permanently" hint="Confirm before deleting from the trash.">
          <QSwitch on />
        </Row>
      </Group>
    </SettingsPage>
  );
}

const SWATCHES = ['green', 'blue', 'indigo', 'pink', 'red', 'amber'] as const;

function General() {
  return (
    <SettingsPage section="General" lead="This workspace’s name and colour.">
      <Group title="Workspace">
        <Row label="Name" hint="Shown in the sidebar and the window’s title.">
          <QField value="SurveyMonkey" width={220} />
        </Row>
        <Row label="Colour" hint="Colours the workspace’s tile.">
          <span className={styles.swatches} role="group" aria-label="Colour">
            {SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                aria-label={swatch}
                aria-pressed={swatch === 'green'}
                className={styles.swatch}
                style={{ '--swatch': resolveColor(swatch) } as CSSProperties}
              />
            ))}
          </span>
        </Row>
        <Row label="Folder" hint={<span className={styles.path}>~/DevBrain/SurveyMonkey</span>}>
          <QButton icon={FolderOpen}>Show in Finder</QButton>
        </Row>
      </Group>
      <Group title="Delete">
        <Row
          label="Delete workspace"
          danger
          hint="Deletes its tasks, notes and projects from this Mac. This can’t be undone."
        >
          <QButton variant="danger">Delete workspace…</QButton>
        </Row>
      </Group>
    </SettingsPage>
  );
}

/* ---------- Integrations: an index of rows, then a page per integration ---------- */

type Health = 'synced' | 'signed-out' | 'off';

/** A status at a row's end, or in an integration's details: a dot and a few words. */
function Status({ health, children }: { health: Health; children: ReactNode }) {
  return (
    <span className={styles.status} data-health={health}>
      {children}
    </span>
  );
}

/**
 * A row of the index: the provider's tile, its name and what it is (or whose it is), then its
 * status and a chevron, as the row opens the integration's page. One that needs you shows its
 * fix (Reconnect) before the chevron; one not connected shows Connect, and no chevron.
 */
function IntegrationRow({
  provider,
  name,
  line,
  health,
  status,
  action,
  open = true,
  hover,
}: {
  provider: 'linear' | 'google-calendar' | 'github';
  name: string;
  line: string;
  health?: Health;
  status?: string;
  action?: ReactNode;
  /** the row opens the integration's page */
  open?: boolean;
  hover?: boolean;
}) {
  return (
    <div
      className={cx(styles.intRow, open && styles.intRowOpen)}
      data-state={hover ? 'hover' : undefined}
    >
      <ProviderTile provider={provider} size={32} />
      <span className={styles.text}>
        <span className={styles.intName}>{name}</span>
        <span className={styles.hint}>{line}</span>
      </span>
      {health && status && <Status health={health}>{status}</Status>}
      {action}
      {open && <ChevronRight size={16} strokeWidth={1.75} className={styles.chev} />}
    </div>
  );
}

/**
 * The index: the accounts connected to the workspace, one row each, then the providers that can be
 * added. Calm by default: a row says how it's doing in a few words, and only one that needs you
 * carries a button.
 */
function Integrations({ state = 'attention' }: { state?: 'attention' | 'well' | 'none' }) {
  return (
    <SettingsPage
      section="Integrations"
      lead="Your meetings and issues, brought into this workspace and kept in sync. They’re read-only here."
    >
      {state !== 'none' && (
        <Group title="Connected">
          <IntegrationRow
            provider="google-calendar"
            name="Google Calendar"
            line="mitchell@surveymonkey.com · 2 calendars"
            health={state === 'attention' ? 'signed-out' : 'synced'}
            status={state === 'attention' ? 'Signed out' : 'Synced 2 min ago'}
            action={
              state === 'attention' && (
                <QButton variant="primary" size="sm">
                  Reconnect
                </QButton>
              )
            }
          />
          <IntegrationRow
            provider="linear"
            name="Linear"
            line="Mitchell George, Acme · 38 tasks"
            health="synced"
            status="Synced 3 min ago"
            hover={state === 'well'}
          />
          {state === 'well' && (
            <IntegrationRow
              provider="linear"
              name="Linear"
              line="Mitchell George, Personal"
              health="off"
              status="Off"
            />
          )}
        </Group>
      )}
      <Group title={state === 'none' ? 'Connect an account' : 'Add an account'}>
        <IntegrationRow
          provider="google-calendar"
          name="Google Calendar"
          line="Your meetings beside your tasks, with a note for each."
          open={false}
          action={<QButton size="sm">Connect</QButton>}
        />
        <IntegrationRow
          provider="linear"
          name="Linear"
          line="Issues assigned to you, as tasks with their projects."
          open={false}
          action={<QButton size="sm">Connect</QButton>}
        />
        <IntegrationRow
          provider="github"
          name="GitHub"
          line="Pull requests and branches for the tasks they belong to."
          open={false}
          action={<span className={styles.later}>Coming later</span>}
        />
      </Group>
    </SettingsPage>
  );
}

/** The details strip under an integration's name: a few facts in columns, its actions at the end. */
function Details({
  facts,
  actions,
}: {
  facts: { label: string; value: ReactNode }[];
  actions?: ReactNode;
}) {
  return (
    <div className={cx(styles.card, styles.details)}>
      {facts.map((fact) => (
        <span key={fact.label} className={styles.fact}>
          <span className={styles.factLabel}>{fact.label}</span>
          <span className={styles.factValue}>{fact.value}</span>
        </span>
      ))}
      <span className={styles.detailActions}>{actions}</span>
    </div>
  );
}

/**
 * An integration's page: back to the index, the provider's tile, name and what it does; the
 * details strip; a notice when it needs you; then its groups.
 */
function IntegrationPage({
  provider,
  name,
  tagline,
  details,
  notice,
  children,
}: {
  provider: 'linear' | 'google-calendar';
  name: string;
  tagline: string;
  details: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      section="Integrations"
      title={`Settings · ${name}`}
      header={
        <header className={styles.intHeader}>
          <button type="button" className={styles.back}>
            <ChevronLeft size={14} strokeWidth={1.75} />
            Integrations
          </button>
          <div className={styles.hero}>
            <ProviderTile provider={provider} size={44} />
            <span className={styles.text}>
              <h1 className={styles.title}>{name}</h1>
              <span className={styles.lead}>{tagline}</span>
            </span>
          </div>
          {details}
          {notice}
        </header>
      }
    >
      {children}
    </SettingsPage>
  );
}

/** What needs you, under the details: amber's tint, what happened and what stays, the fix. */
function Notice({ children, action }: { children: ReactNode; action: ReactNode }) {
  return (
    <div className={styles.notice} role="status">
      <TriangleAlert size={16} strokeWidth={1.75} className={styles.noticeIcon} />
      <span className={styles.noticeText}>{children}</span>
      {action}
    </div>
  );
}

const CALENDARS = [
  { name: 'Work', color: 'green', on: true, primary: true, events: '112 events' },
  { name: 'Team events', color: 'blue', on: true, events: '34 events' },
  { name: 'Holidays in United Kingdom', color: 'red', on: false, events: 'Hidden' },
];

function GoogleCalendarPage({ signedOut = false }: { signedOut?: boolean }) {
  return (
    <IntegrationPage
      provider="google-calendar"
      name="Google Calendar"
      tagline="Your meetings beside your tasks, with a note for each."
      details={
        <Details
          facts={[
            { label: 'Account', value: 'mitchell@surveymonkey.com' },
            { label: 'Signed in with', value: 'Google' },
            {
              label: 'Last synced',
              value: signedOut ? (
                <Status health="signed-out">Paused</Status>
              ) : (
                <Status health="synced">2 min ago</Status>
              ),
            },
          ]}
          actions={
            <>
              {!signedOut && (
                <QButton variant="ghost" size="sm" icon={RefreshCw}>
                  Sync now
                </QButton>
              )}
              <QButton variant="ghost" icon={Ellipsis} label="More" />
            </>
          }
        />
      }
      notice={
        signedOut && (
          <Notice
            action={
              <QButton variant="primary" size="sm" icon={RotateCcw}>
                Reconnect
              </QButton>
            }
          >
            <b>Google signed DevBrain out.</b> Nothing is syncing until you sign in again; events
            already here stay.
          </Notice>
        )
      }
    >
      <Group title="Calendars">
        {CALENDARS.map((c) => (
          <div key={c.name} className={cx(styles.row, styles.calRow)}>
            <span className={styles.calBar} style={{ background: resolveColor(c.color) }} />
            <span className={cx(styles.text, !c.on && styles.muted)}>
              <span>
                {c.name}
                {c.primary && <span className={styles.tag}>Primary</span>}
              </span>
            </span>
            <span className={styles.count}>{c.events}</span>
            <QSwitch on={c.on} />
          </div>
        ))}
      </Group>
      <Group title="In DevBrain">
        <Row label="Show tasks on the calendar" hint="Tasks with a due date sit on their day.">
          <QSwitch on />
        </Row>
        <Row
          label="Sync"
          hint="Turn off to pause this account; turning it on picks up where it left off."
        >
          <QSwitch on />
        </Row>
      </Group>
      <Group>
        <Row label="Disconnect" danger hint="Stops syncing and signs DevBrain out of this account.">
          <QButton variant="danger">Disconnect…</QButton>
        </Row>
      </Group>
    </IntegrationPage>
  );
}

function LinearPage() {
  return (
    <IntegrationPage
      provider="linear"
      name="Linear"
      tagline="Issues assigned to you, as tasks with their projects."
      details={
        <Details
          facts={[
            { label: 'Account', value: 'Mitchell George, Acme' },
            { label: 'Signed in with', value: 'API key' },
            { label: 'Last synced', value: <Status health="synced">3 min ago</Status> },
          ]}
          actions={
            <>
              <QButton variant="ghost" size="sm" icon={RefreshCw}>
                Sync now
              </QButton>
              <QButton variant="ghost" icon={Ellipsis} label="More" />
            </>
          }
        />
      }
    >
      <Group title="What comes in">
        <Row
          label="Tasks"
          hint="Issues assigned to you, with their projects. 38 open, in 4 projects."
        >
          <QSwitch on />
        </Row>
      </Group>
      <Group title="API key">
        <Row label="Key" hint={<span className={styles.path}>lin_api_••••••••••••3f2a</span>}>
          <QButton>Update key…</QButton>
        </Row>
      </Group>
      <Group>
        <Row label="Disconnect" danger hint="Stops syncing and forgets the key.">
          <QButton variant="danger">Disconnect…</QButton>
        </Row>
      </Group>
    </IntegrationPage>
  );
}

function TasksSettings() {
  return (
    <SettingsPage section="Tasks" lead="How tasks are made and listed, in every workspace.">
      <Group title="New tasks">
        <Row label="Priority" hint="Given to a new task.">
          <Select value="Medium" />
        </Row>
        <Row label="Due date" hint="Given to a new task.">
          <Select value="None" />
        </Row>
      </Group>
      <Group title="Lists">
        <Row label="View" hint="How task lists open.">
          <QSegmented options={['List', 'Grouped', 'Board']} value="Grouped" />
        </Row>
        <Row label="Sort" hint="How task lists are ordered.">
          <Select value="Due date" />
        </Row>
        <Row label="Show completed tasks" hint="Keep finished tasks in lists.">
          <QSwitch />
        </Row>
      </Group>
      <Group title="Focus">
        <Row label="Period" hint="The days Focus covers when you open it.">
          <Select value="Next 7 days" />
        </Row>
      </Group>
    </SettingsPage>
  );
}

function CalendarSettings() {
  return (
    <SettingsPage section="Calendar" lead="How the calendar looks, in every workspace.">
      <Group>
        <Row label="View" hint="How the calendar opens.">
          <Select value="Week" />
        </Row>
        <Row label="Week starts on" hint="The first day of the week in calendars.">
          <QSegmented options={['Sunday', 'Monday']} value="Monday" />
        </Row>
        <Row label="Hide weekends" hint="Monday to Friday only, in the week and month views.">
          <QSwitch />
        </Row>
        <Row label="Event length" hint="Given to a new event.">
          <Select value="30 minutes" />
        </Row>
      </Group>
    </SettingsPage>
  );
}

function DataStorage() {
  return (
    <SettingsPage
      section="Data & storage"
      lead="Where DevBrain keeps your workspaces, and putting its settings back."
    >
      <Group title="Storage">
        <Row
          label="Data folder"
          hint={<span className={styles.path}>~/DevBrain · 2 workspaces · 18 MB</span>}
        >
          <QButton icon={FolderOpen}>Show in Finder</QButton>
        </Row>
      </Group>
      <Group title="Reset">
        <Row
          label="Reset settings"
          hint="Puts every setting back to its default, in every workspace. Your data is kept."
        >
          <QButton>Reset settings…</QButton>
        </Row>
      </Group>
    </SettingsPage>
  );
}

/** Preferences: the theme as three small windows; switches, a segmented control, a select. */
export const PreferencesDark: Story = {
  name: 'Preferences (dark)',
  render: () => <Preferences theme="Dark" />,
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const PreferencesLight: Story = {
  name: 'Preferences (light)',
  render: () => <Preferences theme="Light" />,
  globals: { theme: 'light' },
};

/** A select open: its menu under it, the current choice checked. */
export const StartPageMenu: Story = {
  name: 'Preferences, the start page’s menu',
  render: () => <Preferences theme="Dark" startMenu />,
  globals: { theme: 'dark' },
};

/** The workspace's name, colour and folder, and deleting it. */
export const GeneralSettings: Story = {
  name: 'General',
  render: () => <General />,
  globals: { theme: 'dark' },
};

/** The index: Google signed out (its row carries Reconnect), Linear well, what can be added. */
export const IntegrationsSettings: Story = {
  name: 'Integrations',
  render: () => <Integrations />,
  globals: { theme: 'dark' },
};

/** All well, one row pointed at, a second Linear account turned off; in the light theme. */
export const IntegrationsLight: Story = {
  name: 'Integrations, all well (light)',
  render: () => <Integrations state="well" />,
  globals: { theme: 'light' },
};

/** Nothing connected yet. */
export const IntegrationsNone: Story = {
  name: 'Integrations, none yet',
  render: () => <Integrations state="none" />,
  globals: { theme: 'dark' },
};

/** Google Calendar's page, signed out: the notice under its details, with Reconnect. */
export const GoogleCalendar: Story = {
  name: 'Integrations › Google Calendar, signed out',
  render: () => <GoogleCalendarPage signedOut />,
  globals: { theme: 'dark' },
};

/** Google Calendar's page, syncing, in the light theme. */
export const GoogleCalendarLight: Story = {
  name: 'Integrations › Google Calendar (light)',
  render: () => <GoogleCalendarPage />,
  globals: { theme: 'light' },
};

/** Linear's page: what comes in, the key, disconnecting. */
export const Linear: Story = {
  name: 'Integrations › Linear',
  render: () => <LinearPage />,
  globals: { theme: 'dark' },
};

export const Tasks: Story = {
  render: () => <TasksSettings />,
  globals: { theme: 'dark' },
};

export const Calendar: Story = {
  render: () => <CalendarSettings />,
  globals: { theme: 'light' },
};

export const DataAndStorage: Story = {
  name: 'Data & storage',
  render: () => <DataStorage />,
  globals: { theme: 'dark' },
};
