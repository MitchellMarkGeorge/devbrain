/**
 * The Focus page (`/app/$workspaceId/focus`): the task list grouped by Focus, reached from the
 * sidebar's Focus entry and `g f`. Four groups: In progress, Overdue, Up next (what is due, starts
 * or has time scheduled in the Focus period, whose days it says) and Backlog, folded at first.
 * The toolbar keeps the filters, the sort and List or Board; Display has no Group by.
 */
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  ArrowDownWideNarrow,
  Calendar,
  ChartNoAxesColumnIncreasing,
  CircleAlert,
  CircleSlash,
  Folder,
  Kanban,
  Layers,
  List,
  ListFilter,
  SlidersHorizontal,
} from 'lucide-react';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
import { StatusIcon } from '../../entities/StatusIcon';
import { GroupHeading } from '../../lists/GroupHeading';
import { DemoToolbarEnd, DemoToolbarStart } from '../../lists/ListToolbar/fixtures';
import toolbarStyles from '../../lists/ListToolbar/ListToolbar.module.css';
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
import { Icon } from '../../ui/Icon';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../../ui/Select';
import { ToggleGroup } from '../../ui/ToggleGroup';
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

/** Proposal: what a Focus group's tasks are split by, inside the group. */
type ThenBy = 'none' | 'project';

interface FocusListProps {
  period?: Period;
  thenBy?: ThenBy;
}

// A group's tasks by project, in the order the projects first appear, "No project" last. A subtask
// stays under its parent.
function byProject(tasks: TaskRowData[]) {
  const parts: { id: string; title: string; color: string | null; tasks: TaskRowData[] }[] = [];
  const none: TaskRowData[] = [];
  let last = none;
  for (const task of tasks) {
    if (task.depth) {
      last.push(task);
      continue;
    }
    if (!task.project) {
      last = none;
    } else {
      const { id, title, color } = task.project;
      let part = parts.find((p) => p.id === id);
      if (!part) parts.push((part = { id, title, color, tasks: [] }));
      last = part.tasks;
    }
    last.push(task);
  }
  if (none.length > 0) parts.push({ id: 'none', title: 'No project', color: null, tasks: none });
  return parts;
}

/** Proposal: the quiet rule naming a project inside a Focus group. */
function ProjectRule({
  title,
  color,
  count,
}: {
  title: string;
  color: string | null;
  count: number;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '10px 12px 4px 36px',
        color: 'var(--muted-foreground)',
        font: 'var(--font-weight-medium) var(--text-xs) / var(--text-xs-leading) var(--font-sans)',
      }}
    >
      <Icon
        icon={color === null && title === 'No project' ? CircleSlash : Folder}
        size={12}
        style={{ color: cssColor(color) }}
      />
      <span style={{ color: 'var(--foreground)' }}>{title}</span>
      <span>{count}</span>
      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  );
}

function FocusList({ period = '7days', thenBy = 'none' }: FocusListProps) {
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
      showProject={thenBy !== 'project'}
      groups={groups.flatMap((group) => {
        const folded = collapsed.includes(group.id);
        const split = thenBy === 'project';
        const parts = split && !folded ? byProject(group.tasks) : [];
        const head = {
          id: group.id,
          collapsed: folded,
          tasks: split ? [] : group.tasks,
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
        return [
          head,
          ...parts.map((part) => ({
            id: `${group.id}:${part.id}`,
            tasks: part.tasks,
            heading: (
              <ProjectRule title={part.title} color={part.color} count={part.tasks.length} />
            ),
          })),
        ];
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
 * Proposal, not built: a second level inside the Focus groups.
 */

const THEN_BYS = [
  { value: 'none', label: 'None', icon: CircleSlash },
  { value: 'project', label: 'Project', icon: Folder },
];

// Display with the proposed "Then by" row, between the layout switch and the sort. A stand-in for
// `ListDisplay`, which has no such row yet.
function ProposedDisplay({
  thenBy,
  onThenByChange,
  defaultOpen,
}: {
  thenBy: ThenBy;
  onThenByChange: (next: ThenBy) => void;
  defaultOpen?: boolean;
}) {
  return (
    <>
      <Button variant="outline" icon={ListFilter}>
        Filter
      </Button>
      <Popover defaultOpen={defaultOpen}>
        <PopoverTrigger
          render={
            <Button variant="outline" icon={SlidersHorizontal} value="Priority">
              Display
            </Button>
          }
        />
        <PopoverContent align="end" aria-label="Display">
          <div className={toolbarStyles.display}>
            <ToggleGroup
              aria-label="Layout"
              value="list"
              items={[
                { value: 'list', label: 'List', icon: List },
                { value: 'board', label: 'Board', icon: Kanban },
              ]}
              className={toolbarStyles.layouts}
            />
            <div className={toolbarStyles.row}>
              <span className={toolbarStyles.rowLabel}>Then by</span>
              <Select
                items={THEN_BYS}
                value={thenBy}
                onValueChange={(next) => onThenByChange(next as ThenBy)}
              >
                <SelectTrigger size="sm" aria-label="Then by" className={toolbarStyles.select} />
                <SelectContent>
                  {THEN_BYS.map((option) => (
                    <SelectItem key={option.value} value={option.value} icon={option.icon}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={toolbarStyles.row}>
              <span className={toolbarStyles.rowLabel}>Sort by</span>
              <div className={toolbarStyles.sort}>
                <Select items={[{ value: 'priority', label: 'Priority' }]} value="priority">
                  <SelectTrigger size="sm" aria-label="Sort by" className={toolbarStyles.select} />
                  <SelectContent>
                    <SelectItem value="priority" icon={ChartNoAxesColumnIncreasing}>
                      Priority
                    </SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="icon-sm"
                  icon={ArrowDownWideNarrow}
                  aria-label="Descending"
                />
              </div>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}

function ThenByScreen({ open, period }: { open?: boolean; period?: Period }) {
  const [thenBy, setThenBy] = useState<ThenBy>('project');
  return (
    <ScreenFrame page="Focus" title="Focus">
      <PageToolbar
        start={<DemoToolbarStart list="tasks" />}
        end={<ProposedDisplay thenBy={thenBy} onThenByChange={setThenBy} defaultOpen={open} />}
      />
      <PageContent layout="list">
        <FocusList period={period} thenBy={thenBy} />
      </PageContent>
    </ScreenFrame>
  );
}

/**
 * Proposal, not built. Display on Focus gets "Then by": None (today's page) or Project. The four
 * groups stay; inside each, a quiet rule names a project above its tasks, and the rows drop
 * their project pill. The sort orders the tasks under each rule. Change "Then by" in Display to
 * compare.
 */
export const ProposalThenByProject: Story = {
  name: 'Proposal — then by project',
  render: () => <ThenByScreen />,
};

/** Proposal, not built: Display open, with "Then by" between the layout and the sort. */
export const ProposalThenByDisplay: Story = {
  name: 'Proposal — then by, in Display',
  render: () => <ThenByScreen open />,
};

/** Proposal, not built: over 14 days, where Up next is longest and the rules help most. */
export const ProposalThenByFourteenDays: Story = {
  name: 'Proposal — then by project, 14 days',
  render: () => <ThenByScreen period="14days" />,
};

export const ProposalThenByLight: Story = {
  ...ProposalThenByProject,
  name: 'Proposal — then by project, light',
  globals: { theme: 'light' },
};
