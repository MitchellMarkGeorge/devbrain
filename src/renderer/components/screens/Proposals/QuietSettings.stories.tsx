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
import { ChevronDown, FolderOpen, Plus, RefreshCw, RotateCcw } from 'lucide-react';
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
  children,
}: {
  section: SettingsSection;
  lead: string;
  children: ReactNode;
}) {
  return (
    <QuietWindow
      title={`Settings · ${section}`}
      sidebar={<QuietSettingsSidebar active={section} />}
    >
      <div className={styles.page}>
        <div className={styles.column}>
          <header>
            <h1 className={styles.title}>{section}</h1>
            <p className={styles.lead}>{lead}</p>
          </header>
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

/** An account's card: its tile, name and state, its actions; a notice when it needs you; its sources. */
function Account({
  provider,
  name,
  who,
  signIn,
  state,
  warn,
  notice,
  children,
}: {
  provider: 'linear' | 'google-calendar';
  name: string;
  who: string;
  signIn: ReactNode;
  state: string;
  warn?: boolean;
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.card}>
      <div className={styles.account}>
        <ProviderTile provider={provider} />
        <span className={styles.text}>
          <span className={styles.accountName}>
            {name}
            <span className={cx(styles.state, warn && styles.stateWarn)}>{state}</span>
          </span>
          <span className={styles.hint}>
            {who} · {signIn}
          </span>
        </span>
        <QButton variant="ghost" size="sm">
          Disconnect…
        </QButton>
      </div>
      {notice}
      {children}
    </div>
  );
}

const CALENDARS = [
  { name: 'Work', color: 'green', on: true },
  { name: 'Team events', color: 'blue', on: true },
  { name: 'Holidays', color: 'red', on: false },
];

function Integrations() {
  return (
    <SettingsPage
      section="Integrations"
      lead="Accounts connected to this workspace. What they bring in is read-only in DevBrain."
    >
      <section className={styles.group} aria-label="Accounts">
        <Account
          provider="google-calendar"
          name="Google Calendar"
          who="mitchell@surveymonkey.com"
          signIn="Google sign-in"
          state="Needs you"
          warn
          notice={
            <div className={styles.notice}>
              <span>
                Google rejected the saved sign-in, so nothing is syncing. Events already in DevBrain
                stay.
              </span>
              <QButton variant="primary" size="sm" icon={RotateCcw}>
                Reconnect
              </QButton>
            </div>
          }
        >
          <Row label="Events" hint="2 of 3 calendars · paused until you reconnect" stacked>
            <span className={styles.calendars}>
              {CALENDARS.map((c) => (
                <span key={c.name} className={styles.calendar}>
                  <span className={styles.dot} style={{ background: resolveColor(c.color) }} />
                  <span>{c.name}</span>
                  <QSwitch on={c.on} />
                </span>
              ))}
            </span>
          </Row>
        </Account>
        <Account
          provider="linear"
          name="Linear"
          who="Mitchell George, Acme"
          signIn="API key"
          state="Synced 3 min ago"
        >
          <Row label="Tasks" hint="Issues assigned to you, with their projects.">
            <QButton variant="ghost" size="sm" icon={RefreshCw}>
              Sync now
            </QButton>
            <QSwitch on />
          </Row>
        </Account>
      </section>
      <section className={styles.group}>
        <span>
          <QButton icon={Plus}>Connect an account</QButton>
        </span>
        <p className={styles.foot}>
          Turning a source off pauses it; turning it back on picks up where it left off. What it
          brought in stays until you disconnect.
        </p>
      </section>
    </SettingsPage>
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

/** An account that needs signing in again, and one that's well. */
export const IntegrationsSettings: Story = {
  name: 'Integrations',
  render: () => <Integrations />,
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const IntegrationsLight: Story = {
  name: 'Integrations (light)',
  render: () => <Integrations />,
  globals: { theme: 'light' },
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
