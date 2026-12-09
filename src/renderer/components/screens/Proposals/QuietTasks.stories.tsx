/**
 * A proposal, not the design system: the Tasks page in the "Quiet" direction of
 * docs/design-system/audit-2026-12.md. It runs on the real `WorkspaceShell`, sidebar and glyphs,
 * with a few tokens restated (`.quiet`), and draws the page with stand-ins: a denser `TaskRow`
 * (36px, 13px, no dividers, its relations as pills), a display title, the views and controls, the
 * filters that are set, and a floating selection bar.
 *
 * Pills, the header's buttons, the current view and filter chips share one control surface
 * (`.control`): whatever a click acts on looks the same.
 *
 * Compare with Screens/Shell/Tasks list (Expanded), which shows the same tasks today.
 */
import { Fragment, useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Calendar,
  CircleDashed,
  Flag,
  FolderInput,
  ListFilter,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ScreenFrame } from '../Shell/AppFrame';
import type { SyncState } from '../../shell/SyncStatus';
import { StatusIcon } from '../../entities/StatusIcon';
import { resolveColor } from '../../types';
import { storyDay } from '../../lib/story-dates';
import type { TaskRowData } from '../../lists/TaskRow';
import { LIST_TASKS } from '../Tasks/data';
import { sampleLinear, sampleTask } from '../../lists/TaskRow/fixtures';
import type { TaskId } from '@common/ids';
import base from './QuietBase.module.css';
import styles from './QuietTasks.module.css';
import {
  cx,
  CreateTaskDialog,
  EventHoverCard,
  ProjectPicker,
  CommandPalette,
  NoMatches,
  NoTasks,
  PaletteNoResults,
  QButton,
  QToast,
  TaskSheet,
  StatusSubmenu,
  TaskMenu,
} from './QuietComponents';
import blocks from './QuietComponents.module.css';
import { DockedSheet, QuietSidebar } from './QuietFrame';
import { Group, QuietRow, SelectionBar, type RowState } from './QuietRows';
import { QuietSidebarNext } from './QuietSidebarNext';

const meta = {
  title: 'Proposals/Quiet/Tasks',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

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

interface Filter {
  field: 'Project' | 'Priority';
  value: string;
}

function matches(task: TaskRowData, filter: Filter): boolean {
  return filter.field === 'Project'
    ? task.project?.title === filter.value
    : filter.value === 'High' && task.priority === TaskPriority.HIGH;
}

/**
 * The page's header: the views, with Filter and Display at the end, and, only while any are set,
 * the filters as chips with room to grow. A list page has no title of its own: the title bar names
 * it, the sidebar marks it, and each group counts its rows. `title` adds the display title and
 * the current view's count above, for comparison.
 */
function Header({
  count,
  filters,
  title = false,
}: {
  count: number;
  filters: Filter[];
  title?: boolean;
}) {
  const [view, setView] = useState<View>('Open');
  return (
    <header className={cx(styles.header, title && styles.headerTitled)}>
      {title && (
        <div className={styles.titleLine}>
          <h1 className={styles.title}>Tasks</h1>
          <span className={styles.titleCount}>{count}</span>
        </div>
      )}
      <div className={styles.controls}>
        <div className={styles.tabs} role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              className={cx(styles.tab, v === view && base.control)}
              aria-pressed={v === view}
              onClick={() => setView(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <span className={styles.spacer} />
        <QButton icon={ListFilter}>Filter</QButton>
        <QButton icon={SlidersHorizontal}>Display</QButton>
      </div>
      {filters.length > 0 && (
        <div className={styles.filterBar} role="group" aria-label="Filters">
          {filters.map((f) => (
            <span key={f.field} className={cx(base.control, styles.chip)}>
              {f.field} <b>{f.value}</b>
              <button type="button" className={styles.chipRemove} aria-label={`Remove ${f.field}`}>
                <X size={12} strokeWidth={1.75} />
              </button>
            </span>
          ))}
          <button type="button" className={styles.ghost}>
            <Plus size={12} strokeWidth={1.75} /> Filter
          </button>
          <span className={styles.spacer} />
          <button type="button" className={styles.ghost}>
            Clear
          </button>
        </div>
      )}
    </header>
  );
}

/** What the selection bar offers for tasks, with their keys. */
const TASK_ACTIONS = [
  { icon: CircleDashed, label: 'Status', keys: 'S' },
  { icon: Flag, label: 'Priority', keys: 'P' },
  { icon: Calendar, label: 'Due', keys: 'D' },
  { icon: FolderInput, label: 'Move', keys: 'M' },
];

const PKCE = LIST_TASKS.find((t) => t.id === 'tsk_eng-124')!;
const MOCKUPS = LIST_TASKS.find((t) => t.id === 'tsk_ui-mockups')!;

/** A subtask of `parent`, sharing its project. */
function subtaskOf(
  parent: TaskRowData,
  id: string,
  title: string,
  status: TaskStatus,
  due: number,
  key?: string,
): TaskRowData {
  return sampleTask({
    id: `tsk_${id}` as TaskId,
    title,
    status,
    priority: TaskPriority.MEDIUM,
    dueDate: storyDay(due),
    external: key ? sampleLinear(key) : null,
    project: parent.project,
    parentTask: { id: parent.id, title: parent.title, status: parent.status },
  });
}

/**
 * Subtasks by parent: the PKCE flow's as its task page shows them (three done, the mobile fallback
 * open), and the mockups' four, which start hidden.
 */
const SUBTASKS: Record<string, TaskRowData[]> = {
  [PKCE.id]: [
    subtaskOf(PKCE, 'eng-125', 'Generate code verifier', TaskStatus.COMPLETED, -6, 'ENG-125'),
    subtaskOf(PKCE, 'eng-126', 'S256 challenge', TaskStatus.COMPLETED, -5, 'ENG-126'),
    subtaskOf(PKCE, 'eng-127', 'Token exchange endpoint', TaskStatus.COMPLETED, -3, 'ENG-127'),
    LIST_TASKS.find((t) => t.id === 'tsk_eng-128')!,
  ],
  [MOCKUPS.id]: [
    subtaskOf(MOCKUPS, 'mockups-list', 'Task list mockups', TaskStatus.COMPLETED, 3),
    subtaskOf(MOCKUPS, 'mockups-board', 'Board mockups', TaskStatus.NOT_STARTED, 5),
    subtaskOf(MOCKUPS, 'mockups-page', 'Task page mockups', TaskStatus.NOT_STARTED, 6),
    subtaskOf(MOCKUPS, 'mockups-empty', 'Empty states', TaskStatus.NOT_STARTED, 8),
  ],
};

/** The parents whose subtasks start hidden: one of each, to show both. */
const START_COLLAPSED: Record<string, boolean> = { [MOCKUPS.id]: true };

/**
 * A group's rows with their subtasks under them, as the tasks pages' lists draw them (`nested`): a
 * subtask goes with its parent, whatever its own status, and the parent's count shows and hides
 * them (shown at first, except the mockups'). A subtask whose parent isn't in the list stays a row
 * of its own, with its parent as a pill.
 */
function TaskRows({
  tasks,
  states,
  showProject = true,
}: {
  tasks: TaskRowData[];
  states: Record<string, RowState>;
  showProject?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(START_COLLAPSED);
  return (
    <>
      {tasks.map((t) => {
        const subtasks = SUBTASKS[t.id] ?? [];
        const expanded = subtasks.length > 0 && !collapsed[t.id];
        return (
          <Fragment key={t.id}>
            <QuietRow
              task={t}
              state={states[t.id]}
              showProject={showProject}
              expanded={expanded}
              onExpandedChange={
                subtasks.length > 0
                  ? (open) => setCollapsed((c) => ({ ...c, [t.id]: !open }))
                  : undefined
              }
            />
            {expanded &&
              subtasks.map((sub, i) => (
                <QuietRow
                  key={sub.id}
                  task={sub}
                  state={states[sub.id]}
                  tree={i === subtasks.length - 1 ? 'last' : 'tee'}
                  showProject={showProject && sub.project?.id !== t.project?.id}
                />
              ))}
          </Fragment>
        );
      })}
    </>
  );
}

/** Whether a task is drawn under its parent rather than as a row of its own. */
function isNested(task: TaskRowData, tasks: TaskRowData[]): boolean {
  const parent = task.parentTask;
  return !!parent && tasks.some((t) => t.id === parent.id && SUBTASKS[t.id]?.includes(task));
}

const STATUS_GROUPS = [
  { status: TaskStatus.IN_PROGRESS, label: 'In progress' },
  { status: TaskStatus.NOT_STARTED, label: 'Not started' },
  { status: TaskStatus.COMPLETED, label: 'Completed' },
];

function QuietTasksPage({
  states = {},
  groupBy = 'status',
  filters = [],
  title = false,
  sync,
  overlay,
  windowOverlay,
  sheet,
  noTasks = false,
  sidebar,
}: {
  /** a sidebar in the proposal's place (the second pass, QuietSidebarNext) */
  sidebar?: ReactNode;
  /** a workspace with no tasks yet */
  noTasks?: boolean;
  /** a sheet docked beside the page */
  sheet?: ReactNode;
  /** a dialog or toasts over the whole window */
  windowOverlay?: ReactNode;
  sync?: Exclude<SyncState, 'synced'>;
  /** a menu or popover drawn open over the page, placed in its coordinates */
  overlay?: ReactNode;
  states?: Record<string, RowState>;
  groupBy?: 'status' | 'project';
  filters?: Filter[];
  /** the display title above the views, which the proposal leaves out */
  title?: boolean;
}) {
  const tasks = noTasks ? [] : LIST_TASKS.filter((t) => filters.every((f) => matches(t, f)));
  const selected = Object.values(states).filter((s) => s === 'selected').length;
  const projects = [...new Map(tasks.map((t) => [t.project?.title, t.project])).values()];
  return (
    <div className={base.quiet} style={{ position: 'relative' }}>
      <ScreenFrame title="Tasks" sidebar={sidebar ?? <QuietSidebar sync={sync} />} workspace={null}>
        <div className={styles.page}>
          <Header count={viewCounts(tasks).Open} filters={filters} title={title} />
          <div className={styles.list}>
            {tasks.length === 0 && (
              <div className={styles.emptyWrap}>{filters.length ? <NoMatches /> : <NoTasks />}</div>
            )}
            {groupBy === 'status'
              ? STATUS_GROUPS.map((g) => {
                  const rows = tasks.filter((t) => t.status === g.status && !isNested(t, tasks));
                  if (rows.length === 0) return null;
                  return (
                    <Group
                      key={g.label}
                      glyph={<StatusIcon status={g.status} size={14} />}
                      label={g.label}
                      count={rows.length}
                    >
                      <TaskRows tasks={rows} states={states} />
                    </Group>
                  );
                })
              : projects.map((p) => {
                  const rows = tasks.filter(
                    (t) => t.project?.title === p?.title && !isNested(t, tasks),
                  );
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
                      <TaskRows tasks={rows} states={states} showProject={false} />
                    </Group>
                  );
                })}
          </div>
          {selected > 0 && <SelectionBar count={selected} actions={TASK_ACTIONS} />}
          {overlay}
          {sheet && <DockedSheet>{sheet}</DockedSheet>}
        </div>
      </ScreenFrame>
      {windowOverlay}
    </div>
  );
}

/** The open tasks grouped by status, one row pointed at: the page as the proposal draws it. */
export const Default: Story = {
  name: 'Tasks — quiet (dark)',
  render: () => <QuietTasksPage states={{ 'tsk_eng-118': 'hover' }} />,
  globals: { theme: 'dark' },
};

/** The same in the light theme: pills and the header's buttons are white chips. */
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
        'tsk_eng-118': 'selected',
        'tsk_pkce-guide': 'selected',
        'tsk_eng-140': 'selected',
      }}
    />
  ),
  globals: { theme: 'dark' },
};

/** Grouped by project, a row focused: colour moves to the group's dot. */
export const ByProject: Story = {
  name: 'Tasks — quiet, by project',
  render: () => <QuietTasksPage groupBy="project" states={{ 'tsk_eng-131': 'focus' }} />,
  globals: { theme: 'dark' },
};

/** Two filters set: they take a row of their own under the views, as chips. */
export const Filtered: Story = {
  name: 'Tasks — quiet, filtered',
  render: () => (
    <QuietTasksPage
      filters={[
        { field: 'Project', value: 'Auth Overhaul' },
        { field: 'Priority', value: 'High' },
      ]}
    />
  ),
  globals: { theme: 'dark' },
};

/** Filtered, in the light theme. */
export const FilteredLight: Story = {
  ...Filtered,
  name: 'Tasks — quiet, filtered (light)',
  globals: { theme: 'light' },
};

/**
 * The page with a display title and its count above the views, as an earlier draft drew it: about
 * 56px more header, for a name the title bar and the sidebar already give.
 */
export const WithTitle: Story = {
  name: 'Tasks — quiet, with a page title',
  render: () => <QuietTasksPage title states={{ 'tsk_eng-118': 'hover' }} />,
  globals: { theme: 'dark' },
};

/**
 * A sync that failed: the one time the sidebar's footer speaks, with the error's colour and a
 * retry. A sync that went well shows nothing.
 */
export const SyncNeedsAttention: Story = {
  name: 'Tasks — quiet, sync failed',
  render: () => <QuietTasksPage sync="error" />,
  globals: { theme: 'dark' },
};

/**
 * A row's menu open (right-click on "Audit token storage"), its Status submenu out: the building
 * blocks in place, the overlay a step above the panel.
 */
export const RowMenu: Story = {
  name: "Tasks — quiet, a row's menu",
  render: () => (
    <QuietTasksPage
      states={{ 'tsk_eng-118': 'hover' }}
      overlay={
        <div className={styles.placed} style={{ left: 300, top: 366 }}>
          <TaskMenu />
          <StatusSubmenu />
        </div>
      }
    />
  ),
  globals: { theme: 'dark' },
};

/** A pill's picker: the project pill on "Audit token storage", in the light theme. */
export const PillPicker: Story = {
  name: "Tasks — quiet, a pill's picker (light)",
  render: () => (
    <QuietTasksPage
      states={{ 'tsk_eng-118': 'hover' }}
      overlay={
        <div className={styles.placed} style={{ right: 108, top: 376 }}>
          <ProjectPicker />
        </div>
      }
    />
  ),
  globals: { theme: 'light' },
};

/** New task (C): the create dialog, in the light theme. */
export const CreateTask: Story = {
  name: 'Tasks — quiet, creating a task (light)',
  render: () => (
    <QuietTasksPage
      windowOverlay={
        <div className={`${blocks.scrim} ${blocks.scrimCreate}`}>
          <CreateTaskDialog />
        </div>
      }
    />
  ),
  globals: { theme: 'light' },
};

/** Resting on the event pill of "Implement OAuth2 PKCE flow": its hover card. */
export const HoverCard: Story = {
  name: "Tasks — quiet, an event's hover card",
  render: () => (
    <QuietTasksPage
      overlay={
        <div className={styles.placed} style={{ right: 29, top: 122 }}>
          <EventHoverCard />
        </div>
      }
    />
  ),
  globals: { theme: 'dark' },
};

/** After moving three tasks to Trash, with a sync running: toasts at the bottom right. */
export const Toasts: Story = {
  name: 'Tasks — quiet, toasts',
  render: () => (
    <QuietTasksPage
      windowOverlay={
        <div className={`${blocks.toasts} ${blocks.placedToasts}`}>
          <QToast kind="working">Syncing Linear…</QToast>
          <QToast action="Undo" keys="⌘Z">
            3 tasks moved to Trash
          </QToast>
        </div>
      }
    />
  ),
  globals: { theme: 'dark' },
};

/**
 * "Implement OAuth2 PKCE flow" open in a sheet beside the list: a second panel, the page
 * narrowing beside it, the open row marked.
 */
export const Sheet: Story = {
  name: "Tasks — quiet, a task's sheet",
  render: () => <QuietTasksPage states={{ 'tsk_eng-124': 'hover' }} sheet={<TaskSheet />} />,
  globals: { theme: 'dark' },
};

/** The sheet in the light theme. */
export const SheetLight: Story = {
  ...Sheet,
  name: "Tasks — quiet, a task's sheet (light)",
  globals: { theme: 'light' },
};

/** ⌘K with "pkce" typed: the palette over a scrim, 120px from the window's top. */
export const Palette: Story = {
  name: 'Tasks — quiet, ⌘K',
  render: () => (
    <QuietTasksPage
      windowOverlay={
        <div className={`${blocks.scrim} ${blocks.scrimPalette}`}>
          <CommandPalette />
        </div>
      }
    />
  ),
  globals: { theme: 'dark' },
};

/** ⌘K in the light theme. */
export const PaletteLight: Story = {
  ...Palette,
  name: 'Tasks — quiet, ⌘K (light)',
  globals: { theme: 'light' },
};

/** A workspace with no tasks yet: the list's empty state where the rows would be. */
export const Empty: Story = {
  name: 'Tasks — quiet, no tasks yet',
  render: () => <QuietTasksPage noTasks />,
  globals: { theme: 'dark' },
};

/** Filters that match nothing: their own empty state, with Clear filters. */
export const EmptyFiltered: Story = {
  name: 'Tasks — quiet, nothing matches (light)',
  render: () => (
    <QuietTasksPage
      filters={[
        { field: 'Project', value: 'ML Platform' },
        { field: 'Priority', value: 'High' },
      ]}
    />
  ),
  globals: { theme: 'light' },
};

/** ⌘K finding nothing: it says so, then offers to create from the query. */
export const PaletteEmpty: Story = {
  name: 'Tasks — quiet, ⌘K with no results',
  render: () => (
    <QuietTasksPage
      windowOverlay={
        <div className={`${blocks.scrim} ${blocks.scrimPalette}`}>
          <PaletteNoResults />
        </div>
      }
    />
  ),
  globals: { theme: 'dark' },
};

/* ---------- the sidebar, second pass (QuietSidebarNext; docs: proposals/quiet/sidebar.md) ---------- */

const MEETING = { title: 'Daily standup', when: 'in 8 min · 9:30', color: 'green' } as const;

/**
 * The sidebar's second pass: the pages carry a quiet figure (tasks due today, the next meeting's
 * time), Working on (the tasks in progress) replaces Recents, and New sits beside the workspace.
 */
export const SidebarNext: Story = {
  name: 'Sidebar, second pass (dark)',
  render: () => <QuietTasksPage sidebar={<QuietSidebarNext hover="Notes" />} />,
  globals: { theme: 'dark' },
};

export const SidebarNextLight: Story = {
  name: 'Sidebar, second pass (light)',
  render: () => <QuietTasksPage sidebar={<QuietSidebarNext hover="Notes" />} />,
  globals: { theme: 'light' },
};

/** A meeting within 15 minutes: a card rises above the footer with Join, and goes once it starts. */
export const SidebarMeetingSoon: Story = {
  name: 'Sidebar, a meeting about to start',
  render: () => <QuietTasksPage sidebar={<QuietSidebarNext meeting={MEETING} />} />,
  globals: { theme: 'dark' },
};

export const SidebarMeetingSoonLight: Story = {
  name: 'Sidebar, a meeting about to start (light)',
  render: () => <QuietTasksPage sidebar={<QuietSidebarNext meeting={MEETING} />} />,
  globals: { theme: 'light' },
};

/** A Focus session running: its clock at Focus's end, in the accent, with a breathing dot. */
export const SidebarFocusRunning: Story = {
  name: 'Sidebar, Focus running',
  render: () => <QuietTasksPage sidebar={<QuietSidebarNext focus="18:42" />} />,
  globals: { theme: 'dark' },
};

/** Nothing in progress and nothing due: the figures go, and Working on says what it will hold. */
export const SidebarQuietDay: Story = {
  name: 'Sidebar, a quiet day',
  render: () => (
    <QuietTasksPage sidebar={<QuietSidebarNext due={0} nextAt="" idle sync="offline" />} />
  ),
  globals: { theme: 'dark' },
};
