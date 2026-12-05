import { DateTime } from 'luxon';
import type { ProjectId } from '@common/ids';
import { TaskPriority, TaskStatus, type FocusBucket, type Project } from '@common/types';
import { PRIORITY_LABELS, TASK_STATUS_LABELS } from '@renderer/components';
import type { CreateTaskDefaults } from '../components/create/CreateTaskDialog';
import {
  dueFilter,
  focusFilter,
  focusPeriodEnd,
  PRIORITY_OF,
  STATUS_OF,
  type ResolvedTasksSearch,
  type TaskFilter,
} from '../api/search';
import { DUE_FILTER_LABELS } from '../components/views/TasksToolbar';

// The group view's groups (docs/renderer/implementation-plan.md, "How the infinite lists work" ›
// The group view): a fixed set for status, priority and due date, the workspace's projects (and
// "No project") for project. Each has the filter its own `tasks.list` adds to the page's.

/** What a group's heading draws, besides its counts. */
export interface GroupLook {
  icon?: 'status' | 'priority' | 'project' | 'due' | 'focus' | 'none';
  status?: TaskStatus;
  priority?: TaskPriority;
  color?: string | null;
  /** a due bucket's colour: Overdue and Today are coloured, later buckets are not */
  tone?: 'overdue' | 'today';
  /** a Focus group: In progress and Overdue are coloured, Up next and Backlog are not */
  focus?: FocusBucket;
}

export interface TaskGroupDef {
  /** unique in the view: `status:2`, `project:prj_…`, `due:today` */
  id: string;
  label: string;
  subtitle?: string;
  look: GroupLook;
  /** what the group's `tasks.list` adds to the page's filter */
  filter: TaskFilter;
  /** what "Add task" in its heading fills in */
  defaults: CreateTaskDefaults;
  /** a project group's project, for its done/total */
  projectId?: ProjectId;
}

const STATUSES = [
  TaskStatus.NOT_STARTED,
  TaskStatus.IN_PROGRESS,
  TaskStatus.COMPLETED,
  TaskStatus.CANCELLED,
];
// No priority last: only synced tasks have it, so it is usually empty and drops out
const PRIORITIES = [TaskPriority.HIGH, TaskPriority.MEDIUM, TaskPriority.LOW, TaskPriority.NONE];

/** The statuses the page's status filter lets through, in order. */
export function statusesFor(resolved: ResolvedTasksSearch): TaskStatus[] {
  switch (resolved.status) {
    case 'open':
      return [TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS];
    case 'all':
      return [TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED];
    default:
      return [STATUS_OF[resolved.status]];
  }
}

const DUE_BUCKETS = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Today' },
  { key: 'this_week_after_today', label: 'This week' },
  { key: 'later', label: 'Later' },
  { key: 'none', label: 'No due date' },
] as const;

/** The Focus grouping's groups, in order (core's FocusBucket says what each holds). */
export const FOCUS_GROUPS: readonly { bucket: FocusBucket; label: string }[] = [
  { bucket: 'inProgress', label: 'In progress' },
  { bucket: 'overdue', label: 'Overdue' },
  { bucket: 'upNext', label: 'Up next' },
  { bucket: 'backlog', label: 'Backlog' },
];

/**
 * A period's days as Up next says them beside its name: "Jun 22 – 28", "Jun 22 – Jul 5" across
 * months, and "Jun 28" for a period of one day (the last day of the week).
 */
export function periodLabel(from: Date, to: Date): string {
  const start = DateTime.fromJSDate(from);
  const end = DateTime.fromJSDate(to);
  const day = (date: DateTime) => date.toLocaleString({ month: 'short', day: 'numeric' });
  if (start.hasSame(end, 'day')) return day(start);
  return `${day(start)} – ${start.hasSame(end, 'month') ? end.toLocaleString({ day: 'numeric' }) : day(end)}`;
}

/** The id of a Focus group, as the group view keys it. */
export const focusGroupId = (bucket: FocusBucket) => `focus:${bucket}`;

/**
 * The groups a grouping starts with folded, until the user opens one: Focus is what to work on
 * now, so everything else (Backlog) stays out of the way.
 */
export function defaultCollapsed(groupBy: ResolvedTasksSearch['groupBy']): string[] {
  return groupBy === 'focus' ? [focusGroupId('backlog')] : [];
}

/**
 * The first groups load before the group view draws: drawn first, every heading would be on screen
 * at once (none has rows yet), and the empty ones would drop out a moment later, a flicker. Those
 * further down load as their headings come into view.
 */
export const PRIMED_GROUPS = 12;

export function groupDefs(
  resolved: ResolvedTasksSearch,
  today: Date,
  projects: readonly Project[],
): TaskGroupDef[] {
  switch (resolved.groupBy) {
    case 'focus': {
      const until = focusPeriodEnd(today, resolved.focusPeriod);
      // open tasks only, whatever the status filter lets through: a closed task is in no group
      return FOCUS_GROUPS.map(({ bucket, label }) => ({
        id: focusGroupId(bucket),
        label,
        // Up next says the days it covers: the Focus period
        subtitle: bucket === 'upNext' ? periodLabel(today, until) : undefined,
        look: { icon: 'focus', focus: bucket },
        filter: focusFilter(bucket, today, until),
        // a task added under a heading lands in that group; Overdue has nothing to fill in
        defaults:
          bucket === 'inProgress'
            ? { status: TaskStatus.IN_PROGRESS }
            : bucket === 'upNext'
              ? { dueDate: today }
              : bucket === 'backlog'
                ? { dueDate: null }
                : {},
      }));
    }
    case 'status':
      return statusesFor(resolved)
        .filter((status) => STATUSES.includes(status))
        .map((status) => ({
          id: `status:${status}`,
          label: TASK_STATUS_LABELS[status],
          look: { icon: 'status', status },
          filter: { status, excludeClosed: undefined },
          defaults: { status },
        }));
    case 'priority':
      // filtered to some priorities: a group for each of those only
      return PRIORITIES.filter(
        (priority) =>
          resolved.priority.length === 0 ||
          resolved.priority.some((chosen) => PRIORITY_OF[chosen] === priority),
      ).map((priority) => ({
        id: `priority:${priority}`,
        label: PRIORITY_LABELS[priority],
        look: { icon: 'priority', priority },
        filter: { priority },
        // a task added under No priority is the user's own, so it takes the default priority
        defaults: priority === TaskPriority.NONE ? {} : { priority },
      }));
    case 'due': {
      if (resolved.due) {
        return [
          {
            id: `due:${resolved.due}`,
            label: DUE_FILTER_LABELS[resolved.due],
            look: { icon: 'due' },
            filter: {},
            defaults: {},
          },
        ];
      }
      return DUE_BUCKETS.map(({ key, label }) => ({
        id: `due:${key}`,
        label,
        look: {
          icon: 'due',
          tone: key === 'overdue' ? 'overdue' : key === 'today' ? 'today' : undefined,
        },
        filter: dueFilter(key, today),
        defaults: key === 'today' ? { dueDate: today } : key === 'none' ? { dueDate: null } : {},
      }));
    }
    case 'project': {
      const none: TaskGroupDef = {
        id: 'project:none',
        label: 'No project',
        look: { icon: 'none' },
        filter: { projectId: null },
        defaults: { projectId: null },
      };
      // filtered to some projects: a group for each of those only, "No project" if it is one
      const chosen = resolved.project;
      const shown =
        chosen.length > 0 ? projects.filter((project) => chosen.includes(project.id)) : projects;
      return [
        ...shown.map(
          (project): TaskGroupDef => ({
            id: `project:${project.id}`,
            label: project.title,
            look: { icon: 'project', color: project.color },
            filter: { projectId: project.id },
            defaults: { projectId: project.id },
            projectId: project.id,
          }),
        ),
        ...(chosen.length === 0 || chosen.includes('none') ? [none] : []),
      ];
    }
  }
}
