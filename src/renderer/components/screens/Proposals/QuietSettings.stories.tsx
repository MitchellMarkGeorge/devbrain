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
  Plus,
  RotateCcw,
  Search,
  TriangleAlert,
} from 'lucide-react';
import { ProviderTile } from '../../entities/ProviderTile';
import { resolveColor } from '../../types';
import base from './QuietBase.module.css';
import tasks from './QuietTasks.module.css';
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

/* ---------- Integrations: an index of integrations, then a page per integration ---------- */

type Health = 'synced' | 'signed-out' | 'off';

/** A status at a row's end: a dot and a few words. */
function Status({ health, children }: { health: Health; children: ReactNode }) {
  return (
    <span className={styles.status} data-health={health}>
      {children}
    </span>
  );
}

/** A provider DevBrain draws a tile for, or one to come (a letter on the control surface). */
type Provider = 'linear' | 'google-calendar' | 'github';

function Tile({ provider, letter, size }: { provider?: Provider; letter?: string; size: number }) {
  return provider ? (
    <ProviderTile provider={provider} size={size} />
  ) : (
    <span
      className={styles.letterTile}
      style={{ width: size, height: size, borderRadius: size / 4 }}
      aria-hidden
    >
      {letter}
    </span>
  );
}

interface Integration {
  name: string;
  kind: 'Calendars' | 'Issues & tasks' | 'Code' | 'Messages';
  provider?: Provider;
  /** what it brings in, while not connected */
  about: string;
  /** connected: whose it is and what it brings, its health and status */
  connected?: { line: string; health: Health; status: string };
  later?: boolean;
}

const KINDS = ['Calendars', 'Issues & tasks', 'Code', 'Messages'] as const;

/** The integrations DevBrain has, and (in `many`) the shape of the page once it has more. */
function integrations(state: 'attention' | 'well' | 'none', many: boolean): Integration[] {
  const list: Integration[] = [
    {
      name: 'Google Calendar',
      kind: 'Calendars',
      provider: 'google-calendar',
      about: 'Your meetings beside your tasks, with a note for each.',
      connected:
        state === 'none'
          ? undefined
          : state === 'attention'
            ? { line: 'mitchell@surveymonkey.com', health: 'signed-out', status: 'Signed out' }
            : { line: 'mitchell@surveymonkey.com', health: 'synced', status: 'Synced 2 min ago' },
    },
    {
      name: 'Linear',
      kind: 'Issues & tasks',
      provider: 'linear',
      about: 'Issues assigned to you, as tasks with their projects.',
      connected:
        state === 'none'
          ? undefined
          : {
              line: state === 'well' ? '2 accounts · Acme, Personal' : 'Mitchell George, Acme',
              health: 'synced',
              status: 'Synced 3 min ago',
            },
    },
    {
      name: 'GitHub',
      kind: 'Code',
      provider: 'github',
      about: 'Pull requests and branches for the tasks they belong to.',
      later: true,
    },
  ];
  if (!many) return list;
  // illustrative only: what the index looks like with more to choose from
  return [
    ...list,
    {
      name: 'Outlook Calendar',
      kind: 'Calendars',
      about: 'Meetings from Microsoft 365.',
      later: true,
    },
    { name: 'Apple Calendar', kind: 'Calendars', about: 'Calendars from iCloud.' },
    {
      name: 'Jira',
      kind: 'Issues & tasks',
      about: 'Issues assigned to you, as tasks.',
      later: true,
    },
    { name: 'GitLab', kind: 'Code', about: 'Merge requests for linked tasks.' },
    { name: 'Slack', kind: 'Messages', about: 'Save a message as a task or a note.' },
  ];
}

/**
 * An integration's row: its tile, name and one line (whose it is, once connected; what it brings,
 * before), then how it's doing and a chevron, as every row opens the integration's page. Not
 * connected, it says Connect in place of a status; one that needs you carries its fix.
 */
function IntegrationRow({ item, hover }: { item: Integration; hover?: boolean }) {
  const { connected } = item;
  return (
    <div
      className={cx(styles.intRow, !item.later && styles.intRowOpen)}
      data-state={hover ? 'hover' : undefined}
    >
      <Tile provider={item.provider} letter={item.name[0]} size={32} />
      <span className={styles.text}>
        <span className={styles.intName}>{item.name}</span>
        <span className={styles.hint}>{connected ? connected.line : item.about}</span>
      </span>
      {connected ? (
        <>
          <Status health={connected.health}>{connected.status}</Status>
          {connected.health === 'signed-out' && (
            <QButton variant="primary" size="sm">
              Reconnect
            </QButton>
          )}
        </>
      ) : item.later ? (
        <span className={styles.later}>Coming later</span>
      ) : (
        <span className={styles.connect}>Connect</span>
      )}
      {!item.later && <ChevronRight size={16} strokeWidth={1.75} className={styles.chev} />}
    </div>
  );
}

/**
 * The index: each integration once, connected or not, in one card (in groups by what it brings in
 * once there are more than six). Its row says which; the page it opens connects, or shows its
 * accounts. "Connected" narrows the page to
 * the ones in use, and the search to a name, so it stays short however many there are.
 */
function Integrations({
  state = 'attention',
  view = 'All',
  many = false,
  query = '',
}: {
  state?: 'attention' | 'well' | 'none';
  view?: 'All' | 'Connected';
  many?: boolean;
  query?: string;
}) {
  const all = integrations(state, many);
  const shown = all.filter(
    (i) => (view === 'All' || i.connected) && i.name.toLowerCase().includes(query.toLowerCase()),
  );
  const connected = all.filter((i) => i.connected).length;
  return (
    <SettingsPage
      section="Integrations"
      lead="Your meetings and issues, brought into this workspace and kept in sync. They’re read-only here."
    >
      <div className={styles.indexBar}>
        <div className={tasks.tabs} role="group" aria-label="Show">
          {(['All', 'Connected'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className={cx(tasks.tab, v === view && base.control)}
              aria-pressed={v === view}
            >
              {v}
              {v === 'Connected' && connected > 0 && (
                <span className={styles.tabCount}>{connected}</span>
              )}
            </button>
          ))}
        </div>
        <QField icon={Search} placeholder="Search integrations" value={query} width={220} />
      </div>
      {all.length <= 6 ? (
        <Group>
          {shown.map((item) => (
            <IntegrationRow key={item.name} item={item} />
          ))}
        </Group>
      ) : (
        KINDS.map((kind) => {
          const rows = shown.filter((i) => i.kind === kind);
          if (!rows.length) return null;
          return (
            <Group key={kind} title={kind}>
              {rows.map((item) => (
                <IntegrationRow
                  key={item.name}
                  item={item}
                  hover={state === 'well' && item.name === 'Linear'}
                />
              ))}
            </Group>
          );
        })
      )}
    </SettingsPage>
  );
}

/** An account of an integration: its initial, its name and how it signs in, its status, its menu. */
function AccountRow({
  name,
  line,
  health,
  status,
  action,
}: {
  name: string;
  line: string;
  health: Health;
  status: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.intRow}>
      <span className={styles.avatar} data-health={health} aria-hidden>
        {name[0]}
      </span>
      <span className={styles.text}>
        <span className={styles.intName}>{name}</span>
        <span className={styles.hint}>{line}</span>
      </span>
      <Status health={health}>{status}</Status>
      {action}
      <QButton variant="ghost" icon={Ellipsis} label={`${name}: more`} />
    </div>
  );
}

/** "+ Add another account", the accounts' last row. */
const AddAccount = () => (
  <div className={cx(styles.intRow, styles.intRowOpen, styles.addRow)}>
    <span className={styles.addIcon}>
      <Plus size={14} strokeWidth={1.75} />
    </span>
    Add another account
  </div>
);

/**
 * An integration's page: back to the index, the provider's tile, name and what it does; then its
 * accounts (each with its status and a menu: Sync now, Update key, Disconnect…), a notice when one
 * needs you; then what it brings in and how it shows in DevBrain.
 */
function IntegrationPage({
  provider,
  name,
  tagline,
  children,
}: {
  provider: Provider;
  name: string;
  tagline: string;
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
        </header>
      }
    >
      {children}
    </SettingsPage>
  );
}

/** What needs you, above the accounts: amber's tint, what happened and what stays, the fix. */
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
    >
      {signedOut && (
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
      )}
      <Group title="Accounts">
        <AccountRow
          name="mitchell@surveymonkey.com"
          line="Google sign-in"
          health={signedOut ? 'signed-out' : 'synced'}
          status={signedOut ? 'Signed out' : 'Synced 2 min ago'}
        />
        <AddAccount />
      </Group>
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
    >
      <Group title="Accounts">
        <AccountRow
          name="Acme"
          line="Mitchell George · API key · 38 tasks, 4 projects"
          health="synced"
          status="Synced 3 min ago"
        />
        <AccountRow name="Personal" line="Mitchell George · API key" health="off" status="Off" />
        <AddAccount />
      </Group>
      <Group title="What comes in">
        <Row label="Tasks" hint="Issues assigned to you, with their projects.">
          <QSwitch on />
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

/** The index: each integration once, by kind; Google signed out, with Reconnect on its row. */
export const IntegrationsSettings: Story = {
  name: 'Integrations',
  render: () => <Integrations />,
  globals: { theme: 'dark' },
};

/** Narrowed to the connected ones, all well, in the light theme. */
export const IntegrationsConnected: Story = {
  name: 'Integrations, connected (light)',
  render: () => <Integrations state="well" view="Connected" />,
  globals: { theme: 'light' },
};

/** Illustrative: the index with more integrations to choose from, still one row each. */
export const IntegrationsMany: Story = {
  name: 'Integrations, with many more',
  render: () => <Integrations state="well" many />,
  globals: { theme: 'dark' },
};

/** Searching narrows the groups to the names that match. */
export const IntegrationsSearch: Story = {
  name: 'Integrations, searching (light)',
  render: () => <Integrations state="well" many query="cal" />,
  globals: { theme: 'light' },
};

/** Nothing connected yet: every row says Connect. */
export const IntegrationsNone: Story = {
  name: 'Integrations, none yet',
  render: () => <Integrations state="none" />,
  globals: { theme: 'dark' },
};

/** Google Calendar's page, signed out: the notice above its accounts. */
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

/** Linear's page with two accounts, one turned off. */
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
