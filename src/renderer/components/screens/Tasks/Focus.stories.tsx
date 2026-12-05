/**
 * The Focus page (`/app/$workspaceId/focus`): the task list grouped by Focus, reached from the
 * sidebar's Focus entry and `g f`. Four groups: In progress, Overdue, Up next (what is due, starts
 * or has time scheduled in the Focus period, whose days it says) and Backlog, folded at first.
 * The toolbar keeps the filters and the sort; the view is fixed, so Display has the sort alone.
 */
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Calendar,
  CircleAlert,
  CircleCheck,
  FileText,
  Layers,
  LayoutDashboard,
} from 'lucide-react';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
// the app's own project page styles (its tabs' bar)
import projectPage from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { Tabs, TabsList, TabsTab } from '../../ui/Tabs';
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
import { PageContent, PageFavoriteButton, PageMenuButton, PageToolbar } from '../../shell/Page';
import { statusVar } from '../../types';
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
  /** one project's tasks, for its Tasks tab: the project pill is left off the rows */
  project?: string;
}

function FocusList({ period = '7days', project }: FocusListProps) {
  const [collapsed, setCollapsed] = useState<string[]>(['backlog']);
  const mine = (tasks: TaskRowData[]) =>
    project ? tasks.filter((task) => task.project?.title === project) : tasks;
  const long = period === '14days';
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
      subtitle: PERIOD_DAYS[period],
      icon: Calendar,
      tasks: mine(long ? [...THIS_WEEK, ...NEXT_WEEK] : THIS_WEEK),
    },
    {
      id: 'backlog',
      label: 'Backlog',
      icon: Layers,
      tasks: mine(long ? [...LATER, ...UNDATED] : [...NEXT_WEEK, ...LATER, ...UNDATED]),
    },
    // a group with no tasks for these filters is left out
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

function FocusScreen({ period }: { period?: Period }) {
  return (
    <ScreenFrame page="Focus" title="Focus">
      <PageToolbar
        start={<DemoToolbarStart list="tasks" />}
        end={<DemoToolbarEnd list="tasks" oneLayout />}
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

/**
 * A project's Tasks tab with Focus as the default view: grouped by Focus too, with the layout and
 * Group by still in Display. The rows leave the project's pill off, and a group with none of the
 * project's tasks is not drawn.
 */
export const ProjectTasksTab: Story = {
  name: 'Project — Tasks tab by Focus',
  render: () => (
    <ScreenFrame
      page="Projects"
      title="Auth Overhaul"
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
        <PageToolbar
          start={<DemoToolbarStart list="tasks" />}
          end={<DemoToolbarEnd list="tasks" groupBy="focus" />}
        />
        <PageContent layout="list">
          <FocusList project="Auth Overhaul" />
        </PageContent>
      </div>
    </ScreenFrame>
  ),
};
