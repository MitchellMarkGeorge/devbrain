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
  CalendarDays,
  ChevronDown,
  CircleCheck,
  Ellipsis,
  FolderOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { ProviderTile } from '../../entities/ProviderTile';
import { resolveColor } from '../../types';
import base from './QuietBase.module.css';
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

type AccountState = 'synced' | 'needs-you' | 'off';

/** The account's state as a small capsule: a dot and a word, amber's tint when it needs you. */
function StateBadge({ state, synced }: { state: AccountState; synced?: string }) {
  return (
    <span
      className={cx(styles.badge, state === 'needs-you' && styles.badgeWarn)}
      data-state={state}
    >
      {state === 'synced' ? synced : state === 'needs-you' ? 'Needs you' : 'Off'}
    </span>
  );
}

/**
 * A source of an account: what it brings in (its icon on a tile), what it is, how it's doing,
 * and its switch; what it's made of (a calendar each) nested under it.
 */
function Source({
  icon: Icon,
  title,
  hint,
  status,
  warn,
  on,
  disabled,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  status?: string;
  warn?: boolean;
  on?: boolean;
  disabled?: boolean;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={cx(styles.source, disabled && styles.sourceOff)}>
      <div className={styles.sourceHead}>
        <span className={cx(base.control, styles.sourceTile)}>
          <Icon size={14} strokeWidth={1.75} />
        </span>
        <span className={styles.text}>
          {title}
          <span className={styles.hint}>{hint}</span>
        </span>
        {action}
        {status && (
          <span className={cx(styles.sourceStatus, warn && styles.warnText)}>{status}</span>
        )}
        <QSwitch on={on} state={disabled ? 'disabled' : undefined} />
      </div>
      {children}
    </div>
  );
}

/**
 * An account: a card. Its head is the provider's tile, its name and state, who it signs in as and
 * how, then its menu (Update key, Disconnect…) and the switch that pauses all of it. When it needs
 * you, a notice under the head says what happened, what stays, and the one thing to do. Its sources
 * follow, under a hairline.
 */
function Account({
  provider,
  name,
  who,
  state,
  synced,
  notice,
  children,
}: {
  provider: 'linear' | 'google-calendar';
  name: string;
  who: string;
  state: AccountState;
  synced?: string;
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className={cx(styles.card, styles.account, state === 'off' && styles.accountOff)}>
      <header className={styles.accountHead}>
        <ProviderTile provider={provider} size={36} />
        <span className={styles.text}>
          <span className={styles.accountName}>
            {name}
            <StateBadge state={state} synced={synced} />
          </span>
          <span className={styles.hint}>{who}</span>
        </span>
        <QButton variant="ghost" icon={Ellipsis} label={`${name} account`} />
        <QSwitch on={state !== 'off'} />
      </header>
      {notice}
      <div className={styles.sources}>{children}</div>
    </article>
  );
}

/** A notice in an account's card: amber's tint, what happened and what stays, and the fix. */
function Notice({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <div className={styles.notice} role="status">
      <TriangleAlert size={16} strokeWidth={1.75} className={styles.noticeIcon} />
      <span className={styles.text}>
        <b>{title}</b>
        <span className={styles.hint}>{children}</span>
      </span>
      {action}
    </div>
  );
}

const CALENDARS = [
  { name: 'Work', color: 'green', on: true, primary: true },
  { name: 'Team events', color: 'blue', on: true },
  { name: 'Holidays in United Kingdom', color: 'red', on: false },
];

/** A calendar under its source: its colour, its name, its switch. */
function Calendars() {
  return (
    <div className={styles.nested}>
      {CALENDARS.map((c) => (
        <div key={c.name} className={styles.nestedRow}>
          <span className={styles.swatchSquare} style={{ background: resolveColor(c.color) }} />
          <span className={styles.nestedName}>
            {c.name}
            {c.primary && <span className={styles.tag}>Primary</span>}
          </span>
          <QSwitch on={c.on} />
        </div>
      ))}
    </div>
  );
}

const AVAILABLE = [
  {
    provider: 'linear' as const,
    name: 'Linear',
    text: 'Issues assigned to you come in as tasks, with their projects, and stay in sync.',
    action: 'Connect',
  },
  {
    provider: 'google-calendar' as const,
    name: 'Google Calendar',
    text: 'Your meetings beside your tasks, with a note for each.',
    action: 'Connect',
  },
  {
    provider: 'github' as const,
    name: 'GitHub',
    text: 'Pull requests and branches for the tasks they belong to.',
    later: true,
  },
];

/** A provider to add: its tile, what it brings in, Connect (or "Coming later"). */
function Available({ only }: { only?: string[] }) {
  return (
    <div className={styles.available}>
      {AVAILABLE.filter((p) => !only || only.includes(p.name)).map((p) => (
        <article key={p.name} className={cx(styles.card, styles.provider)}>
          <ProviderTile provider={p.provider} size={32} />
          <span className={styles.providerName}>{p.name}</span>
          <span className={styles.hint}>{p.text}</span>
          <span className={styles.providerFoot}>
            {p.later ? (
              <span className={styles.badge} data-state="off">
                Coming later
              </span>
            ) : (
              <QButton size="sm" icon={Plus}>
                {p.action}
              </QButton>
            )}
          </span>
        </article>
      ))}
    </div>
  );
}

/**
 * Integrations: the accounts connected to this workspace, each a card of its sources; then what
 * can be added, as cards. `state`: Google needs signing in again (`attention`), all is well
 * (`well`), or nothing is connected yet (`none`).
 */
function Integrations({ state = 'attention' }: { state?: 'attention' | 'well' | 'none' }) {
  const google = state === 'attention' ? 'needs-you' : 'synced';
  return (
    <SettingsPage
      section="Integrations"
      lead="Accounts connected to this workspace. What they bring in is read-only in DevBrain."
    >
      {state !== 'none' && (
        <section className={styles.group} aria-label="Connected">
          <h2 className={styles.groupTitle}>Connected</h2>
          <Account
            provider="google-calendar"
            name="Google Calendar"
            who="mitchell@surveymonkey.com · Google sign-in"
            state={google}
            synced="Synced 2 min ago"
            notice={
              google === 'needs-you' && (
                <Notice
                  title="Google signed DevBrain out"
                  action={
                    <QButton variant="primary" size="sm" icon={RotateCcw}>
                      Reconnect
                    </QButton>
                  }
                >
                  Nothing from this account is syncing. Events already in DevBrain stay.
                </Notice>
              )
            }
          >
            <Source
              icon={CalendarDays}
              title="Events"
              hint="2 of 3 calendars"
              status={google === 'needs-you' ? 'Paused' : '146 events'}
              warn={google === 'needs-you'}
              on
            >
              <Calendars />
            </Source>
          </Account>
          <Account
            provider="linear"
            name="Linear"
            who="Mitchell George, Acme · API key"
            state="synced"
            synced="Synced 3 min ago"
          >
            <Source
              icon={CircleCheck}
              title="Tasks"
              hint="Issues assigned to you, with their projects"
              status="38 tasks · 4 projects"
              action={
                <QButton variant="ghost" size="sm" icon={RefreshCw}>
                  Sync now
                </QButton>
              }
              on
            />
          </Account>
          {state === 'well' && (
            <Account
              provider="linear"
              name="Linear"
              who="Mitchell George, Personal · API key"
              state="off"
            >
              <Source
                icon={CircleCheck}
                title="Tasks"
                hint="Off: what it brought in is kept"
                disabled
              />
            </Account>
          )}
        </section>
      )}
      <section className={styles.group} aria-label="Add">
        <h2 className={styles.groupTitle}>
          {state === 'none' ? 'Connect an account' : 'Add another'}
        </h2>
        <Available />
        <p className={styles.foot}>
          Turning an account off pauses its sources; turning it back on picks up where it left off.
          What it brought in stays until you disconnect it.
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

/** Google needs signing in again: the notice in its card, its source paused; Linear is well. */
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

/** All well, with a second Linear account turned off. */
export const IntegrationsWell: Story = {
  name: 'Integrations, all well',
  render: () => <Integrations state="well" />,
  globals: { theme: 'dark' },
};

/** Nothing connected yet: what can be, as cards. */
export const IntegrationsNone: Story = {
  name: 'Integrations, none yet',
  render: () => <Integrations state="none" />,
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
