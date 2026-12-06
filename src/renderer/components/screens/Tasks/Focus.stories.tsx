/**
 * The Focus page (`/app/$workspaceId/focus`): the task list grouped by Focus, reached from the
 * sidebar's Focus entry and `g f`. Four groups: In progress, Overdue, Up next (what is due, starts
 * or has time scheduled in the Focus period, whose days it says) and Backlog, folded at first.
 * The toolbar keeps the filters, the sort and List or Board; Display has no Group by.
 */
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Calendar,
  CalendarRange,
  ChartNoAxesColumnIncreasing,
  Circle,
  CircleAlert,
  CircleSlash,
  Crosshair,
  Folder,
  Kanban,
  Layers,
  List,
  ListFilter,
} from 'lucide-react';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
import { StatusIcon } from '../../entities/StatusIcon';
import { GroupHeading } from '../../lists/GroupHeading';
import { ListDisplay, ListStatusChip } from '../../lists/ListToolbar';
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
import { PageContent, PageToolbar } from '../../shell/Page';
import { cssColor, statusVar } from '../../types';
import { Button } from '../../ui/Button';
import { ScreenFrame } from '../Shell/AppFrame';

const meta = {
  title: 'Screens/Tasks/Focus',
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

/** The Focus period setting (Settings › Tasks): the days Up next covers. */
type Period = '7days' | '14days';

// the period's days, said beside Up next's name
const PERIOD_DAYS: Record<Period, string> = {
  '7days': 'Jun 22 – 28',
  '14days': 'Jun 22 – Jul 5',
};

interface FocusListProps {
  period?: Period;
}

function FocusList({ period = '7days' }: FocusListProps) {
  const [collapsed, setCollapsed] = useState<string[]>(['backlog']);
  const long = period === '14days';
  const groups = [
    {
      id: 'inProgress',
      label: 'In progress',
      icon: <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />,
      color: statusVar(TaskStatus.IN_PROGRESS),
      tasks: IN_PROGRESS,
    },
    {
      id: 'overdue',
      label: 'Overdue',
      icon: CircleAlert,
      color: 'var(--status-overdue)',
      tasks: OVERDUE,
    },
    {
      id: 'upNext',
      label: 'Up next',
      subtitle: PERIOD_DAYS[period],
      icon: Calendar,
      tasks: long ? [...THIS_WEEK, ...NEXT_WEEK] : THIS_WEEK,
    },
    {
      id: 'backlog',
      label: 'Backlog',
      icon: Layers,
      tasks: long ? [...LATER, ...UNDATED] : [...NEXT_WEEK, ...LATER, ...UNDATED],
    },
    // a group with no tasks for these filters is left out
  ].filter((group) => group.tasks.length > 0);

  return (
    <TaskList
      nested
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

function FocusScreen({ period }: { period?: Period }) {
  return (
    <ScreenFrame page="Focus" title="Focus">
      <PageToolbar
        start={<DemoToolbarStart list="tasks" />}
        end={<DemoToolbarEnd list="tasks" noGroupBy />}
      />
      <PageContent layout="list">
        <FocusList period={period} />
      </PageContent>
    </ScreenFrame>
  );
}

/**
 * A Focus period of the next 7 days (the default): Up next holds what is due, starts or has time
 * scheduled from today to six days on, and says those days. In progress and Overdue are not cut
 * to the period. Everything else is Backlog.
 */
export const Focus: Story = {
  render: () => <FocusScreen />,
};

/** The same tasks over the next 14 days: the three due next week move from Backlog to Up next. */
export const FocusFourteenDays: Story = {
  name: 'Focus — next 14 days',
  render: () => <FocusScreen period="14days" />,
};

export const FocusLight: Story = {
  ...Focus,
  name: 'Focus — light',
  globals: { theme: 'light' },
};

/*
 * Proposal, not built: Focus as a scope. The page holds only what is on for the Focus period (in
 * progress, overdue, and what is due, starts or has time scheduled in it), and Group by arranges
 * that set. Backlog leaves the page: a last line says how many more tasks the Tasks page has.
 */

type ScopePeriod = '7days' | '14days' | 'week';
type ScopeGroupBy = 'focus' | 'project' | 'status' | 'priority' | 'due';

// the Period chip's choices; its days are said beside it (the stories' day is Monday 22 Jun)
const PERIODS = [
  { value: '7days', label: 'Next 7 days' },
  { value: '14days', label: 'Next 14 days' },
  { value: 'week', label: 'This week' },
] satisfies { value: ScopePeriod; label: string }[];

const SCOPE_GROUP_BYS = [
  { value: 'focus', label: 'Focus', icon: Crosshair },
  { value: 'project', label: 'Project', icon: Folder },
  { value: 'status', label: 'Status', icon: Circle },
  { value: 'priority', label: 'Priority', icon: ChartNoAxesColumnIncreasing },
  { value: 'due', label: 'Due date', icon: Calendar },
] satisfies { value: ScopeGroupBy; label: string; icon: unknown }[];

interface ScopeGroup {
  id: string;
  label: string;
  subtitle?: string;
  icon: React.ComponentProps<typeof GroupHeading>['icon'];
  color?: string;
  tasks: TaskRowData[];
}

// The scope's tasks by project, in the order the projects first appear, "No project" last. A
// subtask stays under its parent.
function projectGroups(tasks: TaskRowData[]): ScopeGroup[] {
  const groups: ScopeGroup[] = [];
  const none: TaskRowData[] = [];
  let last = none;
  for (const task of tasks) {
    if (!task.depth) {
      const project = task.project;
      if (!project) {
        last = none;
      } else {
        let group = groups.find((g) => g.id === project.id);
        if (!group) {
          group = {
            id: project.id,
            label: project.title,
            icon: Folder,
            color: cssColor(project.color),
            tasks: [],
          };
          groups.push(group);
        }
        last = group.tasks;
      }
    }
    last.push(task);
  }
  if (none.length > 0) {
    groups.push({ id: 'none', label: 'No project', icon: CircleSlash, tasks: none });
  }
  return groups;
}

function ScopeList({ period, groupBy }: { period: ScopePeriod; groupBy: ScopeGroupBy }) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const long = period === '14days';
  const upNext = long ? [...THIS_WEEK, ...NEXT_WEEK] : THIS_WEEK;
  // what the page leaves to the Tasks page
  const rest = (long ? 0 : NEXT_WEEK.length) + LATER.length + UNDATED.length;
  const groups: ScopeGroup[] =
    groupBy === 'project'
      ? projectGroups([...IN_PROGRESS, ...OVERDUE, ...upNext])
      : [
          {
            id: 'inProgress',
            label: 'In progress',
            icon: <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />,
            color: statusVar(TaskStatus.IN_PROGRESS),
            tasks: IN_PROGRESS,
          },
          {
            id: 'overdue',
            label: 'Overdue',
            icon: CircleAlert,
            color: 'var(--status-overdue)',
            tasks: OVERDUE,
          },
          { id: 'upNext', label: 'Up next', icon: Calendar, tasks: upNext },
        ];

  return (
    <TaskList
      nested
      selectionBar={false}
      showProject={groupBy !== 'project'}
      groups={groups.map((group, i) => {
        const folded = collapsed.includes(group.id);
        return {
          id: group.id,
          collapsed: folded,
          tasks: group.tasks,
          heading: (
            <GroupHeading
              label={group.label}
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
          // the page's last line: what is not in the period is on the Tasks page
          footer:
            i === groups.length - 1 ? (
              <div
                style={{
                  padding: '14px 12px 14px 36px',
                  color: 'var(--muted-foreground)',
                  font: 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
                }}
              >
                {rest} more open tasks outside this period.{' '}
                <a href="#tasks" style={{ color: 'var(--foreground)' }}>
                  Show in Tasks
                </a>
              </div>
            ) : undefined,
        };
      })}
    />
  );
}

interface ScopeScreenProps {
  period?: ScopePeriod;
  groupBy?: ScopeGroupBy;
  open?: 'period' | 'display';
}

function ScopeScreen({
  period: initialPeriod = '7days',
  groupBy: initialGroupBy = 'focus',
  open,
}: ScopeScreenProps) {
  const [period, setPeriod] = useState<ScopePeriod>(initialPeriod);
  const [groupBy, setGroupBy] = useState<ScopeGroupBy>(initialGroupBy);
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  return (
    <ScreenFrame page="Focus" title="Focus">
      <PageToolbar
        start={
          // in the Status chip's place: the period is what says which tasks the page holds
          <>
            <ListStatusChip
              label="Period"
              icon={CalendarRange}
              options={PERIODS}
              value={period}
              defaultOpen={open === 'period'}
              onChange={setPeriod}
            />
            <span
              style={{
                color: 'var(--muted-foreground)',
                font: 'var(--font-weight-normal) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
              }}
            >
              {PERIOD_DAYS[period === 'week' ? '7days' : period]}
            </span>
          </>
        }
        end={
          <>
            <Button variant="outline" icon={ListFilter}>
              Filter
            </Button>
            <ListDisplay
              defaultOpen={open === 'display'}
              layout={{
                options: [
                  { value: 'list', label: 'List', icon: List },
                  { value: 'board', label: 'Board', icon: Kanban },
                ],
                value: 'list',
                onChange: () => {},
              }}
              groupBy={{ options: SCOPE_GROUP_BYS, value: groupBy, onChange: setGroupBy }}
              sort={{
                options: [
                  { value: 'priority', label: 'Priority', icon: ChartNoAxesColumnIncreasing },
                ],
                value: 'priority',
                onChange: () => {},
                dir,
                onDirChange: setDir,
              }}
            />
          </>
        }
      />
      <PageContent layout="list">
        <ScopeList period={period} groupBy={groupBy} />
      </PageContent>
    </ScreenFrame>
  );
}

/**
 * Proposal, not built. Focus holds only the period's tasks: In progress, Overdue and Up next,
 * with no Backlog. The Period chip stands where Status does on the Tasks page and says the days.
 * The Period chip and Display's Group by (Focus and Project) work here; Status, Priority and
 * Due date are listed but not drawn.
 */
export const ProposalScope: Story = {
  name: 'Proposal — Focus as a scope',
  render: () => <ScopeScreen />,
};

/** Proposal, not built: the same tasks grouped by project, with ordinary headings. */
export const ProposalScopeByProject: Story = {
  name: 'Proposal — scope, grouped by project',
  render: () => <ScopeScreen groupBy="project" />,
};

/** Proposal, not built: the Period chip open. It writes the Focus period setting. */
export const ProposalScopePeriod: Story = {
  name: 'Proposal — scope, Period open',
  render: () => <ScopeScreen open="period" />,
};

/** Proposal, not built: Display open. Group by has Focus first, on this page only, and no None. */
export const ProposalScopeDisplay: Story = {
  name: 'Proposal — scope, Display open',
  render: () => <ScopeScreen groupBy="project" open="display" />,
};

/** Proposal, not built: over 14 days, by project. */
export const ProposalScopeFourteenDays: Story = {
  name: 'Proposal — scope, 14 days by project',
  render: () => <ScopeScreen period="14days" groupBy="project" />,
};

export const ProposalScopeLight: Story = {
  ...ProposalScope,
  name: 'Proposal — scope, light',
  globals: { theme: 'light' },
};
