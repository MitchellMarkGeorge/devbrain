/**
 * Proposals, not built: ways to make the Focus grouping easier to reach and fit the period the
 * user plans in. Each story draws one change over the same sample tasks, with the app's own
 * components; nothing here is wired to the app.
 *
 * 1. A **Focus** entry in the sidebar, which opens the task list grouped by Focus with no filters.
 * 2. **Go to Focus** in ⌘K, with a shortcut of its own (`g f`).
 * 3. A **Focus period** setting (the next 7 days, the next 14, or this week). Focus as a whole is scoped to that
 *    period: its dated work is one group, **This period**, and **Next period** is a look at
 *    the period after it.
 * 4. A project's **Tasks** tab grouped by Focus when that is the default view.
 * 5. The one other thing drawn on Focus: the **project deadlines** that fall in the period.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  ArrowLeft,
  Calendar,
  CalendarRange,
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

// due in the week after: the next period for a period of 7 days, in the period for 14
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

// due after the next week: the next period only for a period of 14 days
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

// the period's group and the look ahead at the same span after it, with the days each covers.
// The stories' day is a Monday, so the next 7 days and this week cover the same days.
const PERIODS: Record<Period, { now: string; nowDays: string; next: string; nextDays: string }> = {
  '7': {
    now: 'This period',
    nowDays: 'Jun 22 – 28',
    next: 'Next period',
    nextDays: 'Jun 29 – Jul 5',
  },
  '14': {
    now: 'This period',
    nowDays: 'Jun 22 – Jul 5',
    next: 'Next period',
    nextDays: 'Jul 6 – 19',
  },
  week: { now: 'This week', nowDays: 'Jun 22 – 28', next: 'Next week', nextDays: 'Jun 29 – Jul 5' },
};

interface FocusListProps {
  period?: Period;
  /** one project's tasks, for its Tasks tab: the project pill is left off the rows */
  project?: string;
}

/**
 * The task list grouped by Focus, scoped to the period: what is in progress and overdue, the
 * current period's dated work, and the next period and Backlog, both folded at first.
 */
function FocusList({ period = '7', project }: FocusListProps) {
  const [collapsed, setCollapsed] = useState<string[]>(['next', 'backlog']);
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
      id: 'period',
      label: PERIODS[period].now,
      subtitle: PERIODS[period].nowDays,
      icon: CalendarRange,
      tasks: mine(period === '14' ? [...THIS_WEEK, ...NEXT_WEEK] : THIS_WEEK),
    },
    {
      id: 'next',
      label: PERIODS[period].next,
      subtitle: PERIODS[period].nextDays,
      icon: Calendar,
      tasks: mine(period === '14' ? LATER : NEXT_WEEK),
    },
    {
      id: 'backlog',
      label: 'Backlog',
      icon: Layers,
      tasks: mine(period === '14' ? UNDATED : [...LATER, ...UNDATED]),
    },
  ].filter((group) => group.tasks.length > 0);

  return (
    <TaskList
      nested
      showProject={!project}
      selectionBar={false}
      groups={groups.map((group) => {
        const folded = collapsed.includes(group.id);
        return {
          id: group.id,
          collapsed: folded,
          tasks: group.tasks,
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
 * view it was left on. The list is scoped to the period (story 3): each dated group says the days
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
 * the week's last day). Focus as a whole is scoped to it, and the next period is the same span
 * after it. It is under **All workspaces**: the settings file holds it.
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
                    description="The days Focus covers. The next period is the same span after it."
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
 * **3. A period of the next 7 days** (the sidebar entry's story draws this too). The period's
 * group, **This period**, holds what is due, starts or has time scheduled in it; **Next period**
 * is the seven days after, folded until opened, as Backlog is. In progress and Overdue are not cut to the period: work under way or late is the user's
 * to deal with whenever it was due. Everything else is Backlog.
 */
export const PeriodSevenDays: Story = {
  name: '3 · Period — next 7 days',
  render: () => <FocusPage period="7" />,
};

/**
 * **3. A period of the next 14 days.** The same tasks: the three due next week are in the period
 * now (22 Jun to 5 Jul), and Next period is the fourteen days after.
 */
export const PeriodFourteenDays: Story = {
  name: '3 · Period — next 14 days',
  render: () => <FocusPage period="14" />,
};

/**
 * **3. A period of this week.** The group is named for the week and ends on its last day, so it
 * empties as the week goes; the group after it is **Next week**. On the stories' Monday it covers the same days
 * as the next 7.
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
