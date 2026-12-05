/**
 * Proposals, not built: ways to make the Focus grouping easier to reach and fit the period the
 * user plans in. Each story draws one change over the same sample tasks, with the app's own
 * components; nothing here is wired to the app.
 *
 * 1. A **Focus** entry in the sidebar, which opens the task list grouped by Focus with no filters.
 * 2. **Go to Focus** in ⌘K, with a shortcut of its own (`g f`).
 * 3. A **Focus period** setting (the next 7 days, the next 14, or this week). Focus keeps its four
 *    groups, and **Up next** covers the period: what is due, starts or has time scheduled in it.
 *    Everything after the period is Backlog.
 * 4. A project's **Tasks** tab grouped by Focus when that is the default view.
 * 5. The one other thing drawn on Focus: the **project deadlines** that fall in the period.
 * 6. Ways the Focus page could **look** so it reads as its own place rather than a grouping of
 *    Tasks: a heading of its own, the work in progress drawn apart, Up next ruled by day, the
 *    three together, and two layouts other apps use (lanes, and the list beside the calendar).
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  ArrowLeft,
  Calendar,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Crosshair,
  Database,
  Ellipsis,
  FileText,
  Folder,
  FolderInput,
  House,
  Layers,
  LayoutDashboard,
  PanelTop,
  Settings,
  SlidersHorizontal,
  Trash2,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { EventInput } from '@fullcalendar/react';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
// the app's own project page styles (its tabs' bar)
import projectPage from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import {
  Command,
  CommandCollection,
  CommandDialog,
  CommandFooter,
  CommandGroup,
  CommandHint,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../ui/Command';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { Kbd } from '../../ui/Kbd';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../../ui/Select';
import { Switch } from '../../ui/Switch';
import { Tabs, TabsList, TabsTab } from '../../ui/Tabs';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { TooltipProvider } from '../../ui/Tooltip';
import { Heading } from '../../layout/Heading';
import { Text } from '../../layout/Text';
import { Board, BoardColumn } from '../../board/BoardColumn';
import { BoardCard } from '../../board/BoardCard';
import { CalendarView, calendarEventInput } from '../../calendar/CalendarView';
import { NOW, WEEK_EVENTS } from '../Calendar/data';
import { EntityPill } from '../../entities/EntityPill';
import { StatusIcon } from '../../entities/StatusIcon';
import { GroupHeading } from '../../lists/GroupHeading';
import { DemoToolbarEnd, DemoToolbarStart } from '../../lists/ListToolbar/fixtures';
import { TaskList } from '../../lists/TaskList';
import type { TaskRowData } from '../../lists/TaskRow';
import {
  sampleEventLink,
  sampleLinear,
  sampleNoteLink,
  sampleParent,
  sampleProject,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import { storyDay } from '../../lib/story-dates';
import { SettingsGroup, SettingsRow, SettingsSection } from '../../settings/SettingsGroup';
import { PageContent, PageFavoriteButton, PageMenuButton, PageToolbar } from '../../shell/Page';
import {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarFooter,
  SidebarFooterActions,
  SidebarGroup,
  SidebarItem,
} from '../../shell/Sidebar';
import { statusVar } from '../../types';
import { ScreenFrame } from '../Shell/AppFrame';

const meta = {
  title: 'Screens/Tasks/Focus proposal',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/*
 * The sample tasks. The stories' day is Monday 22 Jun 2026, so the next 7 days end on Sunday the
 * 28th and the next 14 on Sunday 5 Jul.
 */

const AUTH = sampleProject('Auth Overhaul', 'blue');
const GATEWAY = sampleProject('API Gateway v2', 'amber');
const REVAMP = sampleProject('User Interface Revamp', 'indigo');

const IN_PROGRESS: TaskRowData[] = [
  sampleTask({
    id: 'tsk_pkce' as TaskId,
    title: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(2),
    external: sampleLinear('ENG-124'),
    subtaskProgress: { completed: 2, total: 4 },
    project: AUTH,
    link: sampleEventLink('Mitchell / Jesse 1:1', 'green'),
  }),
  sampleTask({
    id: 'tsk_mobile' as TaskId,
    title: 'Mobile fallback',
    priority: TaskPriority.HIGH,
    dueDate: storyDay(2),
    external: sampleLinear('ENG-128'),
    parentTask: sampleParent('Implement OAuth2 PKCE flow'),
    project: AUTH,
    depth: 1,
  }),
  sampleTask({
    id: 'tsk_verifier' as TaskId,
    title: 'Store the code verifier',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.MEDIUM,
    parentTask: sampleParent('Implement OAuth2 PKCE flow'),
    project: AUTH,
    depth: 1,
  }),
  sampleTask({
    id: 'tsk_refresh' as TaskId,
    title: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(-4),
    external: sampleLinear('ENG-131'),
    project: AUTH,
  }),
  sampleTask({
    id: 'tsk_signup' as TaskId,
    title: 'Cut the sign-up form to two fields',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(1),
    project: REVAMP,
  }),
];

const OVERDUE: TaskRowData[] = [
  sampleTask({
    id: 'tsk_audit' as TaskId,
    title: 'Audit token storage',
    priority: TaskPriority.HIGH,
    dueDate: storyDay(-3),
    external: sampleLinear('ENG-118'),
    project: AUTH,
  }),
];

// due, or starting, by Sunday the 28th
const THIS_WEEK: TaskRowData[] = [
  sampleTask({
    id: 'tsk_guide' as TaskId,
    title: 'Write PKCE migration guide',
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(0),
    project: AUTH,
    link: sampleNoteLink('PKCE design notes'),
  }),
  sampleTask({
    id: 'tsk_database' as TaskId,
    title: 'Integrate database connection',
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(4),
    external: sampleLinear('ENG-140'),
    project: GATEWAY,
  }),
  sampleTask({
    id: 'tsk_rate_limit' as TaskId,
    title: 'Rate limit by key, not by IP',
    priority: TaskPriority.HIGH,
    startDate: storyDay(2),
    dueDate: storyDay(12),
    project: GATEWAY,
  }),
];

// due in the week after: Backlog for a period of 7 days, Up next for 14
const NEXT_WEEK: TaskRowData[] = [
  sampleTask({
    id: 'tsk_certificate' as TaskId,
    title: 'Renew the code-signing certificate',
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(7),
  }),
  sampleTask({
    id: 'tsk_mockups' as TaskId,
    title: 'Create user interface mockups',
    dueDate: storyDay(8),
    subtaskProgress: { completed: 1, total: 4 },
    project: REVAMP,
  }),
  sampleTask({
    id: 'tsk_e2e' as TaskId,
    title: 'Add PKCE end-to-end tests',
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(11),
    external: sampleLinear('ENG-138'),
    project: AUTH,
  }),
];

// due after the next two weeks: Backlog for every period
const LATER: TaskRowData[] = [
  sampleTask({
    id: 'tsk_empty_states' as TaskId,
    title: 'Redraw the empty states',
    dueDate: storyDay(24),
    project: REVAMP,
  }),
];

const UNDATED: TaskRowData[] = [
  sampleTask({
    id: 'tsk_providers' as TaskId,
    title: 'Evaluate auth providers for SSO',
    project: AUTH,
  }),
  sampleTask({
    id: 'tsk_webhooks' as TaskId,
    title: 'Document webhook retries',
    project: GATEWAY,
  }),
  sampleTask({ id: 'tsk_changelog' as TaskId, title: 'Write the changelog for 2.4' }),
];

/** The Focus period: the setting proposed in `FocusPeriodSetting`. */
type Period = '7' | '14' | 'week';

// the days Up next covers, said beside its name. The stories' day is a Monday, so the next 7 days
// and this week cover the same days.
const PERIOD_DAYS: Record<Period, string> = {
  '7': 'Jun 22 – 28',
  '14': 'Jun 22 – Jul 5',
  week: 'Jun 22 – 28',
};

interface FocusListProps {
  period?: Period;
  /** one project's tasks, for its Tasks tab: the project pill is left off the rows */
  project?: string;
  /** groups left out, as another part of the page draws them */
  omit?: string[];
  /** Up next ruled by day: each day's tasks under its date (story 6) */
  byDay?: boolean;
  /** leaves the period's dates off Up next, as the page's heading says them */
  plainUpNext?: boolean;
  showProject?: boolean;
}

/** Up next by day: each task under the day it is due or starts. */
const UP_NEXT_DAYS: { id: string; label: string; second: boolean; tasks: TaskRowData[] }[] = [
  { id: 'd0', label: 'Today', second: false, tasks: [THIS_WEEK[0]!] },
  { id: 'd2', label: 'Wed 24', second: false, tasks: [THIS_WEEK[2]!] },
  { id: 'd4', label: 'Fri 26', second: false, tasks: [THIS_WEEK[1]!] },
  { id: 'd7', label: 'Mon 29', second: true, tasks: [NEXT_WEEK[0]!] },
  { id: 'd8', label: 'Tue 30', second: true, tasks: [NEXT_WEEK[1]!] },
  { id: 'd11', label: 'Fri 3 Jul', second: true, tasks: [NEXT_WEEK[2]!] },
];

/** A day's rule in Up next: its date, quieter than a group's heading. */
function DayRule({ label }: { label: string }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '10px 12px 4px 36px',
        color: 'var(--muted-foreground)',
        font: 'var(--font-weight-medium) var(--text-xs) / var(--text-xs-leading) var(--font-sans)',
      }}
    >
      {label}
      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  );
}

/**
 * The task list grouped by Focus, scoped to the period: what is in progress and overdue, Up next
 * with the period's dated work, and Backlog, folded at first.
 */
function FocusList({
  period = '7',
  project,
  omit = [],
  byDay,
  plainUpNext,
  showProject = !project,
}: FocusListProps) {
  const [collapsed, setCollapsed] = useState<string[]>(['backlog']);
  const mine = (tasks: TaskRowData[]) =>
    project ? tasks.filter((task) => task.project?.title === project) : tasks;
  const groups = [
    {
      id: 'inProgress',
      label: 'In progress',
      icon: <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />,
      color: statusVar(TaskStatus.IN_PROGRESS),
      tasks: mine(IN_PROGRESS),
    },
    {
      id: 'overdue',
      label: 'Overdue',
      icon: CircleAlert,
      color: 'var(--status-overdue)',
      tasks: mine(OVERDUE),
    },
    {
      id: 'upNext',
      label: 'Up next',
      subtitle: plainUpNext ? undefined : PERIOD_DAYS[period],
      icon: Calendar,
      tasks: mine(period === '14' ? [...THIS_WEEK, ...NEXT_WEEK] : THIS_WEEK),
    },
    {
      id: 'backlog',
      label: 'Backlog',
      icon: Layers,
      tasks: mine(period === '14' ? [...LATER, ...UNDATED] : [...NEXT_WEEK, ...LATER, ...UNDATED]),
    },
  ].filter((group) => group.tasks.length > 0 && !omit.includes(group.id));

  return (
    <TaskList
      nested
      showProject={showProject}
      selectionBar={false}
      groups={groups.flatMap((group) => {
        const folded = collapsed.includes(group.id);
        const days =
          byDay && group.id === 'upNext'
            ? UP_NEXT_DAYS.filter((day) => period === '14' || !day.second)
            : undefined;
        const heading = {
          id: group.id,
          collapsed: folded,
          tasks: days ? [] : group.tasks,
          heading: (
            <GroupHeading
              label={group.label}
              subtitle={group.subtitle}
              icon={group.icon}
              color={group.color}
              count={group.tasks.length}
              collapsed={folded}
              onCollapsedChange={(next) =>
                setCollapsed((ids) =>
                  next ? [...ids, group.id] : ids.filter((id) => id !== group.id),
                )
              }
              onAddTask={() => {}}
            />
          ),
        };
        if (!days || folded) return [heading];
        return [
          heading,
          ...days.map((day) => ({
            id: day.id,
            tasks: day.tasks,
            heading: <DayRule label={day.label} />,
          })),
        ];
      })}
    />
  );
}

/** The tasks page's toolbar with Display on the Focus grouping. */
function FocusToolbar() {
  return (
    <PageToolbar
      start={<DemoToolbarStart list="tasks" />}
      end={<DemoToolbarEnd list="tasks" groupBy="focus" />}
    />
  );
}

type SidebarPage = 'Home' | 'Focus' | 'Tasks' | 'Projects' | 'Notes' | 'Calendar';

const NAV: { label: SidebarPage; icon: LucideIcon }[] = [
  { label: 'Home', icon: House },
  { label: 'Focus', icon: Crosshair },
  { label: 'Tasks', icon: CircleCheck },
  { label: 'Projects', icon: Folder },
  { label: 'Notes', icon: FileText },
  { label: 'Calendar', icon: Calendar },
];

/** The app's sidebar with the proposed Focus entry, between Home and Tasks. */
function ProposedSidebar({ active }: { active: SidebarPage }) {
  return (
    <Sidebar>
      <SidebarContent>
        <SidebarGroup>
          {NAV.map((page) => (
            <SidebarItem key={page.label} icon={page.icon} active={active === page.label}>
              {page.label}
            </SidebarItem>
          ))}
        </SidebarGroup>
        <SidebarGroup label="Recents">
          <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
            Implement OAuth2 PKCE flow
          </SidebarItem>
          <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
            Refactor token refresh logic
          </SidebarItem>
          <SidebarItem bar="green">Mitchell / Jesse 1:1</SidebarItem>
          <SidebarItem icon={Folder}>Auth Overhaul</SidebarItem>
          <SidebarItem icon={FileText}>PKCE design notes</SidebarItem>
        </SidebarGroup>
        <SidebarGroup label="Favorites">
          <SidebarItem icon={Folder}>API Gateway v2</SidebarItem>
          <SidebarItem bar="green">Sprint Planning</SidebarItem>
          <SidebarItem icon={FileText}>Auth provider eval matrix</SidebarItem>
          <SidebarItem icon={Ellipsis}>More</SidebarItem>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarFooterActions>
          <SidebarAction icon={Trash2} label="Trash" tooltipSide="top" />
          <SidebarAction icon={Settings} label="Settings" tooltipSide="top" />
          <SidebarAction icon={CircleHelp} label="Help" shortcut="?" tooltipSide="top" />
        </SidebarFooterActions>
      </SidebarFooter>
    </Sidebar>
  );
}

/** The Focus page as its sidebar entry opens it. */
function FocusPage({ period, children }: { period?: Period; children?: ReactNode }) {
  return (
    <ScreenFrame title="Focus" sidebar={<ProposedSidebar active="Focus" />}>
      <FocusToolbar />
      <PageContent layout="list">
        {children}
        <FocusList period={period} />
      </PageContent>
    </ScreenFrame>
  );
}

/**
 * Today: Focus is a **Group by** in the tasks page's Display menu, so the sidebar shows Tasks and
 * the page's other filters still apply. The stories after this one change how it is reached.
 */
export const AsBuilt: Story = {
  name: 'As built — a grouping of Tasks',
  render: () => (
    <ScreenFrame page="Tasks" title="Tasks">
      <FocusToolbar />
      <PageContent layout="list">
        <FocusList />
      </PageContent>
    </ScreenFrame>
  ),
};

/**
 * **1. A sidebar entry.** Focus sits between Home and Tasks and is the current page in the
 * sidebar and the title bar. It opens the same list, grouped by Focus, with no filters: the
 * toolbar stays, so a filter or another sort can still be applied here, and Tasks keeps whichever
 * view it was left on. The list is scoped to the period (story 3): Up next says the days
 * it covers.
 */
export const SidebarEntry: Story = {
  name: '1 · Sidebar entry',
  render: () => <FocusPage />,
};

/** The sidebar entry on the light theme. */
export const SidebarEntryLight: Story = {
  ...SidebarEntry,
  name: '1 · Sidebar entry — light',
  globals: { theme: 'light' },
};

interface GoTo {
  value: string;
  icon: LucideIcon;
  shortcut: string;
}
const GO_TO: GoTo[] = [
  { value: 'Home', icon: House, shortcut: 'g h' },
  { value: 'Focus', icon: Crosshair, shortcut: 'g f' },
  { value: 'Tasks', icon: CircleCheck, shortcut: 'g t' },
  { value: 'Projects', icon: Folder, shortcut: 'g p' },
  { value: 'Notes', icon: FileText, shortcut: 'g n' },
  { value: 'Calendar', icon: Calendar, shortcut: 'g c' },
  { value: 'Integrations', icon: Zap, shortcut: 'g i' },
  { value: 'Settings', icon: Settings, shortcut: 'g s' },
];
const GO_TO_GROUPS = [{ value: 'Go to', items: GO_TO }];

/**
 * **2. Go to Focus.** ⌘K lists Focus with the other pages while nothing is typed, and typing
 * "focus" finds it. Its shortcut, `g f`, follows the other pages' (`g t` for Tasks), and is listed
 * in the shortcuts dialog with them.
 */
export const GoToFocus: Story = {
  name: '2 · Go to Focus (⌘K)',
  render: () => (
    <ScreenFrame page="Tasks" title="Tasks" sidebar={<ProposedSidebar active="Tasks" />}>
      <FocusToolbar />
      <PageContent layout="list">
        <FocusList />
      </PageContent>
      <CommandDialog open modal={false}>
        <Command bare items={GO_TO_GROUPS} filter={null} defaultValue="">
          <CommandInput
            placeholder="Search tasks, notes, projects and events…"
            trailing={<Kbd variant="raised">Esc</Kbd>}
          />
          <CommandList>
            {(group: (typeof GO_TO_GROUPS)[number]) => (
              <CommandGroup key={group.value} items={group.items} label={group.value}>
                <CommandCollection>
                  {(item: GoTo) => (
                    <CommandItem
                      key={item.value}
                      value={item}
                      icon={item.icon}
                      shortcut={item.shortcut}
                    >
                      {item.value}
                    </CommandItem>
                  )}
                </CommandCollection>
              </CommandGroup>
            )}
          </CommandList>
          <CommandFooter>
            <CommandHint keys="↑↓">Navigate</CommandHint>
            <CommandHint keys="↵">Open</CommandHint>
          </CommandFooter>
        </Command>
      </CommandDialog>
    </ScreenFrame>
  ),
};

type Section =
  | 'General'
  | 'Integrations'
  | 'Import & export'
  | 'Preferences'
  | 'Tasks'
  | 'Calendar'
  | 'Data & storage';

const CURRENT_WORKSPACE: { label: Section; icon: LucideIcon }[] = [
  { label: 'General', icon: PanelTop },
  { label: 'Integrations', icon: Zap },
  { label: 'Import & export', icon: FolderInput },
];
const ALL_WORKSPACES: { label: Section; icon: LucideIcon }[] = [
  { label: 'Preferences', icon: SlidersHorizontal },
  { label: 'Tasks', icon: CircleCheck },
  { label: 'Calendar', icon: Calendar },
  { label: 'Data & storage', icon: Database },
];

const settingsItem = ({ label, icon }: { label: Section; icon: LucideIcon }) => (
  <SidebarItem key={label} icon={icon} active={label === 'Tasks'}>
    {label}
  </SidebarItem>
);

function SettingSelect({
  label,
  options,
  value,
}: {
  label: string;
  options: string[];
  value: string;
}) {
  const items = options.map((option) => ({ value: option, label: option }));
  return (
    <Select items={items} defaultValue={value}>
      <SelectTrigger aria-label={label} />
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * **3. Focus period.** Settings › Tasks gains a Focus group with one setting, the period Focus
 * covers: the next 7 days (today and the six after, today's rule), the next 14, or this week (to
 * the week's last day). Up next holds the period's work, and everything after it is Backlog. It
 * is under **All workspaces**: the settings file holds it.
 */
export const FocusPeriodSetting: Story = {
  name: '3 · Settings — Focus period',
  render: () => (
    <TooltipProvider>
      <div
        style={{
          display: 'flex',
          height: 1024,
          width: 1440,
          background: 'var(--background)',
          overflow: 'hidden',
        }}
      >
        <Sidebar
          aria-label="Settings"
          header={<SidebarItem icon={ArrowLeft}>Back to app</SidebarItem>}
        >
          <SidebarContent>
            <SidebarGroup label="Current workspace" collapsible={false}>
              {CURRENT_WORKSPACE.map(settingsItem)}
            </SidebarGroup>
            <SidebarGroup label="All workspaces" collapsible={false}>
              {ALL_WORKSPACES.map(settingsItem)}
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
        <main style={{ flex: 1, minWidth: 0, overflow: 'auto' }}>
          <div
            style={{ width: 720, margin: '48px auto', display: 'flex', flexDirection: 'column' }}
          >
            <Heading level={1}>Tasks</Heading>
            <p
              style={{
                margin: '6px 0 0',
                color: 'var(--muted-foreground)',
                font: 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
              }}
            >
              How task lists open and what new tasks start with, in every workspace.
            </p>
            <div style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 32 }}>
              <SettingsSection title="Defaults">
                <SettingsGroup>
                  <SettingsRow
                    label="Default sort"
                    description="How task lists are ordered."
                    control={
                      <SettingSelect
                        label="Default sort"
                        options={['Priority', 'Due date', 'Status']}
                        value="Priority"
                      />
                    }
                  />
                  <SettingsRow
                    label="Default priority"
                    description="Given to new tasks."
                    control={
                      <SettingSelect
                        label="Default priority"
                        options={['High', 'Medium', 'Low']}
                        value="Low"
                      />
                    }
                  />
                  <SettingsRow
                    label="Default due date"
                    description="Given to new tasks."
                    control={
                      <SettingSelect
                        label="Default due date"
                        options={['Today', 'Tomorrow', 'Next week', 'None']}
                        value="Today"
                      />
                    }
                  />
                  <SettingsRow
                    label="Default view"
                    description="How task lists open."
                    control={
                      <SettingSelect
                        label="Default view"
                        options={['List', 'Focus', 'Grouped', 'Board']}
                        value="Focus"
                      />
                    }
                  />
                </SettingsGroup>
              </SettingsSection>
              <SettingsSection title="Focus">
                <SettingsGroup>
                  <SettingsRow
                    label="Focus period"
                    description="The days Up next covers. Tasks after it are in Backlog."
                    control={
                      <ToggleGroup
                        aria-label="Focus period"
                        defaultValue="7"
                        items={[
                          { value: '7', label: 'Next 7 days' },
                          { value: '14', label: 'Next 14 days' },
                          { value: 'week', label: 'This week' },
                        ]}
                      />
                    }
                  />
                </SettingsGroup>
              </SettingsSection>
              <SettingsSection title="General">
                <SettingsGroup>
                  <SettingsRow
                    label="Show completed tasks"
                    description="Keep finished tasks in lists."
                    control={<Switch defaultChecked aria-label="Show completed tasks" />}
                  />
                </SettingsGroup>
              </SettingsSection>
            </div>
          </div>
        </main>
      </div>
    </TooltipProvider>
  ),
};

/**
 * **3. A period of the next 7 days** (the sidebar entry's story draws this too). **Up next** holds
 * what is due, starts or has time scheduled from today to six days on, and says those days beside
 * its name. In progress and Overdue are not cut to the period: work under way or late is the
 * user's to deal with whenever it was due. Everything else is Backlog.
 */
export const PeriodSevenDays: Story = {
  name: '3 · Period — next 7 days',
  render: () => <FocusPage period="7" />,
};

/**
 * **3. A period of the next 14 days.** The same tasks: the three due next week move from Backlog
 * to Up next, which now runs to 5 Jul.
 */
export const PeriodFourteenDays: Story = {
  name: '3 · Period — next 14 days',
  render: () => <FocusPage period="14" />,
};

/**
 * **3. A period of this week.** Up next ends on the week's last day, so it empties as the week
 * goes rather than rolling on with today. On the stories' Monday it covers the same days as the
 * next 7.
 */
export const PeriodThisWeek: Story = {
  name: '3 · Period — this week',
  render: () => <FocusPage period="week" />,
};

/**
 * **4. A project's Tasks tab.** With Focus as the default view, the tab opens grouped by Focus
 * too (today it opens grouped by status). The rows leave the project's pill off, and a group with
 * none of the project's tasks is not drawn.
 */
export const ProjectTasksTab: Story = {
  name: '4 · Project — Tasks tab',
  render: () => (
    <ScreenFrame
      title="Auth Overhaul"
      sidebar={<ProposedSidebar active="Projects" />}
      actions={
        <>
          <PageFavoriteButton favorite={false} />
          <PageMenuButton>
            <DropdownMenuItem>Move to trash</DropdownMenuItem>
          </PageMenuButton>
        </>
      }
    >
      <div style={{ display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0 }}>
        <div className={projectPage.tabsBar}>
          <Tabs variant="ghost" className={projectPage.tabs} defaultValue="tasks">
            <TabsList aria-label="Project">
              <TabsTab value="overview" icon={LayoutDashboard}>
                Overview
              </TabsTab>
              <TabsTab value="tasks" icon={CircleCheck}>
                Tasks
              </TabsTab>
              <TabsTab value="notes" icon={FileText}>
                Notes
              </TabsTab>
            </TabsList>
          </Tabs>
        </div>
        <FocusToolbar />
        <PageContent layout="list">
          <FocusList project="Auth Overhaul" />
        </PageContent>
      </div>
    </ScreenFrame>
  ),
};

const deadlines: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '4px 12px 12px',
  color: 'var(--muted-foreground)',
  font: 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
};

/**
 * **5. Project deadlines.** The one other thing on Focus: a line above the groups naming the
 * projects due in the period, each opening its project. A deadline changes what to work on, where
 * a meeting or a note does not: meetings stay on Home and the calendar (time scheduled for a task
 * is already a pill on its row), and notes stay on their tasks. With no project due in the period
 * the line is not drawn.
 */
export const ProjectDeadlines: Story = {
  name: '5 · Project deadlines in the period',
  render: () => (
    <FocusPage period="7">
      <div style={deadlines}>
        Due in the next 7 days
        <EntityPill glyph={Folder}>Auth Overhaul · Fri</EntityPill>
        <EntityPill glyph={Folder}>API Gateway v2 · Sun</EntityPill>
      </div>
    </FocusPage>
  ),
};

/*
 * 6. How the page could look. Each story is the Focus page of story 1 with one thing drawn
 * differently, then the three together, then two layouts other apps use.
 */

const column: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minHeight: 0,
  width: '100%',
  maxWidth: 800,
  alignSelf: 'center',
};

const SUMMARY: Record<Period, string> = {
  '7': 'Jun 22 – 28 · 3 in progress · 1 overdue · 3 up next',
  '14': 'Jun 22 – Jul 5 · 3 in progress · 1 overdue · 6 up next',
  week: 'Jun 22 – 28 · 3 in progress · 1 overdue · 3 up next',
};

/** The page's own heading: its name, then the period and what it holds in one line. */
function FocusHeading({ period = '7' }: { period?: Period }) {
  return (
    <div style={{ padding: '40px 12px 20px' }}>
      <Heading level={1}>Focus</Heading>
      <Text size="sm" tone="muted" style={{ display: 'block', marginTop: 6 }}>
        {SUMMARY[period]}
      </Text>
    </div>
  );
}

// the tasks in progress themselves: a subtask is counted on its parent's card
const NOW_TASKS = IN_PROGRESS.filter((task) => !task.depth);

/** The work in progress drawn apart from the queue, as cards. */
function NowBlock() {
  return (
    <div style={{ padding: '4px 12px 20px' }}>
      <Text size="xs" weight="medium" tone="muted" style={{ display: 'block', marginBottom: 8 }}>
        In progress
      </Text>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
        {NOW_TASKS.map((task) => (
          <BoardCard key={task.id} task={task} />
        ))}
      </div>
    </div>
  );
}

function LookPage({ toolbar, children }: { toolbar?: boolean; children: ReactNode }) {
  return (
    <ScreenFrame title="Focus" sidebar={<ProposedSidebar active="Focus" />}>
      {toolbar && <FocusToolbar />}
      <PageContent layout="list">
        <div style={toolbar ? { ...column, maxWidth: undefined } : column}>{children}</div>
      </PageContent>
    </ScreenFrame>
  );
}

/**
 * **6a. A heading of its own.** No toolbar: the page opens with its name, large, and one line
 * saying the period and what it holds. The list is a narrower column, as a page to read rather
 * than a table to sort. The period's dates move from Up next's heading to the page's, so the
 * group headings keep to a name and a count.
 */
export const LookOwnHeading: Story = {
  name: '6a · Look — a heading of its own',
  render: () => (
    <LookPage>
      <FocusHeading />
      <FocusList plainUpNext />
    </LookPage>
  ),
};

/**
 * **6b. In progress drawn apart.** What is being worked on is a row of cards above the list (the
 * board's cards: a subtask is counted on its parent's), and the list starts at Overdue. The page
 * says "these three, then the queue" rather than four equal groups.
 */
export const LookNowBlock: Story = {
  name: '6b · Look — in progress drawn apart',
  render: () => (
    <LookPage toolbar>
      <NowBlock />
      <FocusList omit={['inProgress']} />
    </LookPage>
  ),
};

/**
 * **6c. Up next by day.** Up next keeps its heading and count, and its tasks sit under a quiet
 * rule for the day each is due or starts. Days with nothing are not drawn. The period shows in
 * the list itself: a longer one has more days (the next story).
 */
export const LookByDay: Story = {
  name: '6c · Look — Up next by day',
  render: () => (
    <LookPage toolbar>
      <FocusList byDay />
    </LookPage>
  ),
};

/** Up next by day over a period of 14 days. */
export const LookByDayFourteen: Story = {
  name: '6c · Look — Up next by day, 14 days',
  render: () => (
    <LookPage toolbar>
      <FocusList byDay period="14" />
    </LookPage>
  ),
};

/**
 * **6d. The three together** (the one recommended): the page's heading, the work in progress as
 * cards, then Overdue, Up next by day and Backlog, folded.
 */
export const LookTogether: Story = {
  name: '6d · Look — all three together',
  render: () => (
    <LookPage>
      <FocusHeading />
      <NowBlock />
      <FocusList omit={['inProgress']} byDay plainUpNext />
    </LookPage>
  ),
};

/** The three together on the light theme. */
export const LookTogetherLight: Story = {
  ...LookTogether,
  name: '6d · Look — all three together, light',
  globals: { theme: 'light' },
};

/**
 * **6e. Lanes.** In progress, Up next and Backlog side by side, as the board draws columns. The
 * overdue task leads Up next, its date in the overdue colour. Not recommended: Tasks already has
 * a board, and Backlog is a long column that cannot fold.
 */
export const LookLanes: Story = {
  name: '6e · Look — lanes',
  render: () => (
    <ScreenFrame title="Focus" sidebar={<ProposedSidebar active="Focus" />}>
      <PageContent layout="list">
        <FocusHeading />
        <Board>
          <BoardColumn status={TaskStatus.IN_PROGRESS} name="In progress" tasks={NOW_TASKS} />
          <BoardColumn
            status={TaskStatus.NOT_STARTED}
            name="Up next"
            tasks={[...OVERDUE, ...THIS_WEEK]}
          />
          <BoardColumn
            status={TaskStatus.NOT_STARTED}
            name="Backlog"
            tasks={[...NEXT_WEEK, ...LATER, ...UNDATED]}
          />
        </Board>
      </PageContent>
    </ScreenFrame>
  ),
};

const WEEK_INPUTS: EventInput[] = WEEK_EVENTS.map(calendarEventInput);

/**
 * **6f. Beside the calendar.** The Focus list in a column on the left and the week's hours on the
 * right, so the work sits next to the time there is for it. Not recommended: it repeats the
 * Calendar page, and the rows lose their room.
 */
export const LookBesideCalendar: Story = {
  name: '6f · Look — beside the calendar',
  parameters: { now: NOW },
  render: () => (
    <ScreenFrame title="Focus" sidebar={<ProposedSidebar active="Focus" />}>
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            flex: 'none',
            width: 440,
            minHeight: 0,
            borderRight: '1px solid var(--border)',
          }}
        >
          <PageContent layout="list">
            <FocusList plainUpNext showProject={false} />
          </PageContent>
        </div>
        <div style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          <CalendarView
            view="week"
            date={NOW}
            now={NOW}
            events={WEEK_INPUTS}
            startHour={8}
            endHour={24}
          />
        </div>
      </div>
    </ScreenFrame>
  ),
};
