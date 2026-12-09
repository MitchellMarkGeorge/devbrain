/**
 * A proposal, not the design system: the Tasks page in the "Quiet" direction of
 * docs/design-system/audit-2026-12.md. It runs on the real `WorkspaceShell`, sidebar and glyphs,
 * with a few tokens restated (`.quiet`), and draws its rows with a stand-in for a denser `TaskRow`:
 * 36px, 13px, no pills, colour only where it means something.
 *
 * Compare with Screens/Shell/Tasks list (Expanded), which shows the same tasks today.
 */
import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Calendar,
  CornerDownRight,
  FileText,
  ListFilter,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { ScreenFrame } from '../Shell/AppFrame';
import { StatusIcon } from '../../entities/StatusIcon';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import { IconButton } from '../../ui/IconButton';
import { useFormat } from '../../lib/format';
import { resolveColor } from '../../types';
import { storyDay } from '../../lib/story-dates';
import type { TaskRowData } from '../../lists/TaskRow';
import { LIST_TASKS } from '../Tasks/data';
import styles from './QuietTasks.module.css';

const meta = {
  title: 'Proposals/Quiet/Tasks',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

type RowState = 'hover' | 'selected' | 'focus';

function DueDate({ task }: { task: TaskRowData }) {
  const { formatListDate } = useFormat();
  if (!task.dueDate) return <span />;
  const today = storyDay(0);
  const open = task.status !== TaskStatus.COMPLETED && task.status !== TaskStatus.CANCELLED;
  const tone =
    open && task.dueDate < today
      ? styles.overdue
      : open && task.dueDate === today
        ? styles.today
        : '';
  return <span className={`${styles.date} ${tone}`}>{formatListDate(task.dueDate)}</span>;
}

/**
 * One task on one quiet line: its key (synced tasks), status, title, then what it sits in as plain
 * text; project, priority (only when it is high) and the date at the end.
 */
function QuietRow({
  task,
  state,
  showProject = true,
}: {
  task: TaskRowData;
  state?: RowState;
  showProject?: boolean;
}) {
  const done = task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED;
  const link = task.link;
  return (
    <div
      role="listitem"
      className={`${styles.row} ${done ? styles.done : ''}`}
      data-state={state}
      tabIndex={-1}
    >
      <span className={styles.key}>{task.external?.key ?? ''}</span>
      <StatusIcon status={task.status} size={14} />
      <span className={styles.main}>
        <span className={styles.title}>{task.title}</span>
        {task.subtaskProgress && (
          <span className={styles.context}>
            <ProgressRing
              value={task.subtaskProgress.completed}
              total={task.subtaskProgress.total}
              size={12}
            />
            {task.subtaskProgress.completed}/{task.subtaskProgress.total}
          </span>
        )}
        {task.parentTask && (
          <span className={styles.context}>
            <CornerDownRight size={12} strokeWidth={1.75} />
            {task.parentTask.title}
          </span>
        )}
      </span>
      <span className={styles.side}>
        {link && (
          <span>
            {link.type === 'event' ? (
              <Calendar size={12} strokeWidth={1.75} />
            ) : (
              <FileText size={12} strokeWidth={1.75} />
            )}
            {link.title}
          </span>
        )}
        {showProject && task.project && (
          <span>
            <span
              className={styles.dot}
              style={{ background: resolveColor(task.project.color, 'blue') }}
            />
            {task.project.title}
          </span>
        )}
      </span>
      {task.priority === TaskPriority.HIGH ? (
        <PriorityIcon priority={task.priority} size={14} />
      ) : (
        <span />
      )}
      <DueDate task={task} />
    </div>
  );
}

function Group({
  status,
  label,
  count,
  children,
}: {
  status?: TaskStatus;
  label: ReactNode;
  count: number;
  children: ReactNode;
}) {
  return (
    <section>
      <div className={styles.group}>
        {status !== undefined && <StatusIcon status={status} size={14} />}
        {label}
        <span className={styles.groupCount}>{count}</span>
        <span className={styles.spacer} />
        <IconButton size="xs" tone="muted" icon={Plus} label="Add task" />
      </div>
      <div role="list">{children}</div>
    </section>
  );
}

const FILTERS = ['Open', 'Upcoming', 'Completed', 'All'] as const;

function QuietToolbar({ counts }: { counts: Record<(typeof FILTERS)[number], number> }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('Open');
  return (
    <div className={styles.toolbar}>
      {FILTERS.map((f) => (
        <button
          key={f}
          type="button"
          className={styles.tab}
          aria-pressed={f === filter}
          onClick={() => setFilter(f)}
        >
          {f}
          <span className={styles.tabCount}>{counts[f]}</span>
        </button>
      ))}
      <span className={styles.spacer} />
      <IconButton size="sm" tone="muted" icon={ListFilter} label="Filter" />
      <IconButton size="sm" tone="muted" icon={SlidersHorizontal} label="Display" />
    </div>
  );
}

const STATUS_GROUPS = [
  { status: TaskStatus.IN_PROGRESS, label: 'In progress' },
  { status: TaskStatus.NOT_STARTED, label: 'Not started' },
  { status: TaskStatus.COMPLETED, label: 'Completed' },
];

function QuietTasksPage({
  states = {},
  groupBy = 'status',
}: {
  states?: Record<string, RowState>;
  groupBy?: 'status' | 'project';
}) {
  const tasks = LIST_TASKS;
  const counts = { Open: 7, Upcoming: 4, Completed: 1, All: 8 };
  return (
    <div className={styles.quiet}>
      <ScreenFrame page="Tasks" title="Tasks" sync="synced">
        <QuietToolbar counts={counts} />
        <div className={styles.list}>
          {groupBy === 'status'
            ? STATUS_GROUPS.map((g) => {
                const rows = tasks.filter((t) => t.status === g.status);
                return (
                  <Group key={g.label} status={g.status} label={g.label} count={rows.length}>
                    {rows.map((t) => (
                      <QuietRow key={t.id} task={t} state={states[t.id]} />
                    ))}
                  </Group>
                );
              })
            : [...new Map(tasks.map((t) => [t.project?.title, t.project])).values()].map((p) => {
                const rows = tasks.filter((t) => t.project?.title === p?.title);
                return (
                  <Group
                    key={p?.title}
                    label={
                      <>
                        <span
                          className={styles.dot}
                          style={{ background: resolveColor(p?.color, 'blue') }}
                        />
                        {p?.title}
                      </>
                    }
                    count={rows.length}
                  >
                    {rows.map((t) => (
                      <QuietRow key={t.id} task={t} state={states[t.id]} showProject={false} />
                    ))}
                  </Group>
                );
              })}
        </div>
      </ScreenFrame>
    </div>
  );
}

/** The open tasks grouped by status, one row pointed at: the page as the proposal draws it. */
export const Default: Story = {
  name: 'Tasks — quiet (dark)',
  render: () => <QuietTasksPage states={{ 'tsk_eng-118': 'hover' }} />,
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const Light: Story = {
  name: 'Tasks — quiet (light)',
  render: () => <QuietTasksPage states={{ 'tsk_eng-118': 'hover' }} />,
  globals: { theme: 'light' },
};

/** Grouped by project: the colour moves from every row to the group's dot. */
export const ByProject: Story = {
  name: 'Tasks — quiet, by project',
  render: () => <QuietTasksPage groupBy="project" states={{ 'tsk_eng-131': 'focus' }} />,
  globals: { theme: 'dark' },
};
