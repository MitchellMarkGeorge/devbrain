/**
 * A proposal, not the design system: Focus in the "Quiet" direction, built from the real
 * components. Focus is the Tasks page narrowed to a period, so it keeps the Tasks page's header and
 * rows; grouped by Focus (its own grouping, the default), its groups are Home's sections rather
 * than bands: a short page you read top to bottom (what's under way, what's to do, what slipped),
 * as Home is, not a long list you scan by group.
 *
 * - **The header:** the period as views in plain words (Next 7 days, Next 14 days, This week; the
 *   setting's by default), its days beside them, then Filter and Display, as on Tasks.
 * - **A section** (`HomeSection`): its glyph (the only colour), its name and count, then the Tasks
 *   page's rows. Overdue says the days it reaches back over. Completed is folded to one line.
 * - **Every row selects,** and the selection bar floats over the page with the tasks' actions.
 * - **Grouped any other way** (Display › Grouping), the groups are the Tasks page's bands.
 *
 * Compare with Screens/Tasks/Focus, which shows the page today.
 */
import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
import { Add, Alert, Calendar, Flag, ImportExport, None, Projects, Status } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { EmptyIllustration, EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { StatusIcon } from '../../entities/StatusIcon';
import { HomeSection } from '../../home/HomeSection';
import { GroupHeading } from '../../lists/GroupHeading';
import { DemoToolbarEnd } from '../../lists/ListToolbar/fixtures';
import { SelectionBar, SelectionBarAction } from '../../lists/SelectionBar';
import { TaskList } from '../../lists/TaskList';
import { TaskRow, type TaskRowData } from '../../lists/TaskRow';
import {
  sampleEventLink,
  sampleLinear,
  sampleParent,
  sampleProject,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import { storyDay } from '../../lib/story-dates';
import { PageContent, PageToolbar } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import styles from './QuietLists.module.css';

const meta = {
  title: 'Proposals/Quiet/Focus',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// The stories' day is Monday 22 Jun 2026: the next 7 days end on Sunday the 28th.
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
    id: 'tsk_refresh' as TaskId,
    title: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    dueDate: storyDay(0),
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

const TODO: TaskRowData[] = [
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
  }),
  sampleTask({
    id: 'tsk_limits' as TaskId,
    title: 'Set per-route rate limits',
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(3),
    project: GATEWAY,
  }),
  sampleTask({
    id: 'tsk_canary' as TaskId,
    title: 'Plan the gateway canary',
    priority: TaskPriority.LOW,
    dueDate: storyDay(5),
    project: GATEWAY,
  }),
  sampleTask({
    id: 'tsk_empty_states' as TaskId,
    title: 'Review the empty states copy',
    priority: TaskPriority.NONE,
    dueDate: storyDay(4),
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
    id: 'tsk_health' as TaskId,
    title: 'Add the gateway health check',
    status: TaskStatus.COMPLETED,
    priority: TaskPriority.LOW,
    dueDate: storyDay(1),
    external: sampleLinear('ENG-119'),
    project: GATEWAY,
  }),
];

const PERIODS = [
  { value: '7days', label: 'Next 7 days' },
  { value: '14days', label: 'Next 14 days' },
  { value: 'week', label: 'This week' },
];

/**
 * Focus's header: the period as views (the current one on the control surface), its days beside
 * them, then Filter and Display. Its views are the period, where the Tasks page's are which tasks.
 */
function Header({ compact }: { compact?: boolean }) {
  const [period, setPeriod] = useState('7days');
  return (
    <PageToolbar
      start={
        <>
          <ToggleGroup
            variant="views"
            aria-label="Period"
            value={period}
            onValueChange={setPeriod}
            items={PERIODS}
          />
          {!compact && (
            <span className={styles.aside}>
              {period === '14days' ? 'Jun 22 – Jul 5' : 'Jun 22 – 28'}
            </span>
          )}
        </>
      }
      end={<DemoToolbarEnd list="tasks" compact={compact} groupBy="project" />}
    />
  );
}

/** A section's head: its glyph in the group's colour, its name, its count, and a note. */
function Title({
  icon,
  label,
  count,
  note,
}: {
  icon: ReactNode;
  label: string;
  count: number;
  note?: string;
}) {
  return (
    <span className={styles.sectionTitle}>
      {icon}
      {label}
      <span className={styles.sectionCount}>{count}</span>
      {note && <span className={styles.sectionNote}>{note}</span>}
    </span>
  );
}

interface FocusProps {
  width?: number;
  height?: number;
  /** the rows selected at first, by id */
  selected?: string[];
  /** Completed drawn open */
  completedOpen?: boolean;
  /** nothing in the period */
  empty?: boolean;
}

/** The page grouped by Focus: In progress, To do, Overdue, then Completed folded. */
function QuietFocus({ width, height, selected: initial = [], completedOpen, empty }: FocusProps) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(initial));
  const [showCompleted, setShowCompleted] = useState(completedOpen ?? false);
  const compact = width != null && width < 1100;
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const rows = (tasks: TaskRowData[]) =>
    tasks.map((task, index) => {
      const on = (at: number) => tasks[at] !== undefined && selected.has(tasks[at]!.id);
      return (
        <TaskRow
          key={task.id}
          task={task}
          selected={on(index)}
          selecting={selected.size > 0}
          joinPrev={on(index) && on(index - 1)}
          joinNext={on(index) && on(index + 1)}
          onSelect={() => toggle(task.id)}
        />
      );
    });
  return (
    <ScreenFrame page="Focus" title="Focus" width={width} height={height}>
      <Header compact={compact} />
      <PageContent layout="list">
        {empty ? (
          <EmptyState
            illustration={<EmptyIllustration name="checklist" />}
            title="Nothing in focus"
            description="No open task is due or scheduled in the next 7 days."
            action={
              <Button size="sm" icon={Add} keys="C">
                New task
              </Button>
            }
          />
        ) : (
          <div className={styles.region}>
            <div className={styles.sections}>
              <HomeSection
                title={
                  <Title
                    icon={<StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />}
                    label="In progress"
                    count={IN_PROGRESS.length}
                  />
                }
              >
                <div role="list">{rows(IN_PROGRESS)}</div>
              </HomeSection>
              <HomeSection
                title={
                  <Title
                    icon={<StatusIcon status={TaskStatus.NOT_STARTED} size={14} />}
                    label="To do"
                    count={TODO.length}
                  />
                }
              >
                <div role="list">{rows(TODO)}</div>
              </HomeSection>
              <HomeSection
                title={
                  <Title
                    icon={
                      <Icon icon={Alert} size={14} style={{ color: 'var(--status-overdue)' }} />
                    }
                    label="Overdue"
                    count={OVERDUE.length}
                    note="Jun 15 – 21"
                  />
                }
              >
                <div role="list">{rows(OVERDUE)}</div>
              </HomeSection>
              <HomeSection
                title={
                  <Title
                    icon={<StatusIcon status={TaskStatus.COMPLETED} size={14} />}
                    label="Completed"
                    count={COMPLETED.length}
                  />
                }
                link={showCompleted ? 'Hide' : 'Show'}
                onLinkClick={() => setShowCompleted(!showCompleted)}
              >
                {showCompleted ? (
                  <div role="list">{rows(COMPLETED)}</div>
                ) : (
                  <div className={styles.folded}>{COMPLETED.length} done in this period</div>
                )}
              </HomeSection>
            </div>
            <div className={styles.bar}>
              <SelectionBar
                open={selected.size > 0}
                count={selected.size}
                floating={false}
                aria-label="Selected tasks"
                onClear={() => setSelected(new Set())}
                actions={
                  <>
                    <SelectionBarAction icon={Status} label="Status" keys="S" />
                    <SelectionBarAction icon={Flag} label="Priority" keys="P" />
                    <SelectionBarAction icon={Calendar} label="Due" keys="D" />
                    <SelectionBarAction icon={ImportExport} label="Move" keys="M" />
                  </>
                }
              />
            </div>
          </div>
        )}
      </PageContent>
    </ScreenFrame>
  );
}

/** The next 7 days, grouped by Focus: In progress, To do, Overdue; Completed folded. */
export const Default: Story = {
  name: 'Focus (dark)',
  render: () => <QuietFocus />,
  globals: { theme: 'dark' },
};

export const Light: Story = {
  name: 'Focus (light)',
  render: () => <QuietFocus />,
  globals: { theme: 'light' },
};

/** Two rows selected: the joined tint, and the bar with the tasks' actions and their keys. */
export const Selected: Story = {
  name: 'Focus, two selected',
  render: () => <QuietFocus selected={['tsk_guide', 'tsk_limits']} />,
  globals: { theme: 'dark' },
};

export const SelectedLight: Story = {
  name: 'Focus, two selected (light)',
  render: () => <QuietFocus selected={['tsk_guide', 'tsk_limits']} />,
  globals: { theme: 'light' },
};

/** Completed opened from its section's "Show". */
export const CompletedOpen: Story = {
  name: 'Focus, Completed open',
  render: () => <QuietFocus completedOpen />,
  globals: { theme: 'dark' },
};

const BY_PROJECT = [
  {
    id: 'auth',
    label: 'Auth Overhaul',
    color: 'blue',
    tasks: [IN_PROGRESS[0]!, IN_PROGRESS[1]!, TODO[0]!, TODO[1]!, OVERDUE[0]!],
  },
  { id: 'gateway', label: 'API Gateway v2', color: 'amber', tasks: [TODO[2]!, TODO[3]!] },
  {
    id: 'revamp',
    label: 'User Interface Revamp',
    color: 'indigo',
    tasks: [IN_PROGRESS[2]!, OVERDUE[1]!],
  },
  { id: 'none', label: 'No project', tasks: [TODO[4]!] },
];

/**
 * Grouped another way (Display › Grouping › Project): the Tasks page's bands, neutral, the colour on
 * the glyph alone, and each row without its project pill.
 */
export const ByProject: Story = {
  name: 'Focus, grouped by project',
  render: () => (
    <ScreenFrame page="Focus" title="Focus">
      <Header />
      <PageContent layout="list">
        <TaskList
          showProject={false}
          groups={BY_PROJECT.map((group) => ({
            id: group.id,
            heading: (
              <GroupHeading
                label={group.label}
                icon={group.color ? Projects : None}
                color={group.color}
                count={group.tasks.length}
                onCollapsedChange={() => {}}
                onAddTask={() => {}}
              />
            ),
            tasks: group.tasks,
          }))}
        />
      </PageContent>
    </ScreenFrame>
  ),
  globals: { theme: 'dark' },
};

/** Nothing due or scheduled in the period. */
export const Empty: Story = {
  name: 'Focus, nothing in focus (light)',
  render: () => <QuietFocus empty />,
  globals: { theme: 'light' },
};

/** The compact window, 960 × 640: the days beside the views go, Filter and Display lose their values. */
export const Compact: Story = {
  name: 'Focus, a compact window',
  render: () => <QuietFocus width={960} height={640} />,
  globals: { theme: 'dark' },
};
