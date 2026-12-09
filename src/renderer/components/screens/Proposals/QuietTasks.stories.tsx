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
import { createPortal } from 'react-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Calendar,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  CircleHelp,
  Crosshair,
  ChevronRight,
  CircleDashed,
  CornerDownRight,
  Ellipsis,
  FileText,
  Flag,
  Folder,
  FolderInput,
  House,
  ListFilter,
  Plus,
  Settings,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { ScreenFrame, WORKSPACES } from '../Shell/AppFrame';
import {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarFooter,
  SidebarFooterActions,
  SidebarGroup,
  SidebarHeader,
  SidebarItem,
} from '../../shell/Sidebar';
import { SyncStatus, type SyncState } from '../../shell/SyncStatus';
import { useWorkspaceShell } from '../../shell/WorkspaceShell';
import { WorkspaceButton, WorkspaceSwitcher } from '../../shell/WorkspaceSwitcher';
import { StatusIcon } from '../../entities/StatusIcon';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { ProgressRing } from '../../ui/ProgressRing';
import { IconButton } from '../../ui/IconButton';
import { useFormat } from '../../lib/format';
import { resolveColor } from '../../types';
import { storyDay } from '../../lib/story-dates';
import type { TaskRowData } from '../../lists/TaskRow';
import { LIST_TASKS } from '../Tasks/data';
import { sampleLinear, sampleTask } from '../../lists/TaskRow/fixtures';
import type { TaskId } from '@common/ids';
import base from './QuietBase.module.css';
import styles from './QuietTasks.module.css';
import {
  CreateTaskDialog,
  EventHoverCard,
  ProjectPicker,
  CommandPalette,
  NoMatches,
  NoTasks,
  PaletteNoResults,
  QButton,
  QCheckbox,
  QToast,
  TaskSheet,
  StatusSubmenu,
  TaskMenu,
} from './QuietComponents';
import blocks from './QuietComponents.module.css';

const meta = {
  title: 'Proposals/Quiet/Tasks',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

type RowState = 'hover' | 'selected' | 'focus';

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

function DueDate({ task }: { task: TaskRowData }) {
  const { formatListDate } = useFormat();
  if (!task.dueDate) return <span />;
  const today = storyDay(0);
  const open = task.status !== TaskStatus.COMPLETED && task.status !== TaskStatus.CANCELLED;
  const tone =
    open && task.dueDate < today ? styles.overdue : open && task.dueDate === today && styles.today;
  return <span className={cx(styles.date, tone)}>{formatListDate(task.dueDate)}</span>;
}

/** A pill: the control surface at 22px. */
function Pill({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx(base.control, styles.pill, className)}>{children}</span>;
}

/**
 * One task on one quiet line: its status, then its title and, as pills, what it is and where it
 * sits (its source's key, its subtasks, its parent); its link and project at the end as pills,
 * then priority (only when it is high) and the date.
 *
 * A parent's subtask count is the pill that shows and hides its subtasks. A subtask shown under
 * its parent (`tree`) is indented one step, joined to it by a guide, and leaves out what it shares
 * with it: the parent pill and the project.
 */
function QuietRow({
  task,
  state,
  showProject = true,
  tree,
  expanded,
  onExpandedChange,
}: {
  task: TaskRowData;
  state?: RowState;
  showProject?: boolean;
  /** a subtask under its parent: `tee` when another follows it, `last` for the last */
  tree?: 'tee' | 'last';
  /** a parent's subtasks are shown under it (with `onExpandedChange`, the count toggles them) */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const done = task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED;
  const { link, external, project, parentTask } = task;
  const progress = task.subtaskProgress;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <div
      role="listitem"
      className={cx(styles.row, done && styles.done, tree && styles.sub)}
      data-state={state}
      tabIndex={-1}
    >
      {tree && <span className={tree === 'last' ? styles.elbow : styles.tee} aria-hidden />}
      {expanded && <span className={styles.stem} aria-hidden />}
      <span className={styles.rowCheck}>
        <QCheckbox checked={state === 'selected'} />
      </span>
      <span className={styles.status}>
        <StatusIcon status={task.status} size={14} />
      </span>
      <span className={styles.main}>
        <span className={styles.rowTitle}>{task.title}</span>
        {external && (
          // only Linear syncs tasks today; another provider brings its own mark
          <Pill className={styles.source}>
            <ProviderLogo provider="linear" size={12} />
            {external.key}
          </Pill>
        )}
        {progress &&
          (onExpandedChange ? (
            <button
              type="button"
              className={cx(base.control, styles.pill, styles.toggle)}
              aria-expanded={expanded}
              aria-label={`${progress.completed} of ${progress.total} subtasks done; ${
                expanded ? 'hide' : 'show'
              } subtasks`}
              onClick={() => onExpandedChange(!expanded)}
            >
              <ProgressRing value={progress.completed} total={progress.total} size={12} />
              {progress.completed}/{progress.total}
              <Chevron size={12} strokeWidth={1.75} />
            </button>
          ) : (
            <Pill>
              <ProgressRing value={progress.completed} total={progress.total} size={12} />
              {progress.completed}/{progress.total}
            </Pill>
          ))}
        {parentTask && !tree && (
          <Pill>
            <CornerDownRight size={12} strokeWidth={1.75} />
            {parentTask.title}
          </Pill>
        )}
      </span>
      <span className={styles.side}>
        {link && (
          <Pill>
            {link.type === 'event' ? (
              <Calendar size={12} strokeWidth={1.75} style={{ color: resolveColor(link.color) }} />
            ) : (
              <FileText size={12} strokeWidth={1.75} />
            )}
            {link.title}
          </Pill>
        )}
        {showProject && project && (
          <Pill>
            <span
              className={styles.dot}
              style={{ background: resolveColor(project.color, 'blue') }}
            />
            {project.title}
          </Pill>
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

const NAV = [
  { label: 'Home', icon: House },
  { label: 'Focus', icon: Crosshair },
  { label: 'Tasks', icon: CircleCheck },
  { label: 'Projects', icon: Folder },
  { label: 'Notes', icon: FileText },
  { label: 'Calendar', icon: Calendar },
] as const;

/**
 * The sidebar in the proposal: the workspace at its top, full width (out of the title bar, where
 * it shared the first column with the window's controls and was cut to "SurveyM…"); the pages,
 * the current one on a fill a step lighter than the canvas; Favorites, then Recents, both
 * collapsible; and the footer's actions. Labels are the sidebar's grey; an entity keeps its colour
 * on its glyph, as in a row (a status, a project's folder, an event's calendar). The sync line
 * shows only while a sync needs attention (`sync`): one that went well says nothing.
 */
function QuietSidebar({
  active = 'Tasks',
  sync,
}: {
  active?: (typeof NAV)[number]['label'];
  /** a sync that needs attention: anything but one that went well (syncing, failed, offline…) */
  sync?: Exclude<SyncState, 'synced'>;
}) {
  return (
    <Sidebar
      className={styles.sidebar}
      header={
        <SidebarHeader>
          <WorkspaceButton name="SurveyMonkey" color="green">
            <WorkspaceSwitcher workspaces={WORKSPACES} current="surveymonkey" />
          </WorkspaceButton>
        </SidebarHeader>
      }
    >
      <SidebarContent>
        <SidebarGroup>
          {NAV.map((page) => (
            <SidebarItem key={page.label} icon={page.icon} active={page.label === active}>
              {page.label}
            </SidebarItem>
          ))}
        </SidebarGroup>
        <SidebarGroup label="Favorites" collapsible defaultOpen>
          <SidebarItem icon={Folder} iconColor="amber">
            API Gateway v2
          </SidebarItem>
          <SidebarItem icon={CalendarDays} iconColor="green">
            Sprint Planning
          </SidebarItem>
          <SidebarItem icon={FileText}>Auth provider eval matrix</SidebarItem>
        </SidebarGroup>
        <SidebarGroup label="Recents" collapsible defaultOpen>
          <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
            Implement OAuth2 PKCE flow
          </SidebarItem>
          <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
            Refactor token refresh logic
          </SidebarItem>
          <SidebarItem icon={CalendarDays} iconColor="green">
            Mitchell / Jesse 1:1
          </SidebarItem>
          <SidebarItem icon={Folder} iconColor="blue">
            Auth Overhaul
          </SidebarItem>
          <SidebarItem icon={FileText}>PKCE design notes</SidebarItem>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        {sync && (
          <SyncStatus state={sync} lastSynced="2 min ago" retryAt="9:15 AM" onRetry={() => {}} />
        )}
        <SidebarFooterActions>
          <SidebarAction icon={Trash2} label="Trash" tooltipSide="top" />
          <SidebarAction icon={Settings} label="Settings" tooltipSide="top" />
          <SidebarAction icon={CircleHelp} label="Help" shortcut="?" tooltipSide="top" />
        </SidebarFooterActions>
      </SidebarFooter>
    </Sidebar>
  );
}

/**
 * A sheet docked beside the page: portalled into the shell's sheet column, as `ui/Sheet` is, which
 * opens to its width and narrows the page.
 */
function DockedSheet({ children }: { children: ReactNode }) {
  const { sheetContainer } = useWorkspaceShell();
  if (!sheetContainer) return null;
  return createPortal(
    <div data-sheet="" data-open="" style={{ height: '100%' }}>
      {children}
    </div>,
    sheetContainer,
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
  filters = [],
  title = false,
  sync,
  overlay,
  windowOverlay,
  sheet,
  noTasks = false,
}: {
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
      <ScreenFrame title="Tasks" sidebar={<QuietSidebar sync={sync} />} workspace={null}>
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
          {selected > 0 && <SelectionBar count={selected} />}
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
