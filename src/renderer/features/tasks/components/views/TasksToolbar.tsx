import {
  Calendar,
  Scheduled,
  NotScheduled,
  Priority,
  Circle,
  Alert,
  Status,
  None,
  Time,
  Focus,
  Synced,
  Projects,
  Board,
  List,
  Add,
  type IconComponent,
  Created,
} from '@renderer/components/ui/icons';
import { useSuspenseQuery } from '@tanstack/react-query';
import {
  Button,
  ListDisplay,
  ListFilterButton,
  ListFilterRow,
  ListFilters,
  ListStatusChip,
  PageToolbar,
  ProjectGlyph,
  PriorityIcon,
  StatusIcon,
  ToggleGroup,
  useFormat,
  useWorkspaceShell,
  type ListFilterField,
  type ListToolbarOption,
} from '@renderer/components';
import type { AppSettings } from '@common/types';
import { trpc } from '@renderer/ipc';
import { useCreateTask } from '../../hooks/use-create-task';
import { useProjectOptions } from '../../hooks/use-project-options';
import { useTasksSearch } from '../../hooks/use-tasks-search';
import styles from './TasksView.module.css';
import { listParam } from '@renderer/shared/lib/search-params';
import {
  CLEAR_FILTERS,
  DUE_FILTERS,
  focusPeriodLabel,
  GROUP_BYS,
  TASKS_PAGE_GROUP_BYS,
  PRIORITY_FILTERS,
  PRIORITY_OF,
  resolveTasksSearch,
  SORTS,
  STATUS_FILTERS,
  STATUS_OF,
  STATUS_SCOPES,
  type DueFilter,
  type GroupBy,
  type PriorityFilter,
  type ProjectFilter,
  type ResolvedTasksSearch,
  type ScheduledFilter,
  type SortParam,
  type StatusFilter,
  type StatusScope,
  type TasksSearch,
} from '../../api/search';

type SetSearch = (patch: Partial<TasksSearch>) => void;

export const STATUS_SCOPE_LABELS: Record<StatusScope, string> = {
  open: 'Open',
  upcoming: 'Upcoming',
  completed: 'Completed',
  all: 'All',
};
export const STATUS_FILTER_LABELS: Record<StatusFilter, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
export const PRIORITY_FILTER_LABELS: Record<PriorityFilter, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  none: 'No priority',
};
export const DUE_FILTER_LABELS: Record<DueFilter, string> = {
  overdue: 'Overdue',
  today: 'Today',
  week: 'This week',
  none: 'No due date',
};
const DUE_ICONS: Record<DueFilter, IconComponent> = {
  overdue: Alert,
  today: Calendar,
  week: Calendar,
  none: None,
};
export const SORT_LABELS: Record<SortParam, string> = {
  priority: 'Priority',
  due_date: 'Due date',
  status: 'Status',
  updated_at: 'Last updated',
  created_at: 'Created',
};
const SORT_ICONS: Record<SortParam, IconComponent> = {
  priority: Priority,
  due_date: Calendar,
  status: Circle,
  updated_at: Time,
  created_at: Created,
};
export const GROUP_BY_LABELS: Record<GroupBy, string> = {
  focus: 'Focus',
  project: 'Project',
  status: 'Status',
  priority: 'Priority',
  due: 'Due date',
};
const GROUP_BY_ICONS: Record<GroupBy, IconComponent> = {
  focus: Focus,
  project: Projects,
  status: Circle,
  priority: Priority,
  due: Calendar,
};

// the views, as plain words
const VIEW_OPTIONS = STATUS_SCOPES.map((status) => ({
  value: status,
  label: STATUS_SCOPE_LABELS[status],
}));

const SORT_OPTIONS: ListToolbarOption<SortParam>[] = SORTS.map((sort) => ({
  value: sort,
  label: SORT_LABELS[sort],
  icon: SORT_ICONS[sort],
}));

type FocusPeriodSetting = AppSettings['tasks']['focusPeriod'];
export const FOCUS_PERIOD_LABELS: Record<FocusPeriodSetting, string> = {
  '7days': 'Next 7 days',
  '14days': 'Next 14 days',
  week: 'This week',
};
const FOCUS_PERIOD_OPTIONS: ListToolbarOption<FocusPeriodSetting>[] = (
  ['7days', '14days', 'week'] as const
).map((period) => ({ value: period, label: FOCUS_PERIOD_LABELS[period] }));

const NO_GROUPING = { value: 'none' as const, label: 'None', icon: None };

const LAYOUTS: ListToolbarOption<'list' | 'board'>[] = [
  { value: 'list', label: 'List', icon: List },
  { value: 'board', label: 'Board', icon: Board },
];

/**
 * The fields the tasks can be filtered by, with what the URL filters them to: status (within the
 * view; not on the Focus page, whose period decides), priority, due, source, scheduled and project.
 * Status, priority and project hold several values, the others one. A project's Tasks tab has its
 * project fixed: no Project filter. The filters' row (`TasksHeader`) and the Filter button
 * (`TasksToolbarEnd`) both draw them.
 */
function useTaskFilterFields(
  resolved: ResolvedTasksSearch,
  setSearch: SetSearch,
): { fields: ListFilterField[]; clear: () => void } {
  const { project: fixedProject } = useTasksSearch();
  const projects = useProjectOptions();
  const fields: ListFilterField[] = [];
  if (resolved.scope !== 'focus') {
    fields.push({
      id: 'status',
      label: 'Status',
      icon: Status,
      options: STATUS_FILTERS.map((status) => ({
        value: status,
        label: STATUS_FILTER_LABELS[status],
        icon: <StatusIcon status={STATUS_OF[status]} />,
      })),
      multiple: true,
      value: resolved.statuses,
      onChange: (statuses) => setSearch({ statuses: listParam(statuses as StatusFilter[]) }),
    });
  }
  fields.push(
    {
      id: 'priority',
      label: 'Priority',
      icon: Priority,
      options: PRIORITY_FILTERS.map((priority) => ({
        value: priority,
        label: PRIORITY_FILTER_LABELS[priority],
        icon: <PriorityIcon priority={PRIORITY_OF[priority]} />,
      })),
      multiple: true,
      value: resolved.priority,
      onChange: (priority) => setSearch({ priority: listParam(priority as PriorityFilter[]) }),
    },
    {
      id: 'due',
      label: 'Due',
      icon: Calendar,
      options: DUE_FILTERS.map((due) => ({
        value: due,
        label: DUE_FILTER_LABELS[due],
        icon: DUE_ICONS[due],
      })),
      value: resolved.due,
      onChange: (due) => setSearch({ due: due as DueFilter | undefined }),
    },
    {
      id: 'source',
      label: 'Source',
      icon: Synced,
      options: [
        { value: 'local', label: 'Local', icon: Circle },
        { value: 'external', label: 'Synced', icon: Synced },
      ],
      value: resolved.source,
      onChange: (source) => setSearch({ source: source as 'local' | 'external' | undefined }),
    },
    {
      id: 'scheduled',
      label: 'Scheduled',
      icon: Scheduled,
      options: [
        { value: 'yes', label: 'Scheduled', icon: Scheduled },
        { value: 'no', label: 'Not scheduled', icon: NotScheduled },
      ],
      value: resolved.scheduled,
      onChange: (scheduled) => setSearch({ scheduled: scheduled as ScheduledFilter | undefined }),
    },
  );
  if (!fixedProject) {
    fields.push({
      id: 'project',
      label: 'Project',
      icon: Projects,
      search: 'Search projects…',
      options: [
        ...projects.map((project) => ({
          value: project.id,
          label: project.name,
          icon: <ProjectGlyph color={project.color} />,
        })),
        { value: 'none', label: 'No project', icon: None },
      ],
      multiple: true,
      value: resolved.project,
      onChange: (project) => setSearch({ project: listParam(project as ProjectFilter[]) }),
    });
  }

  // the view is not one of the filters: Clear keeps it
  return { fields, clear: () => setSearch(CLEAR_FILTERS) };
}

/**
 * Which tasks the Focus page holds: its period as views in plain words (Next 7 days, Next 14 days,
 * This week), where the tasks page has Status, with the period's days beside them, then a chip per
 * filter that is set. The page opens on the Focus period setting (Settings › Tasks); a view changes
 * it for this page, in its URL.
 */
function FocusToolbarStart({
  resolved,
  setSearch,
}: {
  resolved: ResolvedTasksSearch;
  setSearch: SetSearch;
}) {
  const compact = useWorkspaceShell().size === 'compact';
  const { now } = useFormat();
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const defaultPeriod = settings.tasks.focusPeriod;
  const { fields, clear } = useTaskFilterFields(resolved, setSearch);
  const { period } = resolved.focusPeriod;
  return (
    <>
      <ToggleGroup
        variant="views"
        aria-label="Period"
        value={period}
        items={FOCUS_PERIOD_OPTIONS}
        // the default leaves the URL, so it goes on following the setting
        onValueChange={(value: string) => {
          const next = value as FocusPeriodSetting;
          setSearch({ period: next === defaultPeriod ? undefined : next });
        }}
      />
      {!compact && (
        <span className={styles.period} data-testid="focus-period-days">
          {focusPeriodLabel(now, resolved.focusPeriod)}
        </span>
      )}
      <ListFilters fields={fields} onClear={clear} />
    </>
  );
}

/**
 * The views' header: which tasks are shown, as views in plain words (Open, Upcoming, Completed,
 * All; the default follows "Show completed tasks", and leaves the URL), then Filter and Display at
 * the end; under them, only while any are set, the filters as chips (`ListFilterRow`). No title:
 * the title bar names the page. The Focus page keeps its Period chip and one-line filters until it
 * gets its own views.
 */
export function TasksHeader({
  resolved,
  setSearch,
}: {
  resolved: ResolvedTasksSearch;
  setSearch: SetSearch;
}) {
  if (resolved.scope === 'focus') {
    return (
      <PageToolbar
        start={<FocusToolbarStart resolved={resolved} setSearch={setSearch} />}
        end={<TasksToolbarEnd resolved={resolved} setSearch={setSearch} />}
      />
    );
  }
  return <StatusHeader resolved={resolved} setSearch={setSearch} />;
}

function StatusHeader({
  resolved,
  setSearch,
}: {
  resolved: ResolvedTasksSearch;
  setSearch: SetSearch;
}) {
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  // the view the page shows with none in the URL: Open, or All with completed tasks shown
  const defaultStatus = resolveTasksSearch({}, settings).status;
  const { fields, clear } = useTaskFilterFields(resolved, setSearch);
  const filtered = fields.some((field) =>
    field.multiple ? field.value.length > 0 : field.value !== undefined,
  );
  return (
    <div className={styles.header} data-filtered={filtered ? '' : undefined}>
      <PageToolbar
        className={styles.toolbar}
        start={
          <ToggleGroup
            variant="views"
            aria-label="View"
            items={VIEW_OPTIONS}
            value={resolved.status}
            onValueChange={(status) =>
              // the default leaves the URL, so it goes on following the setting
              setSearch({ status: status === defaultStatus ? undefined : (status as StatusScope) })
            }
          />
        }
        end={<TasksToolbarEnd resolved={resolved} setSearch={setSearch} quiet />}
      />
      <div className={styles.filterRow}>
        <ListFilterRow fields={fields} onClear={clear} />
      </div>
    </div>
  );
}

/**
 * The Filter button, which adds and changes the filters, then how the tasks are drawn: Display (List or Board; in the list, the grouping and the sort). On a
 * project's Tasks tab, New Task too, which files the task in the project; elsewhere the title
 * bar's New creates one.
 */
export function TasksToolbarEnd({
  resolved,
  setSearch,
  quiet = false,
}: {
  resolved: ResolvedTasksSearch;
  setSearch: SetSearch;
  /** the Quiet header's: Display is its label alone */
  quiet?: boolean;
}) {
  const compact = useWorkspaceShell().size === 'compact' || quiet;
  const { search, project: fixedProject } = useTasksSearch();
  const focus = resolved.scope === 'focus';
  const createTask = useCreateTask();
  const board = resolved.view === 'board';
  // within one project, grouping by project makes one group; Focus is the Focus page's grouping
  // alone, where it comes first and None last
  const groupBys: readonly GroupBy[] = focus
    ? GROUP_BYS
    : TASKS_PAGE_GROUP_BYS.filter((groupBy) => !fixedProject || groupBy !== 'project');
  const { fields, clear } = useTaskFilterFields(resolved, setSearch);
  return (
    <>
      <ListFilterButton fields={fields} onClear={clear} />
      <ListDisplay
        compact={compact}
        layout={{
          options: LAYOUTS,
          value: board ? 'board' : 'list',
          onChange: (layout) =>
            setSearch({
              // back from the board to the list as it was: grouped, if the URL still says how
              // (the Focus page keeps its grouping, None too, in `group_by`: its `view` is the
              // board's alone)
              view: layout === 'board' ? 'board' : search.group_by || focus ? 'group' : 'list',
              sheet: undefined,
            }),
        }}
        groupBy={
          board
            ? undefined
            : {
                options: [
                  ...(focus ? [] : [NO_GROUPING]),
                  ...groupBys.map((groupBy) => ({
                    value: groupBy,
                    label: GROUP_BY_LABELS[groupBy],
                    icon: GROUP_BY_ICONS[groupBy],
                  })),
                  ...(focus ? [NO_GROUPING] : []),
                ],
                value: resolved.view === 'group' ? resolved.groupBy : 'none',
                // the URL's `view` stays list or group: a grouped list is the group view
                onChange: (groupBy: GroupBy | 'none') =>
                  setSearch(
                    groupBy === 'none'
                      ? { view: 'list', group_by: undefined }
                      : { view: 'group', group_by: groupBy },
                  ),
              }
        }
        sort={
          board
            ? undefined
            : {
                options: SORT_OPTIONS,
                value: resolved.sort,
                // a new sort takes its own natural order
                onChange: (sort) => setSearch({ sort, dir: undefined }),
                dir: resolved.dir,
                onDirChange: (dir) => setSearch({ dir }),
              }
        }
        note={board ? 'The board groups tasks by status.' : undefined}
      />
      {fixedProject && (
        <Button icon={Add} onClick={() => createTask({ defaults: { projectId: fixedProject } })}>
          New Task
        </Button>
      )}
    </>
  );
}
