import { DateTime } from 'luxon';
import type { ProjectId } from '@common/ids';
import { TaskPriority, TaskStatus, type FocusBucket, type Project } from '@common/types';
import { PRIORITY_LABELS, TASK_STATUS_LABELS } from '@renderer/components';
import type { CreateTaskDefaults } from '../components/create/CreateTaskDialog';
import {
  dueFilter,
  focusFilter,
  focusPeriodSince,
  periodLabel,
  PRIORITY_OF,
  statusesOf,
  type ResolvedTasksSearch,
  type TaskFilter,
} from '../api/search';
import { DUE_FILTER_LABELS } from '../components/views/TasksToolbar';

// The group view's groups (docs/renderer/implementation-plan.md, "How the infinite lists work" ›
// The group view): a fixed set for status, priority and due date, the projects with tasks the
// page lists, paged by core (and "No project"), for project. Each has the filter its own `tasks.list` adds to the page's.

/** What a group's heading draws, besides its counts. */
export interface GroupLook {
  icon?: 'status' | 'priority' | 'project' | 'due' | 'focus' | 'none';
  status?: TaskStatus;
  priority?: TaskPriority;
  color?: string | null;
  /** a due bucket's colour: Overdue and Today are coloured, later buckets are not */
  tone?: 'overdue' | 'today';
  /** a Focus group: In progress and Overdue are coloured, To do and Completed are not */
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
  /**
   * its heading has no "Add task": no task is added as late or as done (Focus's last two, the due
   * grouping's Earlier)
   */
  noAdd?: boolean;
  /** collapsed until the user opens it (Focus's Completed) */
  startsCollapsed?: boolean;
  /** a project group's project, for its done/total */
  projectId?: ProjectId;
}

// the status grouping's order: what you are working on first (the board's columns keep the
// workflow's order, Not started first)
const STATUSES = [
  TaskStatus.IN_PROGRESS,
  TaskStatus.NOT_STARTED,
  TaskStatus.COMPLETED,
  TaskStatus.CANCELLED,
];
// No priority last: only synced tasks have it, so it is usually empty and drops out
const PRIORITIES = [TaskPriority.HIGH, TaskPriority.MEDIUM, TaskPriority.LOW, TaskPriority.NONE];

const DUE_BUCKETS = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Today' },
  { key: 'this_week_after_today', label: 'This week' },
  { key: 'later', label: 'Later' },
  // closed tasks that were due before today, which Overdue (open only) leaves out
  { key: 'earlier', label: 'Earlier' },
  { key: 'none', label: 'No due date' },
] as const;

/**
 * The Focus grouping's groups, in order (core's FocusBucket says what each holds): the period's
 * tasks, started and not, then Overdue, what slipped from the period before, then Completed,
 * what is done. Tasks in none of them are not on the page.
 */
export const FOCUS_GROUPS: readonly { bucket: FocusBucket; label: string }[] = [
  { bucket: 'inProgress', label: 'In progress' },
  { bucket: 'todo', label: 'To do' },
  { bucket: 'overdue', label: 'Overdue' },
  { bucket: 'completed', label: 'Completed' },
];

/** The id of a Focus group, as the group view keys it. */
export const focusGroupId = (bucket: FocusBucket) => `focus:${bucket}`;

/**
 * The first groups load before the group view draws: drawn first, every heading would be on screen
 * at once (none has rows yet), and the empty ones would drop out a moment later, a flicker. Those
 * further down load as their headings come into view.
 */
export const PRIMED_GROUPS = 12;

/**
 * The view's groups. Grouped by project, `projects` are the project groups loaded so far
 * (`projectGroupsQuery`); while `moreProjects` are to come, "No project", which goes last, waits.
 */
export function groupDefs(
  resolved: ResolvedTasksSearch,
  today: Date,
  projects: readonly Project[],
  moreProjects = false,
): TaskGroupDef[] {
  const defs = groupingDefs(resolved, today, projects, moreProjects);
  if (resolved.scope !== 'focus') return defs;
  // On the Focus page, a task added under a heading must be in the period to show there: due
  // today, unless the group dates it itself.
  return defs.map((def) =>
    'dueDate' in def.defaults ? def : { ...def, defaults: { ...def.defaults, dueDate: today } },
  );
}

function groupingDefs(
  resolved: ResolvedTasksSearch,
  today: Date,
  projects: readonly Project[],
  moreProjects: boolean,
): TaskGroupDef[] {
  switch (resolved.groupBy) {
    case 'focus': {
      const since = focusPeriodSince(today, resolved.focusPeriod);
      return FOCUS_GROUPS.map(({ bucket, label }) => ({
        id: focusGroupId(bucket),
        label,
        look: { icon: 'focus', focus: bucket },
        // Overdue says the days it reaches back over: the period before, up to yesterday
        subtitle:
          bucket === 'overdue'
            ? periodLabel(since, DateTime.fromJSDate(today).minus({ days: 1 }).toJSDate())
            : undefined,
        filter: focusFilter(today, resolved.focusPeriod, bucket),
        // a task added under a heading lands in that group, once `groupDefs` dates it today
        defaults: bucket === 'inProgress' ? { status: TaskStatus.IN_PROGRESS } : {},
        noAdd: bucket === 'overdue' || bucket === 'completed',
        startsCollapsed: bucket === 'completed',
      }));
    }
    case 'status':
      return STATUSES.filter((status) => statusesOf(resolved).includes(status)).map((status) => ({
        id: `status:${status}`,
        label: TASK_STATUS_LABELS[status],
        look: { icon: 'status', status },
        // the status alone: the page's own filter stays as it is, so an Overdue filter's "open
        // only" still holds and Completed lists no finished task under it
        filter: { status },
        defaults: { status },
        // no task is added as closed, as on the board and under the other groupings
        noAdd: status === TaskStatus.COMPLETED || status === TaskStatus.CANCELLED,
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
      // Earlier holds closed tasks: no group when the status filter lets none through
      const closed = statusesOf(resolved).some(
        (status) => status === TaskStatus.COMPLETED || status === TaskStatus.CANCELLED,
      );
      return DUE_BUCKETS.filter(({ key }) => key !== 'earlier' || closed).map(({ key, label }) => ({
        id: `due:${key}`,
        label,
        look: {
          icon: 'due',
          tone: key === 'overdue' ? 'overdue' : key === 'today' ? 'today' : undefined,
        },
        filter: dueFilter(key, today),
        defaults: key === 'today' ? { dueDate: today } : key === 'none' ? { dueDate: null } : {},
        // no task is added as closed
        noAdd: key === 'earlier',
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
        ...(!moreProjects && (chosen.length === 0 || chosen.includes('none')) ? [none] : []),
      ];
    }
  }
}
