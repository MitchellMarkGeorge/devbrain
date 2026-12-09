/**
 * A proposal, not the design system: the Tasks page in the "Quiet" direction of
 * docs/design-system/audit-2026-12.md. It runs on the real `WorkspaceShell`, sidebar and glyphs,
 * with a few tokens restated (`.quiet`), and draws the page with stand-ins: a denser `TaskRow`
 * (36px, 13px, no pills, no dividers), a display title, capsule views and controls, and a
 * floating selection bar.
 *
 * Compare with Screens/Shell/Tasks list (Expanded), which shows the same tasks today.
 */
import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Calendar,
  ChevronDown,
  CircleDashed,
  CornerDownRight,
  Ellipsis,
  FileText,
  Flag,
  FolderInput,
  ListFilter,
  Plus,
  SlidersHorizontal,
  X,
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
 * text; link, project, priority (only when it is high) and the date at the end.
 */
function QuietRow({
  task,
  state,
  showProject = true,
  pills = false,
}: {
  task: TaskRowData;
  state?: RowState;
  showProject?: boolean;
  /** relations as tonal pills: the parent, the event or note, the project */
  pills?: boolean;
}) {
  const done = task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED;
  const link = task.link;
  // a relation opens something, so with `pills` it is drawn as one; derived values stay text
  const relation = pills ? styles.pill : undefined;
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
        <span className={styles.rowTitle}>{task.title}</span>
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
          <span className={pills ? styles.pill : styles.context}>
            <CornerDownRight size={12} strokeWidth={1.75} />
            {task.parentTask.title}
          </span>
        )}
      </span>
      <span className={styles.side}>
        {link && (
          <span className={relation}>
            {link.type === 'event' ? (
              <Calendar
                size={12}
                strokeWidth={1.75}
                style={pills ? { color: resolveColor(link.color) } : undefined}
              />
            ) : (
              <FileText size={12} strokeWidth={1.75} />
            )}
            {link.title}
          </span>
        )}
        {showProject && task.project && (
          <span className={relation}>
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

/** A group: its heading (an inset, neutral band that sticks), then its rows. */
function Group({
  glyph,
  label,
  count,
  children,
}: {
  glyph: ReactNode;
  label: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section>
      <div className={styles.group}>
        <ChevronDown size={14} strokeWidth={1.75} className={styles.chevron} />
        {glyph}
        {label}
        <span className={styles.groupCount}>{count}</span>
        <span className={styles.spacer} />
        <IconButton size="xs" tone="muted" icon={Plus} label={`Add task to ${label}`} />
      </div>
      <div role="list">{children}</div>
    </section>
  );
}

const VIEWS = ['Open', 'Upcoming', 'Completed', 'All'] as const;
type View = (typeof VIEWS)[number];

/** How many of `tasks` each view shows: Upcoming is open and due after today. */
function viewCounts(tasks: TaskRowData[]): Record<View, number> {
  const open = tasks.filter((t) => t.status !== TaskStatus.COMPLETED);
  return {
    Open: open.length,
    Upcoming: open.filter((t) => t.dueDate && t.dueDate > storyDay(0)).length,
    Completed: tasks.length - open.length,
    All: tasks.length,
  };
}

/** The page's header: a display title and its count, the views, a set filter and the controls. */
function Header({
  counts,
  filter,
}: {
  counts: Record<View, number>;
  filter?: { field: string; value: string };
}) {
  const [view, setView] = useState<View>('Open');
  return (
    <header className={styles.header}>
      <div className={styles.titleLine}>
        <h1 className={styles.title}>Tasks</h1>
        <span className={styles.titleCount}>{counts[view]}</span>
      </div>
      <div className={styles.controls}>
        <div className={styles.tabs} role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              className={styles.tab}
              aria-pressed={v === view}
              onClick={() => setView(v)}
            >
              {v}
              <span className={styles.tabCount}>{counts[v]}</span>
            </button>
          ))}
        </div>
        {filter && (
          <span className={styles.chip}>
            {filter.field} <b>{filter.value}</b>
            <IconButton size="xs" tone="muted" icon={X} label="Remove filter" />
          </span>
        )}
        <span className={styles.spacer} />
        <div className={styles.cluster}>
          <IconButton size="sm" tone="muted" icon={ListFilter} label="Filter" />
          <IconButton size="sm" tone="muted" icon={SlidersHorizontal} label="Display" />
        </div>
      </div>
    </header>
  );
}

/** The selection bar: a floating capsule of glass, with each action's key. */
function SelectionBar({ count }: { count: number }) {
  return (
    <div className={styles.floatBar} role="toolbar" aria-label="Selected tasks">
      <span className={styles.floatCount}>{count} selected</span>
      <button type="button" className={styles.floatAction}>
        <CircleDashed size={14} strokeWidth={1.75} /> Status <kbd>S</kbd>
      </button>
      <button type="button" className={styles.floatAction}>
        <Flag size={14} strokeWidth={1.75} /> Priority <kbd>P</kbd>
      </button>
      <button type="button" className={styles.floatAction}>
        <Calendar size={14} strokeWidth={1.75} /> Due <kbd>D</kbd>
      </button>
      <button type="button" className={styles.floatAction}>
        <FolderInput size={14} strokeWidth={1.75} /> Move <kbd>M</kbd>
      </button>
      <IconButton size="sm" tone="muted" icon={Ellipsis} label="More" />
      <IconButton size="sm" tone="muted" icon={X} label="Clear selection" />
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
  filter,
  pills = false,
}: {
  states?: Record<string, RowState>;
  groupBy?: 'status' | 'project';
  filter?: { field: string; value: string };
  pills?: boolean;
}) {
  const tasks = filter ? LIST_TASKS.filter((t) => t.project?.title === filter.value) : LIST_TASKS;
  const selected = Object.values(states).filter((s) => s === 'selected').length;
  const projects = [...new Map(tasks.map((t) => [t.project?.title, t.project])).values()];
  return (
    <div className={styles.quiet}>
      <ScreenFrame page="Tasks" title="Tasks" sync="synced">
        <div className={styles.page}>
          <Header counts={viewCounts(tasks)} filter={filter} />
          <div className={styles.list}>
            {groupBy === 'status'
              ? STATUS_GROUPS.map((g) => {
                  const rows = tasks.filter((t) => t.status === g.status);
                  if (rows.length === 0) return null;
                  return (
                    <Group
                      key={g.label}
                      glyph={<StatusIcon status={g.status} size={14} />}
                      label={g.label}
                      count={rows.length}
                    >
                      {rows.map((t) => (
                        <QuietRow key={t.id} task={t} state={states[t.id]} pills={pills} />
                      ))}
                    </Group>
                  );
                })
              : projects.map((p) => {
                  const rows = tasks.filter((t) => t.project?.title === p?.title);
                  return (
                    <Group
                      key={p?.title}
                      glyph={
                        <span
                          className={styles.dot}
                          style={{ background: resolveColor(p?.color, 'blue') }}
                        />
                      }
                      label={p?.title ?? 'No project'}
                      count={rows.length}
                    >
                      {rows.map((t) => (
                        <QuietRow
                          key={t.id}
                          task={t}
                          state={states[t.id]}
                          showProject={false}
                          pills={pills}
                        />
                      ))}
                    </Group>
                  );
                })}
          </div>
          {selected > 0 && <SelectionBar count={selected} />}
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

/**
 * Three rows selected, joined into one block in the accent's tint, and the selection bar floating
 * over the list's bottom edge: the one place the proposal uses glass.
 */
export const Selected: Story = {
  name: 'Tasks — quiet, selected',
  render: () => (
    <QuietTasksPage
      states={{
        'tsk_pkce-guide': 'selected',
        'tsk_eng-128': 'selected',
        'tsk_eng-118': 'selected',
      }}
    />
  ),
  globals: { theme: 'dark' },
};

/** Grouped by project, filtered to one, a row focused: colour moves to the group's dot. */
export const ByProject: Story = {
  name: 'Tasks — quiet, by project',
  render: () => <QuietTasksPage groupBy="project" states={{ 'tsk_eng-131': 'focus' }} />,
  globals: { theme: 'dark' },
};

/** A filter set: it shows as a chip in the accent, beside the views. */
export const Filtered: Story = {
  name: 'Tasks — quiet, filtered',
  render: () => <QuietTasksPage filter={{ field: 'Project', value: 'Auth Overhaul' }} />,
  globals: { theme: 'dark' },
};

/**
 * The same page with relations as pills: the README's "every relation is a pill" kept, drawn the
 * current way. Tonal capsules with no outline, only for what opens something (the parent, the
 * event or note, the project); the subtask count stays text. One row pointed at, one selected, to
 * show the pills stepping up on a filled row.
 */
export const WithPills: Story = {
  name: 'Tasks — quiet, with pills',
  render: () => (
    <QuietTasksPage pills states={{ 'tsk_eng-118': 'hover', 'tsk_eng-124': 'selected' }} />
  ),
  globals: { theme: 'dark' },
};

/** With pills, in the light theme: white chips on a hovered or selected row. */
export const WithPillsLight: Story = {
  ...WithPills,
  name: 'Tasks — quiet, with pills (light)',
  globals: { theme: 'light' },
};
