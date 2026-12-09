/**
 * A proposal, not the design system: the tasks board in the "Quiet" direction, the Tasks page's
 * third layout (Display › Board). The page keeps the Tasks page's header (the views, Filter,
 * Display); the board is a row of status columns, each a lane holding its cards.
 *
 * A card is the task row folded into a rectangle: the title first, then the same pills (its key,
 * subtasks, link, project), then priority (only when high) and the date. It leaves out what its
 * column already says (its status), as a row under a group leaves out its group.
 *
 * Compare with Screens/Tasks (Board), which shows the board today.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import type { TaskId } from '@common/ids';
import {
  ArrowDownUp,
  Calendar as CalendarIcon,
  CircleDashed,
  Ellipsis,
  FileText,
  Flag,
  FolderInput,
  KanbanSquare,
  ListFilter,
  Plus,
} from 'lucide-react';
import { StatusIcon } from '../../entities/StatusIcon';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { ProgressRing } from '../../ui/ProgressRing';
import { IconButton } from '../../ui/IconButton';
import { useFormat } from '../../lib/format';
import { resolveColor } from '../../types';
import { storyDay } from '../../lib/story-dates';
import type { TaskRowData } from '../../lists/TaskRow';
import {
  sampleEventLink,
  sampleLinear,
  sampleProject,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import { LIST_TASKS } from '../Tasks/data';
import base from './QuietBase.module.css';
import rows from './QuietTasks.module.css';
import styles from './QuietBoard.module.css';
import { cx, QButton, QCheckbox, TaskSheet } from './QuietComponents';
import { DockedSheet, QuietWindow } from './QuietFrame';
import { SelectionBar } from './QuietRows';

const meta = {
  title: 'Proposals/Quiet/Board',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

type CardState = 'hover' | 'selected' | 'focus' | 'ghost';

const AUTH = sampleProject('Auth Overhaul', 'blue');
const GATEWAY = sampleProject('API Gateway v2', 'amber');

// the Tasks page's tasks (their subtasks shown on their parent's card, not as cards), and a few
// more so each column has some
const TASKS: TaskRowData[] = [
  ...LIST_TASKS.filter((t) => !t.parentTask),
  sampleTask({
    id: 'tsk_eng-152' as TaskId,
    title: 'Benchmark inference latency',
    status: TaskStatus.IN_PROGRESS,
    dueDate: storyDay(5),
    external: sampleLinear('ENG-152'),
    project: sampleProject('ML Platform', 'pink'),
  }),
  sampleTask({
    id: 'tsk_rate' as TaskId,
    title: 'Add rate limiting to /token',
    status: TaskStatus.COMPLETED,
    dueDate: storyDay(-4),
    external: sampleLinear('ENG-120'),
    project: AUTH,
  }),
  sampleTask({
    id: 'tsk_flaky' as TaskId,
    title: 'Fix flaky session test',
    status: TaskStatus.COMPLETED,
    dueDate: storyDay(-3),
    project: AUTH,
  }),
  sampleTask({
    id: 'tsk_review' as TaskId,
    title: 'Prepare the gateway design review',
    dueDate: storyDay(3),
    link: sampleEventLink('Design Review', 'blue'),
    project: GATEWAY,
  }),
];

const COLUMNS = [
  { status: TaskStatus.NOT_STARTED, label: 'Not started' },
  { status: TaskStatus.IN_PROGRESS, label: 'In progress' },
  { status: TaskStatus.COMPLETED, label: 'Completed' },
];

/** A pill: the control surface at 22px, as on a task's row. */
const Pill = ({ children, source }: { children: ReactNode; source?: boolean }) => (
  <span className={cx(base.control, rows.pill, source && rows.source)}>{children}</span>
);

/** The card's date: "Jun 24", red once overdue, the today colour today, only while open. */
function Due({ task }: { task: TaskRowData }) {
  const { formatListDate } = useFormat();
  if (!task.dueDate) return null;
  const open = task.status !== TaskStatus.COMPLETED && task.status !== TaskStatus.CANCELLED;
  const today = storyDay(0);
  const tone =
    open && task.dueDate < today ? rows.overdue : open && task.dueDate === today && rows.today;
  return <span className={cx(rows.date, tone)}>{formatListDate(task.dueDate)}</span>;
}

/**
 * A card: the title (up to three lines), the checkbox at its top right on hover; then the pills of
 * what it is and where it sits; then priority, only when high, and the date. A card with neither
 * ends at its pills.
 */
function Card({
  task,
  state,
  showProject = true,
}: {
  task: TaskRowData;
  state?: CardState;
  showProject?: boolean;
}) {
  const done = task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED;
  const { external, link, project, subtaskProgress: progress } = task;
  const high = task.priority === TaskPriority.HIGH;
  const hasPills = external || progress || link || (showProject && project);
  return (
    <article
      role="listitem"
      tabIndex={-1}
      className={cx(styles.card, done && styles.done, state === 'ghost' && styles.ghost)}
      data-state={state === 'ghost' ? undefined : state}
    >
      <span className={styles.title}>{task.title}</span>
      <span className={styles.check}>
        <QCheckbox checked={state === 'selected'} />
      </span>
      {hasPills && (
        <div className={styles.pills}>
          {external && (
            <Pill source>
              <ProviderLogo provider="linear" size={12} />
              {external.key}
            </Pill>
          )}
          {progress && (
            <Pill>
              <ProgressRing value={progress.completed} total={progress.total} size={12} />
              {progress.completed}/{progress.total}
            </Pill>
          )}
          {link && (
            <Pill>
              {link.type === 'event' ? (
                <CalendarIcon
                  size={12}
                  strokeWidth={1.75}
                  style={{ color: resolveColor(link.color) }}
                />
              ) : (
                <FileText size={12} strokeWidth={1.75} />
              )}
              {link.title}
            </Pill>
          )}
          {showProject && project && (
            <Pill>
              <span
                className={rows.dot}
                style={{ background: resolveColor(project.color, 'blue') }}
              />
              {project.title}
            </Pill>
          )}
        </div>
      )}
      {(high || task.dueDate) && (
        <div className={styles.meta}>
          {high && <PriorityIcon priority={TaskPriority.HIGH} size={14} />}
          <span className={styles.spacer} />
          <Due task={task} />
        </div>
      )}
    </article>
  );
}

/**
 * A column: a lane, its header (the status's glyph and name, the count; "+" and "…" at the end),
 * its cards, and "+ Add task" closing it. `target`: a card is dragged over it.
 */
function Column({
  status,
  label,
  tasks,
  states = {},
  target = false,
  folded = false,
}: {
  status: TaskStatus;
  label: string;
  tasks: TaskRowData[];
  states?: Record<string, CardState>;
  target?: boolean;
  folded?: boolean;
}) {
  if (folded)
    return (
      <section className={cx(styles.lane, styles.folded)} aria-label={`${label}, folded`}>
        <StatusIcon status={status} size={14} />
        <span className={styles.count}>{tasks.length}</span>
        <span className={styles.foldedName}>{label}</span>
      </section>
    );
  return (
    <section className={cx(styles.lane, target && styles.target)} aria-label={label}>
      <header className={styles.laneHead}>
        <StatusIcon status={status} size={14} />
        {label}
        <span className={styles.count}>{tasks.length}</span>
        <span className={styles.spacer} />
        {status !== TaskStatus.COMPLETED && (
          <IconButton size="xs" tone="muted" icon={Plus} label={`Add task to ${label}`} />
        )}
        <IconButton size="xs" tone="muted" icon={Ellipsis} label={`${label}: more`} />
      </header>
      {target && (
        <span className={styles.sortHint}>
          <ArrowDownUp size={12} strokeWidth={1.75} />
          Moves to {label}, by due date
        </span>
      )}
      <div className={styles.cards} role="list">
        {tasks.length === 0 && (
          <span className={styles.empty}>No tasks {label.toLowerCase()}.</span>
        )}
        {tasks.map((t) => (
          <Card key={t.id} task={t} state={states[t.id]} />
        ))}
      </div>
      {status !== TaskStatus.COMPLETED && (
        <div className={styles.addRow}>
          <Plus size={14} strokeWidth={1.75} />
          Add task
        </div>
      )}
    </section>
  );
}

const VIEWS = ['Open', 'Upcoming', 'Completed', 'All'] as const;

/** What the selection bar offers for tasks, with their keys (the Tasks page's). */
const TASK_ACTIONS = [
  { icon: CircleDashed, label: 'Status', keys: 'S' },
  { icon: Flag, label: 'Priority', keys: 'P' },
  { icon: CalendarIcon, label: 'Due', keys: 'D' },
  { icon: FolderInput, label: 'Move', keys: 'M' },
];

/**
 * The Tasks page as a board: the header (the views, Filter, Display showing the layout), then the
 * columns. `dragging`: "Audit token storage" in the hand over In progress.
 */
function BoardPage({
  states = {},
  dragging = false,
  completedFolded = false,
  empty = false,
  sheet = false,
  width,
  height,
}: {
  states?: Record<string, CardState>;
  dragging?: boolean;
  completedFolded?: boolean;
  /** In progress has no tasks */
  empty?: boolean;
  sheet?: boolean;
  width?: number;
  height?: number;
}) {
  const selected = Object.values(states).filter((s) => s === 'selected').length;
  const shown = empty ? TASKS.filter((t) => t.status !== TaskStatus.IN_PROGRESS) : TASKS;
  const dragged = TASKS.find((t) => t.id === 'tsk_eng-118')!;
  const cardStates: Record<string, CardState> = dragging
    ? { ...states, [dragged.id]: 'ghost' }
    : states;
  return (
    <QuietWindow page="Tasks" title="Tasks" width={width} height={height}>
      <div className={rows.page}>
        <header className={rows.header}>
          <div className={rows.controls}>
            <div className={rows.tabs} role="group" aria-label="View">
              {VIEWS.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={cx(rows.tab, v === 'Open' && base.control)}
                  aria-pressed={v === 'Open'}
                >
                  {v}
                </button>
              ))}
            </div>
            <span className={rows.spacer} />
            <QButton icon={ListFilter}>Filter</QButton>
            <QButton icon={KanbanSquare}>Board</QButton>
          </div>
        </header>
        <div className={cx(styles.board, selected > 0 && styles.selecting)}>
          {COLUMNS.map((c) => (
            <Column
              key={c.status}
              status={c.status}
              label={c.label}
              tasks={shown.filter((t) => t.status === c.status)}
              states={cardStates}
              target={dragging && c.status === TaskStatus.IN_PROGRESS}
              folded={completedFolded && c.status === TaskStatus.COMPLETED}
            />
          ))}
          {dragging && (
            <div className={styles.lifted} style={{ left: 440, top: 470 }}>
              <Card task={dragged} />
            </div>
          )}
        </div>
        {selected > 0 && <SelectionBar count={selected} actions={TASK_ACTIONS} />}
        {sheet && (
          <DockedSheet>
            <TaskSheet />
          </DockedSheet>
        )}
      </div>
    </QuietWindow>
  );
}

/** The open tasks as a board, one card pointed at. */
export const Board: Story = {
  name: 'Board (dark)',
  render: () => <BoardPage states={{ 'tsk_eng-131': 'hover' }} />,
  globals: { theme: 'dark' },
};

/** The same in the light theme: grey lanes on the white panel, white cards lifted on them. */
export const BoardLight: Story = {
  name: 'Board (light)',
  render: () => <BoardPage />,
  globals: { theme: 'light' },
};

/** Two cards selected: every card shows its checkbox, and the selection bar floats over the board. */
export const Selected: Story = {
  name: 'Board, two selected',
  render: () => <BoardPage states={{ 'tsk_eng-118': 'selected', 'tsk_pkce-guide': 'selected' }} />,
  globals: { theme: 'dark' },
};

/**
 * Dragging "Audit token storage" to In progress: the card in the hand, tilted and lifted; its own
 * place a faint copy; the column under it tinted, saying where it'll land (the column's order is
 * the page's sort, so it names it rather than offering a place among the cards).
 */
export const Dragging: Story = {
  name: 'Board, dragging a card',
  render: () => <BoardPage dragging />,
  globals: { theme: 'dark' },
};

/** The same drag in the light theme. */
export const DraggingLight: Story = {
  ...Dragging,
  name: 'Board, dragging a card (light)',
  globals: { theme: 'light' },
};

/**
 * Completed folded to a strip (its header's "…", or by default): the open columns get the room.
 * A card dropped on the strip completes the task.
 */
export const CompletedFolded: Story = {
  name: 'Board, Completed folded',
  render: () => <BoardPage completedFolded />,
  globals: { theme: 'dark' },
};

/** A column with no tasks says so, and keeps "+ Add task". */
export const EmptyColumn: Story = {
  name: 'Board, an empty column',
  render: () => <BoardPage empty />,
  globals: { theme: 'light' },
};

/**
 * A task open beside the board, its card ringed: the columns keep their width and the board
 * scrolls sideways.
 */
export const WithSheet: Story = {
  name: 'Board, a task open',
  render: () => <BoardPage sheet states={{ 'tsk_eng-124': 'focus' }} />,
  globals: { theme: 'dark' },
};

/** The compact window, 960 × 640. */
export const Compact: Story = {
  name: 'Board, a compact window',
  render: () => <BoardPage width={960} height={640} completedFolded />,
  globals: { theme: 'dark' },
};
