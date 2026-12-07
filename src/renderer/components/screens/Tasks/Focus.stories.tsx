/**
 * The Focus page (`/app/$workspaceId/focus`), reached from the sidebar's Focus entry and `g f`:
 * the open tasks due or scheduled within the Focus period. The Period chip stands where the tasks
 * page has Status, with the period's days beside it; Display groups the tasks by Focus (the
 * default, this page's alone), project, status, priority or due date, or not at all (None, last). Grouped by
 * Focus: In progress and To do, then Overdue: what was due during the period before (the same
 * number of days, up to yesterday) and is still open, started or not. A task with no due date, or
 * late by more than that, is not on the page. Completed comes last, collapsed until it is opened:
 * the completed tasks that were due or scheduled in the period, or completed during it.
 */
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Calendar,
  CalendarRange,
  CircleAlert,
  ChartNoAxesColumnIncreasing,
  Circle,
  CircleSlash,
  Crosshair,
  Folder,
  Kanban,
  List,
  ListFilter,
} from 'lucide-react';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
import { StatusIcon } from '../../entities/StatusIcon';
import { GroupHeading } from '../../lists/GroupHeading';
import { ListDisplay, ListStatusChip } from '../../lists/ListToolbar';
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
    id: 'tsk_verifier' as TaskId,
    title: 'Store the code verifier',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(2),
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
    project: AUTH,
  }),
  sampleTask({
    id: 'tsk_onboarding_copy' as TaskId,
    title: 'Update the onboarding copy',
    priority: TaskPriority.LOW,
    dueDate: storyDay(-1),
    project: REVAMP,
  }),
];

// due, or starting, by Sunday the 28th
const THIS_WEEK: TaskRowData[] = [
  // a subtask not started, under a task in progress: placed by its own status, with its
  // parent's pill
  sampleTask({
    id: 'tsk_mobile' as TaskId,
    title: 'Mobile fallback',
    priority: TaskPriority.HIGH,
    dueDate: storyDay(2),
    external: sampleLinear('ENG-128'),
    parentTask: sampleParent('Implement OAuth2 PKCE flow'),
    project: AUTH,
  }),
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

// due in the week after: outside a period of 7 days (dated, so not Backlog's), Up next for 14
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

// the period's days, said beside the Period chip
const PERIOD_DAYS: Record<ScopePeriod, string> = {
  '7days': 'Jun 22 – 28',
  '14days': 'Jun 22 – Jul 5',
  week: 'Jun 22 – 28',
};

type ScopePeriod = '7days' | '14days' | 'week';
type ScopeGroupBy = 'focus' | 'project' | 'status' | 'priority' | 'due' | 'none';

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
  { value: 'none', label: 'None', icon: CircleSlash },
] satisfies { value: ScopeGroupBy; label: string; icon: unknown }[];

interface ScopeGroup {
  id: string;
  label: string;
  subtitle?: string;
  icon: React.ComponentProps<typeof GroupHeading>['icon'];
  color?: string;
  tasks: TaskRowData[];
  /** Overdue: no "Add task" */
  noAdd?: boolean;
}

// The scope's tasks by project, in the order the projects first appear, "No project" last. A
// subtask drawn under its parent stays there.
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

// completed during the period, or due in it
const COMPLETED: TaskRowData[] = [
  sampleTask({
    id: 'tsk_scopes' as TaskId,
    title: 'List the OAuth scopes we request',
    status: TaskStatus.COMPLETED,
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(0),
    project: AUTH,
  }),
  sampleTask({
    id: 'tsk_changelog' as TaskId,
    title: 'Write the changelog entry',
    status: TaskStatus.COMPLETED,
    priority: TaskPriority.LOW,
    dueDate: storyDay(-3),
    project: REVAMP,
  }),
];

const isLate = (task: TaskRowData) => task.dueDate != null && task.dueDate < storyDay(0);
const isAfter = (task: TaskRowData, last: number) =>
  task.dueDate != null && task.dueDate > storyDay(last);

function ScopeList({
  period,
  groupBy,
  completedOpen = false,
}: {
  period: ScopePeriod;
  groupBy: ScopeGroupBy;
  completedOpen?: boolean;
}) {
  // Completed is collapsed until it is opened
  const [collapsed, setCollapsed] = useState<string[]>(completedOpen ? [] : ['completed']);
  // the period's last day, counted from the stories' day
  const last = period === '14days' ? 13 : 6;
  // a started task that is late is overdue; the rest is under way
  const lateStarted = IN_PROGRESS.filter((task) => !task.depth && isLate(task));
  const inProgress = IN_PROGRESS.filter((task) => !lateStarted.includes(task));
  // not started, and due in the period; undated tasks not started are not on the page
  const todo = [...THIS_WEEK, ...NEXT_WEEK].filter((task) => !isAfter(task, last));
  // Overdue reaches back over the period before: as many days, up to yesterday
  const since = -(last + 1);
  const late = [...lateStarted, ...OVERDUE].filter(
    (task) => task.dueDate == null || task.dueDate >= storyDay(since),
  );
  const groups: ScopeGroup[] =
    groupBy === 'project'
      ? // the same set, arranged another way
        projectGroups([...inProgress, ...todo, ...late, ...COMPLETED])
      : [
          {
            id: 'inProgress',
            label: 'In progress',
            icon: <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />,
            color: statusVar(TaskStatus.IN_PROGRESS),
            tasks: inProgress,
          },
          {
            id: 'todo',
            label: 'To do',
            icon: <StatusIcon status={TaskStatus.NOT_STARTED} size={14} />,
            tasks: todo,
          },
          // what slipped from the period before, started or not
          {
            id: 'overdue',
            label: 'Overdue',
            subtitle: period === '14days' ? 'Jun 8 – 21' : 'Jun 15 – 21',
            icon: CircleAlert,
            color: 'var(--status-overdue)',
            tasks: late,
            noAdd: true,
          },
          // what is done: quiet, and collapsed until it is opened
          {
            id: 'completed',
            label: 'Completed',
            icon: <StatusIcon status={TaskStatus.COMPLETED} size={14} />,
            tasks: COMPLETED,
            noAdd: true,
          },
        ];

  // None: the same set as one list, in the sort's order
  if (groupBy === 'none') {
    return (
      <TaskList
        nested
        selectionBar={false}
        tasks={[...inProgress, ...todo, ...late, ...COMPLETED]}
      />
    );
  }

  return (
    <TaskList
      nested
      selectionBar={false}
      showProject={groupBy !== 'project'}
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
              onAddTask={group.noAdd ? undefined : () => {}}
            />
          ),
        };
      })}
    />
  );
}

interface ScopeScreenProps {
  period?: ScopePeriod;
  groupBy?: ScopeGroupBy;
  open?: 'period' | 'display';
  completedOpen?: boolean;
}

function ScopeScreen({
  period: initialPeriod = '7days',
  groupBy: initialGroupBy = 'focus',
  open,
  completedOpen,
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
              {PERIOD_DAYS[period]}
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
        <ScopeList period={period} groupBy={groupBy} completedOpen={completedOpen} />
      </PageContent>
    </ScreenFrame>
  );
}

/**
 * The next 7 days (the default period): In progress and To do, each due in those days, then
 * Overdue, with the days it reaches back over, and Completed, collapsed. The Period chip and
 * Display's Group by (Focus and Project) work here; Status, Priority and Due date are listed but
 * not drawn.
 */
export const Focus: Story = {
  render: () => <ScopeScreen />,
};

/**
 * The same tasks grouped by project, overdue and completed ones among them: ordinary headings, and
 * rows without their project pill.
 */
export const FocusByProject: Story = {
  name: 'Focus — grouped by project',
  render: () => <ScopeScreen groupBy="project" />,
};

/** The Period chip open. It changes the period for this page; the setting is what it opens on. */
export const FocusPeriod: Story = {
  name: 'Focus — Period open',
  render: () => <ScopeScreen open="period" />,
};

/** Display open: Group by has Focus first, on this page only, and None last. */
export const FocusDisplay: Story = {
  name: 'Focus — Display open',
  render: () => <ScopeScreen groupBy="project" open="display" />,
};

/** Group by: None. The same tasks as one list, overdue and completed ones among them. */
export const FocusUngrouped: Story = {
  name: 'Focus — no grouping',
  render: () => <ScopeScreen groupBy="none" />,
};

/** Completed opened: the tasks completed during the period, or due in it. */
export const FocusCompleted: Story = {
  name: 'Focus — Completed open',
  render: () => <ScopeScreen completedOpen />,
};

/** Over 14 days: the tasks due next week join To do. */
export const FocusFourteenDays: Story = {
  name: 'Focus — next 14 days',
  render: () => <ScopeScreen period="14days" />,
};

export const FocusLight: Story = {
  ...Focus,
  name: 'Focus — light',
  globals: { theme: 'light' },
};
