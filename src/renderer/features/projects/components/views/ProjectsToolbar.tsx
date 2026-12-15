import {
  Calendar,
  Circle,
  Alert,
  None,
  Time,
  Synced,
  Cards,
  List,
  type IconComponent,
  Created,
} from '@renderer/components/ui/icons';
import {
  ListDisplay,
  ListFilterButton,
  ListFilterRow,
  type ListFilterField,
  PageToolbar,
  ToggleGroup,
  type ListToolbarOption,
} from '@renderer/components';
import styles from './ProjectsView.module.css';
import {
  canGroupProjects,
  PROJECT_DUE_FILTERS,
  PROJECT_SORTS,
  type ProjectDueFilter,
  type ProjectGroupBy,
  type ProjectSortParam,
  type ProjectStatusFilter,
  type ProjectView,
  type ProjectsSearch,
  type ResolvedProjectsSearch,
} from '../../api/search';

type SetSearch = (patch: Partial<ProjectsSearch>) => void;

export const PROJECT_STATUS_FILTER_LABELS: Record<ProjectStatusFilter, string> = {
  active: 'Active',
  all: 'All',
  not_started: 'Not started',
  on_hold: 'On hold',
  completed: 'Completed',
};

export const PROJECT_SORT_LABELS: Record<ProjectSortParam, string> = {
  due_date: 'Due date',
  status: 'Status',
  updated_at: 'Last updated',
  created_at: 'Created',
};
export const PROJECT_DUE_LABELS: Record<ProjectDueFilter, string> = {
  overdue: 'Overdue',
  week: 'This week',
  month: 'This month',
  none: 'No due date',
};
const DUE_ICONS: Record<ProjectDueFilter, IconComponent> = {
  overdue: Alert,
  week: Calendar,
  month: Calendar,
  none: None,
};
const SORT_ICONS: Record<ProjectSortParam, IconComponent> = {
  due_date: Calendar,
  status: Circle,
  updated_at: Time,
  created_at: Created,
};

// the views, as plain words: Active (the default), each other status, then All
const VIEW_OPTIONS = (['active', 'not_started', 'on_hold', 'completed', 'all'] as const).map(
  (status) => ({ value: status, label: PROJECT_STATUS_FILTER_LABELS[status] }),
);

const SORT_OPTIONS: ListToolbarOption<ProjectSortParam>[] = PROJECT_SORTS.map((sort) => ({
  value: sort,
  label: PROJECT_SORT_LABELS[sort],
  icon: SORT_ICONS[sort],
}));

// None first, as every list's Group by
const GROUP_BY_OPTIONS: ListToolbarOption<ProjectGroupBy>[] = [
  { value: 'none', label: 'None', icon: None },
  { value: 'status', label: 'Status', icon: Circle },
];

const LAYOUTS: ListToolbarOption<ProjectView>[] = [
  { value: 'list', label: 'List', icon: List },
  { value: 'card', label: 'Cards', icon: Cards },
];

/**
 * The fields the projects can be filtered by, with what the URL filters them to: when a project is
 * due, and its source. The filters' row and the Filter button (`ProjectsHeader`) both draw them.
 */
function useProjectFilterFields(
  resolved: ResolvedProjectsSearch,
  setSearch: SetSearch,
): { fields: ListFilterField[]; clear: () => void } {
  const fields: ListFilterField[] = [
    {
      id: 'due',
      label: 'Due',
      icon: Calendar,
      options: PROJECT_DUE_FILTERS.map((due) => ({
        value: due,
        label: PROJECT_DUE_LABELS[due],
        icon: DUE_ICONS[due],
        // overdue in its tone, in the menu and the chip
        color: due === 'overdue' ? 'var(--status-overdue)' : undefined,
      })),
      value: resolved.due,
      onChange: (due) => setSearch({ due: due as ProjectDueFilter | undefined }),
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
  ];
  return { fields, clear: () => setSearch({ source: undefined, due: undefined }) };
}

/**
 * The projects page's header, as the tasks page's (`TasksHeader`): which projects are shown, as
 * views in plain words (Active, Not started, On hold, Completed, All), then Filter and Display at
 * the end; under them, only while any are set, the filters as chips (`ListFilterRow`). No title:
 * the title bar names the page.
 */
export function ProjectsHeader({
  resolved,
  setSearch,
}: {
  resolved: ResolvedProjectsSearch;
  setSearch: SetSearch;
}) {
  const { fields, clear } = useProjectFilterFields(resolved, setSearch);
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
            // Active is the default, so it leaves the URL
            onValueChange={(status) =>
              setSearch({
                status: status === 'active' ? undefined : (status as ProjectStatusFilter),
              })
            }
          />
        }
        end={
          <>
            <ListFilterButton fields={fields} onClear={clear} />
            <ListDisplay
              compact
              layout={{
                options: LAYOUTS,
                value: resolved.view,
                // the list is the default, so it leaves the URL
                onChange: (view) => setSearch({ view: view === 'list' ? undefined : view }),
              }}
              sort={{
                options: SORT_OPTIONS,
                value: resolved.sort,
                // a new sort takes its own natural order
                onChange: (sort) => setSearch({ sort, dir: undefined }),
                dir: resolved.dir,
                onDirChange: (dir) => setSearch({ dir }),
              }}
              // only All's list has more than one status to group by
              groupBy={
                canGroupProjects(resolved)
                  ? {
                      options: GROUP_BY_OPTIONS,
                      value: resolved.groupBy,
                      // by status is the default, so it leaves the URL
                      onChange: (groupBy) =>
                        setSearch({ group_by: groupBy === 'status' ? undefined : groupBy }),
                    }
                  : undefined
              }
            />
          </>
        }
      />
      <div className={styles.filterRow}>
        <ListFilterRow fields={fields} onClear={clear} />
      </div>
    </div>
  );
}
