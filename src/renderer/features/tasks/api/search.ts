import { z } from 'zod';
import { DateTime } from 'luxon';
import { isId, type ProjectId, type TaskId } from '@common/ids';
import { addDaysToDateString, fromDateString, periodBefore, toDateString } from '@common/dates';
import { TaskPriority, TaskStatus, type AppSettings, type FocusBucket } from '@common/types';
import type { ipc } from '@renderer/ipc';
import { multiParam } from '@renderer/shared/lib/search-params';
import { sheetParam } from '@renderer/shared/lib/sheet';

// The tasks page's search params (docs/renderer/implementation-plan.md, "Search params"): snake
// case names and values, each `.optional().catch(undefined)`, so a bad value drops that one field
// back to its default rather than failing the page. A missing param means "the setting's default",
// read at render (`resolveTasksSearch`), so no default is ever written into the URL.
//
// Priority and project hold several values, "any of these" (`multiParam`): a list in the URL, or
// one value alone, as links from before they could hold several have it. Due and source hold one.

const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

const projectId = z.custom<ProjectId>((value) => isId('project', value), 'Not a project id');

export const TASK_VIEWS = ['list', 'group', 'board'] as const;
// focus: what you are working on now (core's FocusBucket). It is the Focus page's grouping
// alone, and its default: the tasks page and a project's Tasks tab have none (TASKS_PAGE_GROUP_BYS)
export const GROUP_BYS = ['focus', 'project', 'status', 'priority', 'due'] as const;
export const TASKS_PAGE_GROUP_BYS = ['project', 'status', 'priority', 'due'] as const;
// the Focus page's period, when it is not the setting's (`tasks.focusPeriod`)
export const FOCUS_PERIODS = ['7days', '14days', 'week'] as const;
export const SORTS = ['priority', 'due_date', 'status', 'created_at', 'updated_at'] as const;
// the page's views: which tasks it shows before any filter. Upcoming is open and due after today
export const STATUS_SCOPES = ['open', 'upcoming', 'completed', 'all'] as const;
// the Status filter's values, which narrow a view to some statuses
export const STATUS_FILTERS = ['not_started', 'in_progress', 'completed', 'cancelled'] as const;
// none: synced tasks whose provider has no priority set
export const PRIORITY_FILTERS = ['high', 'medium', 'low', 'none'] as const;
export const DUE_FILTERS = ['overdue', 'today', 'week', 'none'] as const;
export const SOURCE_FILTERS = ['local', 'external'] as const;
// yes: time scheduled that has not ended (the tasks a row draws the scheduled pill on); no: none
export const SCHEDULED_FILTERS = ['yes', 'no'] as const;

/** What the board's sheet shows. */
export const TASKS_SHEET_KINDS = ['task'] as const;

export const tasksSearchSchema = z.object({
  view: optional(z.enum(TASK_VIEWS)),
  /** the group view's grouping; project by default */
  group_by: optional(z.enum(GROUP_BYS)),
  sort: optional(z.enum(SORTS)),
  dir: optional(z.enum(['asc', 'desc'])),
  /**
   * The view: `open` hides completed and cancelled tasks, `upcoming` shows the open ones due after
   * today; the default follows `showCompletedTasks`
   */
  status: optional(z.enum(STATUS_SCOPES)),
  /** the Status filter: the tasks in any of these statuses, within the view */
  statuses: multiParam(z.enum(STATUS_FILTERS)),
  priority: multiParam(z.enum(PRIORITY_FILTERS)),
  /** the tasks of any of these projects, `none` being the tasks in no project */
  project: multiParam(z.union([projectId, z.literal('none')])),
  due: optional(z.enum(DUE_FILTERS)),
  /** core's `origin`: synced from an integration, or not */
  source: optional(z.enum(SOURCE_FILTERS)),
  /** whether the task has time scheduled that has not ended */
  scheduled: optional(z.enum(SCHEDULED_FILTERS)),
  /** the Focus page's period; the Focus period setting by default. The Focus page's alone */
  period: optional(z.enum(FOCUS_PERIODS)),
  /** the task in the board's sheet */
  sheet: sheetParam(TASKS_SHEET_KINDS),
});

export type TasksSearch = z.infer<typeof tasksSearchSchema>;

/**
 * The tasks page's own params, and a project's Tasks tab's: the tasks views', without the Focus
 * grouping and period, which have a page of their own. `group_by=focus` in its URL is dropped, like any value it doesn't know.
 */
export const tasksPageSearchSchema = tasksSearchSchema.omit({ period: true }).extend({
  group_by: optional(z.enum(TASKS_PAGE_GROUP_BYS)),
});

/**
 * The Focus page's search params: the tasks page's filters and sort, `view=board` for its board,
 * `group_by` for a grouping other than Focus (`none` for the flat list) and `period` for a period
 * other than the setting's. The period decides which tasks it holds, open and completed, so it
 * has no `status`.
 */
export const focusSearchSchema = tasksSearchSchema.omit({ status: true, statuses: true }).extend({
  view: optional(z.literal('board')),
  group_by: optional(z.enum([...TASKS_PAGE_GROUP_BYS, 'none'])),
});

export type FocusSearch = z.infer<typeof focusSearchSchema>;

/**
 * The Focus page's params as the tasks views read them: the board, or the list, grouped by Focus
 * unless the URL says how, or flat when it says `none`.
 */
export function focusTasksSearch(search: FocusSearch): TasksSearch {
  const { group_by, ...rest } = search;
  return {
    ...rest,
    view: search.view ?? (group_by === 'none' ? 'list' : 'group'),
    group_by: group_by === 'none' ? undefined : (group_by ?? 'focus'),
  };
}

/** The task page's search params: its task note, open in the sheet. */
export const TASK_PAGE_SHEET_KINDS = ['note'] as const;
export const taskPageSearchSchema = z.object({ sheet: sheetParam(TASK_PAGE_SHEET_KINDS) });

export type TaskPageSearch = z.infer<typeof taskPageSearchSchema>;
export type TaskView = (typeof TASK_VIEWS)[number];
export type GroupBy = (typeof GROUP_BYS)[number];
export type SortParam = (typeof SORTS)[number];
export type StatusScope = (typeof STATUS_SCOPES)[number];
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export type PriorityFilter = (typeof PRIORITY_FILTERS)[number];
export type DueFilter = (typeof DUE_FILTERS)[number];
export type SourceFilter = (typeof SOURCE_FILTERS)[number];
export type ScheduledFilter = (typeof SCHEDULED_FILTERS)[number];
/** A project filter's value: a project, or `none` for the tasks (or notes) in no project. */
export type ProjectFilter = ProjectId | 'none';

/** What `tasks.list` takes. */
export type TaskListInput = NonNullable<Parameters<typeof ipc.tasks.list.query>[0]>;
export type TaskFilter = NonNullable<TaskListInput['filter']>;
export type TaskSort = NonNullable<TaskListInput['sort']>;

const SORT_BY: Record<SortParam, TaskSort['sortBy']> = {
  priority: 'priority',
  due_date: 'dueDate',
  status: 'status',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
};

const SORT_PARAM: Record<AppSettings['tasks']['defaultSort'], SortParam> = {
  priority: 'priority',
  dueDate: 'due_date',
  status: 'status',
};

export const STATUS_OF: Record<StatusFilter, TaskStatus> = {
  not_started: TaskStatus.NOT_STARTED,
  in_progress: TaskStatus.IN_PROGRESS,
  completed: TaskStatus.COMPLETED,
  cancelled: TaskStatus.CANCELLED,
};

export const PRIORITY_OF: Record<PriorityFilter, TaskPriority> = {
  high: TaskPriority.HIGH,
  medium: TaskPriority.MEDIUM,
  low: TaskPriority.LOW,
  none: TaskPriority.NONE,
};

// what a sort reads best in, when the URL doesn't say: the most urgent first for priority, the
// soonest first for dates, the newest first for times
const DEFAULT_DIRECTION: Record<SortParam, 'asc' | 'desc'> = {
  priority: 'desc',
  due_date: 'asc',
  status: 'asc',
  created_at: 'desc',
  updated_at: 'desc',
};

/** The Focus period setting, and the week's first day, which "This week" ends before. */
export interface FocusPeriod {
  period: AppSettings['tasks']['focusPeriod'];
  firstDayOfWeek: AppSettings['calendar']['firstDayOfWeek'];
}

/** What narrows the tasks views before any filter: the Focus page's tasks. */
export type TasksScope = 'focus';

/** The settings the tasks views read their defaults from. */
export type TasksSettings = Pick<AppSettings, 'tasks'> & {
  calendar: Pick<AppSettings['calendar'], 'firstDayOfWeek'>;
};

/**
 * The page's state, with every missing param filled from the settings. A filter that holds several
 * values is a list, empty when it is not set.
 */
export interface ResolvedTasksSearch {
  view: TaskView;
  groupBy: GroupBy;
  sort: SortParam;
  dir: 'asc' | 'desc';
  status: StatusScope;
  statuses: readonly StatusFilter[];
  priority: readonly PriorityFilter[];
  project: readonly ProjectFilter[];
  due: DueFilter | undefined;
  source: SourceFilter | undefined;
  scheduled: ScheduledFilter | undefined;
  /** the days the Focus page covers: the URL's period, or the Focus period setting */
  focusPeriod: FocusPeriod;
  /**
   * `focus` on the Focus page, which holds only the Focus period's set: the tasks of the Focus
   * grouping's four groups, however the page arranges them. Elsewhere the views hold every task the filters let through.
   */
  scope?: TasksScope;
  /** the task in the sheet: the board's alone, so the other views read none */
  sheet: TaskId | undefined;
}

export function resolveTasksSearch(
  search: TasksSearch,
  settings: TasksSettings,
  scope?: TasksScope,
): ResolvedTasksSearch {
  const sort = search.sort ?? SORT_PARAM[settings.tasks.defaultSort];
  const view = search.view ?? settings.tasks.defaultView;
  return {
    view,
    groupBy: search.group_by ?? 'project',
    sort,
    dir: search.dir ?? DEFAULT_DIRECTION[sort],
    // the Focus page has no status filter: its period decides which tasks it holds, completed
    // ones among them (`taskFilterOf`)
    status:
      scope === 'focus'
        ? 'all'
        : (search.status ?? (settings.tasks.showCompletedTasks ? 'all' : 'open')),
    statuses: search.statuses ?? [],
    priority: search.priority ?? [],
    project: search.project ?? [],
    due: search.due,
    source: search.source,
    scheduled: search.scheduled,
    focusPeriod: {
      period: search.period ?? settings.tasks.focusPeriod,
      firstDayOfWeek: settings.calendar.firstDayOfWeek,
    },
    scope,
    sheet: view === 'board' ? search.sheet : undefined,
  };
}

/**
 * Whether any filter narrows the list (the "no results" state offers to clear them). The view is
 * not one: an empty view says so in its own words.
 */
export function hasFilters(search: TasksSearch): boolean {
  return (
    search.statuses !== undefined ||
    search.priority !== undefined ||
    search.project !== undefined ||
    search.due !== undefined ||
    search.source !== undefined ||
    search.scheduled !== undefined
  );
}

/** The change that removes every filter (the view, sort and sheet kept): "Clear filters". */
export const CLEAR_FILTERS: Partial<TasksSearch> = {
  statuses: undefined,
  priority: undefined,
  project: undefined,
  due: undefined,
  source: undefined,
  scheduled: undefined,
};

/**
 * The `dueBefore`/`dueOn`/`dueAfter` filter for a due bucket, on the day `today` falls in (local
 * time), as days (YYYY-MM-DD). Core compares `dueBefore` and `dueAfter` strictly. "This week" is
 * today and the six days after it; overdue is before today, and open only; earlier is before today,
 * and closed only: a finished task is not overdue.
 */
export function dueFilter(
  due: DueFilter | 'later' | 'this_week_after_today' | 'earlier',
  today: Date,
): TaskFilter {
  const day = (offset: number) => addDaysToDateString(toDateString(today), offset);
  switch (due) {
    case 'overdue':
      return { dueBefore: day(0), excludeClosed: true };
    case 'earlier':
      return { dueBefore: day(0), onlyClosed: true };
    case 'today':
      return { dueOn: day(0) };
    case 'week':
      return { dueAfter: day(-1), dueBefore: day(7) };
    case 'this_week_after_today':
      return { dueAfter: day(0), dueBefore: day(7) };
    case 'later':
      return { dueAfter: day(6) };
    case 'none':
      return { noDueDate: true };
  }
}

/**
 * The last day of the Focus period that starts on the day `today` falls in: the sixth or the
 * thirteenth day after it, or the last day of its week (today itself, on that day).
 */
export function focusPeriodEnd(today: Date, { period, firstDayOfWeek }: FocusPeriod): Date {
  const start = DateTime.fromJSDate(today).startOf('day');
  if (period === '7days') return start.plus({ days: 6 }).toJSDate();
  if (period === '14days') return start.plus({ days: 13 }).toJSDate();
  // luxon's weekday: Monday is 1 and Sunday 7
  const weekEnd = firstDayOfWeek === 'monday' ? 7 : 6;
  return start.plus({ days: (weekEnd - start.weekday + 7) % 7 }).toJSDate();
}

/**
 * The first day of the Focus period the day `today` falls in: that day, or the first day of its
 * week. What was completed since then is the period's.
 */
export function focusPeriodStart(today: Date, { period, firstDayOfWeek }: FocusPeriod): Date {
  const start = DateTime.fromJSDate(today).startOf('day');
  if (period !== 'week') return start.toJSDate();
  // luxon's weekday: Monday is 1 and Sunday 7
  const weekStart = firstDayOfWeek === 'monday' ? 1 : 7;
  return start.minus({ days: (start.weekday - weekStart + 7) % 7 }).toJSDate();
}

/**
 * The first day of the period before the Focus period the day `today` falls in, which is how far
 * back Overdue reaches (core's `periodBefore`): seven or fourteen days before it, or the first day
 * of last week.
 */
export function focusPeriodSince(today: Date, period: FocusPeriod): Date {
  return fromDateString(
    periodBefore(
      toDateString(focusPeriodStart(today, period)),
      toDateString(focusPeriodEnd(today, period)),
    ),
  );
}

/**
 * A period's days as the Focus page says them: "Jun 22 – 28", "Jun 22 – Jul 5" across months, and
 * "Jun 28" for a period of one day.
 */
export function periodLabel(from: Date, to: Date): string {
  const start = DateTime.fromJSDate(from);
  const end = DateTime.fromJSDate(to);
  const day = (date: DateTime) => date.toLocaleString({ month: 'short', day: 'numeric' });
  if (start.hasSame(end, 'day')) return day(start);
  return `${day(start)} – ${start.hasSame(end, 'month') ? end.toLocaleString({ day: 'numeric' }) : day(end)}`;
}

/**
 * The days of the Focus period the day `today` falls in, as the Focus page's toolbar says them.
 * This week is the whole week, from its first day, whichever day of it today is.
 */
export function focusPeriodLabel(today: Date, period: FocusPeriod): string {
  return periodLabel(focusPeriodStart(today, period), focusPeriodEnd(today, period));
}

/**
 * The Focus filter on the day `today` falls in, for that period: the tasks of one Focus group, or
 * without `bucket`, of any of them (the page's whole set).
 */
export function focusFilter(today: Date, period: FocusPeriod, bucket?: FocusBucket): TaskFilter {
  return {
    focus: {
      bucket,
      today: toDateString(today),
      from: toDateString(focusPeriodStart(today, period)),
      until: toDateString(focusPeriodEnd(today, period)),
    },
  };
}

/** A project filter's value as core's: null for the tasks in no project. */
export function projectIdOf(project: ProjectFilter): ProjectId | null {
  return project === 'none' ? null : project;
}

/**
 * The one project the page is filtered to, if it is filtered to exactly one: where a task added
 * from the page is filed. With several chosen, or "No project", there is none.
 */
export function onlyProjectOf(resolved: ResolvedTasksSearch): ProjectId | undefined {
  const [project, ...others] = resolved.project;
  return project !== undefined && project !== 'none' && others.length === 0 ? project : undefined;
}

/**
 * The page's filter, as `tasks.list` takes it: each param mapped to core's field, top-level tasks
 * only (a board column's cards; the list views drop `excludeSubtasks`, `taskListInput`).
 */
export function taskFilterOf(resolved: ResolvedTasksSearch, today: Date): TaskFilter {
  const filter: TaskFilter = { excludeSubtasks: true };
  if (resolved.status === 'upcoming') filter.upcoming = { today: toDateString(today) };
  // the Status filter names the statuses outright, within the view's
  if (resolved.statuses.length > 0) filter.status = statusesOf(resolved);
  else if (resolved.status === 'open') filter.excludeClosed = true;
  else if (resolved.status === 'completed') filter.status = TaskStatus.COMPLETED;
  if (resolved.priority.length > 0) {
    filter.priority = resolved.priority.map((priority) => PRIORITY_OF[priority]);
  }
  if (resolved.project.length > 0) filter.projectId = resolved.project.map(projectIdOf);
  if (resolved.due) Object.assign(filter, dueFilter(resolved.due, today));
  if (resolved.source) filter.origin = resolved.source;
  if (resolved.scheduled) filter.scheduled = resolved.scheduled === 'yes';
  // the Focus page's base: the period's set, which its filters narrow and its views arrange
  if (resolved.scope === 'focus') Object.assign(filter, focusFilter(today, resolved.focusPeriod));
  return filter;
}

const STATUS_ORDER = [
  TaskStatus.NOT_STARTED,
  TaskStatus.IN_PROGRESS,
  TaskStatus.COMPLETED,
  TaskStatus.CANCELLED,
];

/**
 * The statuses the page shows, in order: the view's (open and upcoming: Not started and In
 * progress; Completed; All: those three), narrowed by the Status filter, which alone can add
 * Cancelled to All. The status grouping's groups and the board's columns.
 */
export function statusesOf(resolved: ResolvedTasksSearch): TaskStatus[] {
  const chosen = resolved.statuses.map((status) => STATUS_OF[status]);
  const scope =
    resolved.status === 'completed'
      ? [TaskStatus.COMPLETED]
      : resolved.status === 'all'
        ? chosen.length > 0
          ? STATUS_ORDER
          : STATUS_ORDER.slice(0, 3)
        : [TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS];
  return scope.filter((status) => chosen.length === 0 || chosen.includes(status));
}

export function taskSortOf(resolved: ResolvedTasksSearch): TaskSort {
  return { sortBy: SORT_BY[resolved.sort], direction: resolved.dir };
}

/** How many tasks a page of `tasks.list` asks for, and how many roots a page of `tasks.tree`. */
export const TASKS_PAGE_SIZE = 100;

/**
 * The list and group views' input (`tasks.tree`): the page's filter and sort, without the cursor.
 * Unlike the board's columns, they list subtasks too, each under its parent; one whose parent the
 * filter leaves out is a row of its own, with its parent's pill.
 */
export function taskListInput(
  resolved: ResolvedTasksSearch,
  today: Date,
  extra: TaskFilter = {},
): TaskListInput {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { excludeSubtasks, ...filter } = taskFilterOf(resolved, today);
  return {
    filter: { ...filter, ...extra },
    sort: taskSortOf(resolved),
    limit: TASKS_PAGE_SIZE,
  };
}
