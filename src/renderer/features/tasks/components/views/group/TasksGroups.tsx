import { useCallback, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQueries, useQueryClient } from '@tanstack/react-query';
import { Calendar, Alert, None, Projects } from '@renderer/components/ui/icons';
import type { ProjectId } from '@common/ids';
import { TaskPriority, TaskStatus, type TaskTreeItem } from '@common/types';
import {
  Button,
  glyphColor,
  GroupHeading,
  PriorityIcon,
  resolveColor,
  statusVar,
  StatusIcon,
  TaskRowSkeleton,
  useFormat,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { groupDefs, PRIMED_GROUPS, type TaskGroupDef } from '../../../lib/groups';
import { groupTasksQuery, projectGroupsQuery } from '../../../api/queries';
import {
  hasFilters,
  onlyProjectOf,
  taskListInput,
  type ResolvedTasksSearch,
  type TasksSearch,
} from '../../../api/search';
import { TaskListFrame, type TaskListFrameGroup } from '../TaskListFrame';
import { TasksEmptyState, TasksErrorState, TasksLoading } from '../TasksStates';
import { useCreateTask } from '../../../hooks/use-create-task';
import styles from '../TasksView.module.css';

// a project's own groups (its page), or a list filtered to one project, file a new task in it;
// filtered to several, in none of them
function projectDefault(resolved: ResolvedTasksSearch): { projectId?: ProjectId } {
  const projectId = onlyProjectOf(resolved);
  return projectId ? { projectId } : {};
}

export interface TasksGroupsProps {
  resolved: ResolvedTasksSearch;
  search: TasksSearch;
  onClearFilters: () => void;
  /** whether rows and cards show their project pill (see `TasksView`) */
  showProjectPill: boolean;
}

/** What the view knows of a group's rows, from its query. */
interface GroupState {
  tasks: TaskTreeItem[];
  pending: boolean;
  error: boolean;
  hasNextPage: boolean;
}

// ---------- collapsed groups, per grouping, in localStorage ----------

const collapsedKey = (groupBy: string) => `devbrain.tasks.collapsed.${groupBy}`;

// nothing stored yet: every group is open but those that start collapsed (`initial`)
function readCollapsed(groupBy: ResolvedTasksSearch['groupBy'], initial: string[]): string[] {
  try {
    const raw = window.localStorage.getItem(collapsedKey(groupBy));
    if (raw === null) return initial;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writeCollapsed(groupBy: string, ids: string[]) {
  try {
    window.localStorage.setItem(collapsedKey(groupBy), JSON.stringify(ids));
  } catch {
    // a private window: the groups open again next time
  }
}

// ---------- a group's data ----------

// the band's icon, 14px: a status or priority colours itself; hidden from screen readers, as
// the band's name says what it is
function groupIcon(def: TaskGroupDef) {
  switch (def.look.icon) {
    case 'status':
      return def.look.status ? (
        <StatusIcon status={def.look.status} size={14} decorative />
      ) : undefined;
    case 'priority':
      // NONE is 0: test for a value, not truthiness
      return def.look.priority !== undefined ? (
        <PriorityIcon priority={def.look.priority} size={14} decorative />
      ) : undefined;
    case 'project':
      return Projects;
    case 'due':
      return def.look.tone === 'overdue' ? Alert : Calendar;
    case 'focus':
      switch (def.look.focus) {
        case 'inProgress':
          return <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} decorative />;
        case 'todo':
          return <StatusIcon status={TaskStatus.NOT_STARTED} size={14} decorative />;
        case 'completed':
          return <StatusIcon status={TaskStatus.COMPLETED} size={14} decorative />;
        default:
          return Alert;
      }
    default:
      return None;
  }
}

// the colour that tints the band (GroupHeading.md, "Tint"); none for a neutral group
function groupColor(def: TaskGroupDef): string | undefined {
  const { look } = def;
  switch (look.icon) {
    case 'project':
      // a user's colour on a glyph: darker in light, so green and amber keep 3:1
      return glyphColor(resolveColor(look.color, 'blue'));
    case 'status':
      return look.status && look.status !== TaskStatus.NOT_STARTED
        ? statusVar(look.status)
        : undefined;
    case 'priority':
      // only high priority has a colour; medium, low and no priority stay neutral
      return look.priority === TaskPriority.HIGH ? 'var(--priority-high)' : undefined;
    case 'due':
      return look.tone === 'overdue'
        ? 'var(--status-overdue)'
        : look.tone === 'today'
          ? 'var(--date-today)'
          : undefined;
    case 'focus':
      // what is under way and what is late; To do and Completed stay neutral
      return look.focus === 'inProgress'
        ? statusVar(TaskStatus.IN_PROGRESS)
        : look.focus === 'overdue'
          ? 'var(--status-overdue)'
          : undefined;
    default:
      return undefined;
  }
}

/**
 * A group's band. Drawn once it scrolls into the virtualized list's range, it marks its group seen,
 * which starts the group's query; the last project group's also asks for the next groups
 * (`onReached`).
 */
function Heading({
  def,
  state,
  collapsed,
  onCollapsedChange,
  onAddTask,
  onSeen,
  onReached,
}: {
  def: TaskGroupDef;
  state: GroupState | undefined;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onAddTask?: () => void;
  onSeen: (id: string) => void;
  onReached?: () => void;
}) {
  useEffect(() => onSeen(def.id), [def.id, onSeen]);
  useEffect(() => onReached?.(), [onReached]);
  // the count once every page has loaded; none while more are to come
  const count = state && !state.pending && !state.hasNextPage ? state.tasks.length : undefined;
  return (
    <GroupHeading
      label={def.label}
      subtitle={def.subtitle}
      icon={groupIcon(def)}
      color={groupColor(def)}
      count={count}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      onAddTask={onAddTask}
    />
  );
}

/**
 * The group view (Figma `7158:9538`): one virtualized `TaskList` with a heading per group (by
 * Focus, project, status, priority or due date), each group its own query (`groupTasksQuery`, all of them
 * in one `useQueries`), run for the first groups and for each one once its heading has been on
 * screen, collapsed or not, so its heading has its count. A group loads more with "Show more"; collapsed groups are remembered per grouping;
 * "Add task" in a heading opens Create task with the group's project, status, priority or date.
 * Grouped by project, the groups are the projects with tasks for these filters, paged by core
 * (`projectGroupsQuery`): the last one's heading coming into view loads the next page, and "No
 * project" follows the last page. A group with no tasks for these filters is left out once it has
 * loaded.
 */
export function TasksGroups({
  resolved,
  search,
  onClearFilters,
  showProjectPill,
}: TasksGroupsProps) {
  const { now } = useFormat();
  const createTask = useCreateTask();
  const queryClient = useQueryClient();
  const projectsQuery = useInfiniteQuery({
    ...projectGroupsQuery(resolved, now),
    enabled: resolved.groupBy === 'project',
  });
  const { data: projectPages, hasNextPage: moreProjects, fetchNextPage } = projectsQuery;
  const projects = useMemo(
    () => projectPages?.pages.flatMap((page) => page.items) ?? [],
    [projectPages],
  );
  const defs = useMemo(
    () => groupDefs(resolved, now, projects, moreProjects),
    [resolved, now, projects, moreProjects],
  );
  // the last project group's heading in view: the next page of groups, unless it is loading
  const loadMoreGroups = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  const reachable = moreProjects && !projectsQuery.isFetchingNextPage;
  const primed = new Set(defs.slice(0, PRIMED_GROUPS).map((def) => def.id));

  const [seenOnScreen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  // the groups whose query runs: the first few, and those whose heading has been on screen
  const seen = { has: (id: string) => primed.has(id) || seenOnScreen.has(id) };
  const onSeen = useCallback(
    (id: string) => setSeen((current) => (current.has(id) ? current : new Set(current).add(id))),
    [],
  );
  // how many pages each group has shown; "Show more" adds one
  const [pages, setPages] = useState<Readonly<Record<string, number>>>({});
  // the grouping's collapsed groups, read again when the grouping changes
  const startCollapsed = defs.filter((def) => def.startsCollapsed).map((def) => def.id);
  const [collapsedState, setCollapsedState] = useState(() => ({
    groupBy: resolved.groupBy,
    ids: readCollapsed(resolved.groupBy, startCollapsed),
  }));
  if (collapsedState.groupBy !== resolved.groupBy) {
    setCollapsedState({
      groupBy: resolved.groupBy,
      ids: readCollapsed(resolved.groupBy, startCollapsed),
    });
  }
  const collapsed = collapsedState.ids;
  const toggle = (id: string, value: boolean) => {
    const next = value ? [...new Set([...collapsed, id])] : collapsed.filter((c) => c !== id);
    setCollapsedState({ groupBy: resolved.groupBy, ids: next });
    writeCollapsed(resolved.groupBy, next);
  };

  // every group's rows, read from the cache on the first render (the route's loader loads the
  // first groups), so the view never draws a frame without them
  const results = useQueries({
    queries: defs.map((def) => {
      const input = taskListInput(resolved, now, def.filter);
      const shownPages = pages[def.id] ?? 1;
      return {
        ...groupTasksQuery(input, shownPages),
        enabled: seen.has(def.id),
        // while "Show more" loads the next page, the pages shown so far stay on screen
        placeholderData: () =>
          shownPages > 1
            ? queryClient.getQueryData(groupTasksQuery(input, shownPages - 1).queryKey)
            : undefined,
      };
    }),
  });
  const states: Record<string, GroupState | undefined> = {};
  defs.forEach((def, index) => {
    const result = results[index];
    states[def.id] = {
      tasks: result.data?.items ?? [],
      pending: result.isPending,
      error: result.isError,
      hasNextPage: (result.data?.nextCursor ?? null) !== null,
    };
  });
  const showMore = (id: string) =>
    setPages((current) => ({ ...current, [id]: (current[id] ?? 1) + 1 }));

  // a group loaded empty is left out; one not yet loaded keeps its heading
  const shown = defs.filter((def) => {
    const state = states[def.id];
    return !(
      seen.has(def.id) &&
      state &&
      !state.pending &&
      !state.error &&
      state.tasks.length === 0
    );
  });
  const groups: TaskListFrameGroup[] = shown.map((def) => {
    const state = states[def.id];
    const isCollapsed = collapsed.includes(def.id);
    const loading = seen.has(def.id) && (!state || state.pending);
    return {
      id: def.id,
      collapsed: isCollapsed,
      heading: (
        <Heading
          def={def}
          state={state}
          collapsed={isCollapsed}
          onCollapsedChange={(value) => toggle(def.id, value)}
          onAddTask={
            def.noAdd
              ? undefined
              : () => createTask({ defaults: { ...projectDefault(resolved), ...def.defaults } })
          }
          onSeen={onSeen}
          onReached={reachable && def === defs.at(-1) ? loadMoreGroups : undefined}
        />
      ),
      tasks: state?.tasks ?? [],
      input: taskListInput(resolved, now, def.filter),
      footer: loading ? (
        <TaskRowSkeleton />
      ) : state?.hasNextPage ? (
        <div className={styles.more}>
          <Button
            size="sm"
            variant="ghost"
            disabled={results[defs.indexOf(def)]?.isFetching}
            onClick={() => showMore(def.id)}
          >
            Show more
          </Button>
        </div>
      ) : undefined,
    };
  });

  if (resolved.groupBy === 'project' && projectsQuery.isPending) return <TasksLoading grouped />;
  // until the first groups have loaded
  const priming = defs.some(
    (def) => primed.has(def.id) && (!states[def.id] || states[def.id]!.pending),
  );
  if (priming) {
    return <TasksLoading grouped />;
  }
  if (resolved.groupBy === 'project' && projectsQuery.isError) {
    return <TasksErrorState onRetry={() => projectsQuery.refetch()} />;
  }
  const everyLoadedEmpty =
    defs.length > 0 &&
    defs.every((def) => seen.has(def.id) && states[def.id] && !states[def.id]!.pending) &&
    shown.length === 0;
  if (everyLoadedEmpty) {
    return <TasksEmptyState filtered={hasFilters(search)} onClearFilters={onClearFilters} />;
  }
  if (defs.length > 0 && defs.every((def) => states[def.id]?.error)) {
    return (
      <TasksErrorState
        onRetry={() => queryClient.refetchQueries({ queryKey: trpc.tasks.tree.pathKey() })}
      />
    );
  }
  return <TaskListFrame groups={groups} showProjectPill={showProjectPill} />;
}
