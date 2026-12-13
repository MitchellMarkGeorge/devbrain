import { z } from 'zod';
import { addDaysToDateString, toDateString } from '@common/dates';
import { ProjectStatus } from '@common/types';
import type { ProjectId } from '@common/ids';
import type { ipc } from '@renderer/ipc';
import { tasksPageSearchSchema, type TasksSearch } from '@renderer/features/tasks/api/search';

// The projects routes' search params (docs/renderer/implementation-plan.md, "Search params"):
// snake case names and values, each `.optional().catch(undefined)`, so a bad value drops that one
// field back to its default rather than failing the page. No default is written into the URL.

const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

export const PROJECT_VIEWS = ['list', 'card'] as const;
export const PROJECT_STATUS_FILTERS = [
  'active',
  'all',
  'not_started',
  'on_hold',
  'completed',
] as const;
// when a project is due: before today (and not completed), in the next 7 or 30 days (today among
// them), or with no due date
export const PROJECT_DUE_FILTERS = ['overdue', 'week', 'month', 'none'] as const;
export const PROJECT_SORTS = ['due_date', 'created_at', 'updated_at', 'status'] as const;
/** How the All view's list is grouped: by status (the default), or not at all. */
export const PROJECT_GROUP_BYS = ['status', 'none'] as const;

export const projectsSearchSchema = z.object({
  view: optional(z.enum(PROJECT_VIEWS)),
  /** `active` (the default) is the projects in progress */
  status: optional(z.enum(PROJECT_STATUS_FILTERS)),
  sort: optional(z.enum(PROJECT_SORTS)),
  dir: optional(z.enum(['asc', 'desc'])),
  /** core's `origin`: synced from an integration, or not */
  source: optional(z.enum(['local', 'external'])),
  due: optional(z.enum(PROJECT_DUE_FILTERS)),
  /** the All view's grouping; `status` (the default) is left out */
  group_by: optional(z.enum(PROJECT_GROUP_BYS)),
});

export type ProjectsSearch = z.infer<typeof projectsSearchSchema>;
export type ProjectView = (typeof PROJECT_VIEWS)[number];
export type ProjectStatusFilter = (typeof PROJECT_STATUS_FILTERS)[number];
export type ProjectSortParam = (typeof PROJECT_SORTS)[number];
export type ProjectDueFilter = (typeof PROJECT_DUE_FILTERS)[number];
export type ProjectGroupBy = (typeof PROJECT_GROUP_BYS)[number];

/** What `projects.list` takes. */
export type ProjectListInput = NonNullable<Parameters<typeof ipc.projects.list.query>[0]>;

export const PROJECT_STATUS_OF: Record<Exclude<ProjectStatusFilter, 'all'>, ProjectStatus> = {
  active: ProjectStatus.ACTIVE,
  not_started: ProjectStatus.NOT_STARTED,
  on_hold: ProjectStatus.ON_HOLD,
  completed: ProjectStatus.COMPLETED,
};

const SORT_BY: Record<ProjectSortParam, 'dueDate' | 'createdAt' | 'updatedAt' | 'status'> = {
  due_date: 'dueDate',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  status: 'status',
};

// the soonest first for due dates, the newest first for times, Not started first for status
const DEFAULT_DIRECTION: Record<ProjectSortParam, 'asc' | 'desc'> = {
  due_date: 'asc',
  created_at: 'desc',
  updated_at: 'desc',
  status: 'asc',
};

/** The page's state, with every missing param filled with its default. */
export interface ResolvedProjectsSearch {
  view: ProjectView;
  status: ProjectStatusFilter;
  sort: ProjectSortParam;
  dir: 'asc' | 'desc';
  source: 'local' | 'external' | undefined;
  due: ProjectDueFilter | undefined;
  groupBy: ProjectGroupBy;
}

export function resolveProjectsSearch(search: ProjectsSearch): ResolvedProjectsSearch {
  const sort = search.sort ?? 'due_date';
  return {
    view: search.view ?? 'list',
    status: search.status ?? 'active',
    sort,
    dir: search.dir ?? DEFAULT_DIRECTION[sort],
    source: search.source,
    due: search.due,
    groupBy: search.group_by ?? 'status',
  };
}

/**
 * Whether a filter narrows the view (the empty state offers to clear it). The view (the status) is
 * not one of the filters.
 */
export function hasProjectFilters(search: ProjectsSearch): boolean {
  return search.source !== undefined || search.due !== undefined;
}

/** "Clear filters": every source and due date; the view stays. */
export const CLEAR_PROJECT_FILTERS: Partial<ProjectsSearch> = {
  source: undefined,
  due: undefined,
};

/** How many projects a page of `projects.list` asks for. */
export const PROJECTS_PAGE_SIZE = 100;

type ProjectFilter = NonNullable<ProjectListInput['filter']>;

/**
 * The due filter for a bucket, on the day `today` falls in (local time), as days (YYYY-MM-DD). Core
 * compares `dueBefore` and `dueAfter` strictly. "This week" is today and the six days after it,
 * "This month" today and the 29 after; overdue is before today, and not completed.
 */
export function projectDueFilter(due: ProjectDueFilter, today: Date): ProjectFilter {
  const day = (offset: number) => addDaysToDateString(toDateString(today), offset);
  switch (due) {
    case 'overdue':
      return { dueBefore: day(0), excludeCompleted: true };
    case 'week':
      return { dueAfter: day(-1), dueBefore: day(7) };
    case 'month':
      return { dueAfter: day(-1), dueBefore: day(30) };
    case 'none':
      return { noDueDate: true };
  }
}

/**
 * The list's input, as `projects.list` takes it, without the cursor; `today` is the day the Due
 * filter is on.
 */
export function projectListInput(resolved: ResolvedProjectsSearch, today: Date): ProjectListInput {
  const filter: ProjectFilter = {};
  if (resolved.status !== 'all') filter.status = PROJECT_STATUS_OF[resolved.status];
  if (resolved.source) filter.origin = resolved.source;
  if (resolved.due) Object.assign(filter, projectDueFilter(resolved.due, today));
  return {
    filter,
    sort: { sortBy: SORT_BY[resolved.sort], direction: resolved.dir },
    limit: PROJECTS_PAGE_SIZE,
  };
}

/**
 * Whether the page can group the projects: the list in the All view. Cards and a single status's
 * view are one list.
 */
export function canGroupProjects(resolved: ResolvedProjectsSearch): boolean {
  return resolved.status === 'all' && resolved.view === 'list';
}

/**
 * Whether the page draws the All view's groups, one per status: the list in the All view, unless
 * Display › Group by is None.
 */
export function isGroupedProjects(resolved: ResolvedProjectsSearch): boolean {
  return canGroupProjects(resolved) && resolved.groupBy === 'status';
}

/** The All view's groups, in order: the projects under way first. */
export const PROJECT_GROUPS = ['active', 'not_started', 'on_hold', 'completed'] as const;
export type ProjectGroup = (typeof PROJECT_GROUPS)[number];

/** A group's input: the list's, narrowed to the group's status. */
export function projectGroupInput(
  resolved: ResolvedProjectsSearch,
  status: ProjectGroup,
  today: Date,
): ProjectListInput {
  return projectListInput({ ...resolved, status }, today);
}

// ---------- the project page ----------

export const PROJECT_TABS = ['overview', 'tasks', 'notes'] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

/**
 * The project page's params: the tab (Overview by default), and on the Tasks tab the tasks
 * views' own (view, filters, sort, the board's sheet), all but the project, which is the page's.
 */
export const projectSearchSchema = tasksPageSearchSchema.omit({ project: true }).extend({
  tab: optional(z.enum(PROJECT_TABS)),
});

export type ProjectSearch = z.infer<typeof projectSearchSchema>;

/**
 * The Tasks tab's params as the tasks views read them: the page's, with its project fixed. It has
 * no views of its own (the row's views are the project's tabs), so it holds every task, completed
 * ones too, unless the URL says otherwise; the Filter's Status narrows it. Its group view groups by
 * status unless the URL says otherwise, as grouping by project makes one group.
 */
export function projectTasksSearch(search: ProjectSearch, projectId: ProjectId): TasksSearch {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { tab, ...tasks } = search;
  const groupBy =
    tasks.group_by === undefined || tasks.group_by === 'project' ? 'status' : tasks.group_by;
  return { ...tasks, status: tasks.status ?? 'all', group_by: groupBy, project: [projectId] };
}
