import { queryOptions, noop, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import type { TaskId } from '@common/ids';
import type {
  AppSettings,
  Event,
  EventMeetings,
  NoteListItem,
  Page,
  TaskListItem,
  TaskTreeItem,
} from '@common/types';
import { trpc as appTrpc, type WorkspaceApi } from '@renderer/ipc';
import { readRouteKey } from '@renderer/ipc/query-keys';
import { taskListInput, type ResolvedTasksSearch, type TaskListInput } from './search';

// The tasks page's reads, and the in-place patch its optimistic writes use
// (docs/renderer/implementation-plan.md, "How the infinite lists work" and "Mutations").

/**
 * One infinite list of tasks (`tasks.list`), paged by core's cursor. Every loaded page stays, as in
 * every paged list here: `maxPages` would drop the first pages with no way to load them again, and
 * the list stopped loading at that many (docs/renderer/implementation-plan.md).
 */
/** How many project groups the group view asks core for at a time. */
export const PROJECT_GROUPS_PAGE_SIZE = 20;

/**
 * The group view's project groups, a page at a time: the projects with a task the page lists
 * (`withTasks`, the page's own filter), so none of them is empty, in the projects list's order.
 * The view asks for the next page when the last group's heading comes into view.
 */
export function projectGroupsQuery(
  { trpc }: WorkspaceApi,
  resolved: ResolvedTasksSearch,
  today: Date,
) {
  return trpc.projects.list.infiniteQueryOptions(
    {
      filter: { withTasks: taskListInput(resolved, today).filter },
      limit: PROJECT_GROUPS_PAGE_SIZE,
    },
    { getNextPageParam: (page) => page.nextCursor },
  );
}

export function taskListQuery({ trpc }: WorkspaceApi, input: TaskListInput) {
  return trpc.tasks.list.infiniteQueryOptions(input, {
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * The list view's rows: the task list as a tree (`tasks.tree`), one infinite list paged by root.
 * Each page is `limit` roots with their subtasks, so its rows vary in number.
 */
export function taskTreeQuery({ trpc }: WorkspaceApi, input: TaskListInput) {
  return trpc.tasks.tree.infiniteQueryOptions(input, {
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * One group of the group view: the first `pages` pages of `tasks.tree`, as one page. "Show more"
 * asks for a page more. A plain query, not an infinite one, so the view holds every group's in one
 * `useQueries`; its key starts with `tasks.tree`'s, so a change to tasks refetches it.
 */
export function groupTasksQuery({ trpc, ipc }: WorkspaceApi, input: TaskListInput, pages: number) {
  return queryOptions({
    queryKey: [...trpc.tasks.tree.queryKey(input), { pages }],
    queryFn: async (): Promise<Page<TaskTreeItem>> => {
      const items: TaskTreeItem[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < pages; page++) {
        const next = await ipc.tasks.tree.query({ ...input, cursor });
        items.push(...next.items);
        cursor = next.nextCursor;
        if (cursor === null) break;
      }
      return { items, nextCursor: cursor };
    },
  });
}

/**
 * How many tasks are in focus: the open ones the Focus page holds on the day `today` starts, as it
 * is filtered (`resolved`: its period and its filters), its In progress, To do and Overdue groups
 * together, subtasks among them (`tasks.count`). The sidebar's figure at Focus's end.
 */
export function focusCountQuery(
  { trpc }: WorkspaceApi,
  resolved: ResolvedTasksSearch,
  today: Date,
) {
  const { filter } = taskListInput(resolved, today, { excludeClosed: true });
  return trpc.tasks.count.queryOptions({ filter });
}

/**
 * The subtasks of a root `tasks.tree` sent alone (its `subtreeSize`), under the list's filter and
 * sort, loaded once it is expanded.
 */
export function subtreeQuery({ trpc }: WorkspaceApi, id: TaskId, input: TaskListInput) {
  return trpc.tasks.subtree.queryOptions({ id, filter: input.filter, sort: input.sort });
}

/** The order of a task's Subtasks: the setting `tasks.subtaskSort`, changed from the section. */
export type SubtaskSort = AppSettings['tasks']['subtaskSort'];

/** The orders the section's menu offers, in its order. */
export const SUBTASK_SORTS: readonly SubtaskSort[] = [
  'createdAt',
  'priority',
  'dueDate',
  'status',
  'updatedAt',
];

// the direction each order reads best in: the oldest first (a new subtask joins the end, where
// "Add subtask" is), the most urgent, the soonest due, what is not started first, the latest change
const SUBTASK_SORT_DIRECTION: Record<SubtaskSort, 'asc' | 'desc'> = {
  createdAt: 'asc',
  priority: 'desc',
  dueDate: 'asc',
  status: 'asc',
  updatedAt: 'desc',
};

/**
 * A task's Subtasks, as its page and its sheet draw them: every task under it, at any depth, in
 * tree order with siblings in `sort`'s order (`tasks.subtree`; depths count from its own
 * subtasks, 1). One read, not paged: the subtasks of one task.
 */
export function subtaskTreeQuery({ trpc }: WorkspaceApi, id: TaskId, sort: SubtaskSort) {
  return trpc.tasks.subtree.queryOptions({
    id,
    sort: { sortBy: sort, direction: SUBTASK_SORT_DIRECTION[sort] },
  });
}

/**
 * Starts reading a task's Subtasks in the order the setting names, for a loader or a prefetch.
 * The settings are always in the cache (`useSettings`), so this reads them from there.
 */
export async function primeSubtasks(
  api: WorkspaceApi,
  queryClient: QueryClient,
  id: TaskId,
  staleTime: number | 'static',
) {
  const settings = await queryClient.query({
    ...appTrpc.settings.get.queryOptions(),
    staleTime: Infinity,
  });
  return queryClient.query({
    ...subtaskTreeQuery(api, id, settings.tasks.subtaskSort),
    staleTime,
  });
}

/**
 * The task as a loaded list already holds it (a board column, the list, a group, an
 * expanded subtree or the calendar's range), for a sheet to draw at once while `tasks.get` loads the task itself.
 */
export function listedTask(
  { trpc }: WorkspaceApi,
  queryClient: QueryClient,
  id: TaskId,
): TaskListItem | undefined {
  for (const pathKey of [
    trpc.tasks.list.pathKey(),
    trpc.tasks.listDueBetween.pathKey(),
    trpc.tasks.tree.pathKey(),
    trpc.tasks.subtree.pathKey(),
  ]) {
    for (const [, data] of queryClient.getQueriesData<
      InfiniteData<Page<TaskListItem>> | Page<TaskListItem> | TaskListItem[]
    >({ queryKey: pathKey })) {
      const pages =
        data === undefined
          ? []
          : Array.isArray(data)
            ? [{ items: data }]
            : 'pages' in data
              ? data.pages
              : [data];
      for (const page of pages) {
        const task = page.items.find((item) => item.id === id);
        if (task) return task;
      }
    }
  }
  return undefined;
}

/**
 * A note as a loaded `notes.list` holds it, to draw while `notes.get` loads it: a picker's (one
 * page) or the Notes page's (an infinite list's pages).
 */
export function listedNote(
  { trpc }: WorkspaceApi,
  queryClient: QueryClient,
  id: string,
): NoteListItem | undefined {
  for (const [, data] of queryClient.getQueriesData<
    Page<NoteListItem> | InfiniteData<Page<NoteListItem>>
  >({ queryKey: trpc.notes.list.pathKey() })) {
    const pages = data === undefined ? [] : 'pages' in data ? data.pages : [data];
    for (const page of pages) {
      const note = page.items.find((item) => item.id === id);
      if (note) return note;
    }
  }
  return undefined;
}

/** An event as a picker's or a calendar's loaded range holds it, to draw while `events.get` loads. */
export function listedEvent(
  { trpc }: WorkspaceApi,
  queryClient: QueryClient,
  id: string,
): Event | undefined {
  for (const [, data] of queryClient.getQueriesData<EventMeetings[]>({
    queryKey: trpc.events.listMeetings.pathKey(),
  })) {
    const listed = data?.find(({ event }) => event.id === id);
    if (listed) return listed.event;
  }
  for (const [, data] of queryClient.getQueriesData<Event[]>({
    queryKey: trpc.events.listForCalendar.pathKey(),
  })) {
    const event = data?.find((item) => item.id === id);
    if (event) return event;
  }
  return undefined;
}

/**
 * Starts loading what the task sheet shows (the task and its subtasks) as a card is pointed at or
 * focused, so a click opens it drawn.
 */
export function prefetchTaskSheet(api: WorkspaceApi, queryClient: QueryClient, id: TaskId) {
  // not again while what was loaded is a few seconds old: a change to it refetches it anyway
  const staleTime = 10_000;
  queryClient.query({ ...api.trpc.tasks.get.queryOptions({ id }), staleTime }).catch(noop);
  primeSubtasks(api, queryClient, id, staleTime).catch(noop);
}

export { isSynced } from '@renderer/components/types';

/** What an optimistic write changes on a task, as every cached read shows it. */
export type TaskPatch = Partial<
  Pick<
    TaskListItem,
    | 'status'
    | 'priority'
    | 'dueDate'
    | 'startDate'
    | 'favoritedAt'
    | 'projectId'
    | 'linkedEventId'
    | 'linkedEventOriginalStart'
    | 'linkedNoteId'
  >
>;

type Patcher = (value: unknown) => unknown;

// Patches the task wherever a cached read holds it: an infinite list's pages, a page's items,
// the Focus read's groups, a favorite's or recent's entity, or the task itself. Never adds or removes a row.
function patchValue(ids: ReadonlySet<string>, patch: TaskPatch): Patcher {
  const visit: Patcher = (value) => {
    if (Array.isArray(value)) {
      let changed = false;
      const next = value.map((item) => {
        const patched = visit(item);
        if (patched !== item) changed = true;
        return patched;
      });
      return changed ? next : value;
    }
    if (value === null || typeof value !== 'object') return value;
    const record = value as Record<string, unknown>;
    if (typeof record.id === 'string' && ids.has(record.id)) return { ...record, ...patch };
    for (const key of ['pages', 'items', 'entity', 'groups'] as const) {
      if (key in record) {
        const inner = visit(record[key]);
        if (inner !== record[key]) return { ...record, [key]: inner };
      }
    }
    return value;
  };
  return visit;
}

const PATCHED_ROUTERS = new Set(['tasks', 'favorites', 'recents']);

/** The cached reads a task patch can reach: `tasks.*`, `favorites.*` and `recents.*`. */
function patchedQueries(query: { queryKey: readonly unknown[] }): boolean {
  return PATCHED_ROUTERS.has(readRouteKey(query.queryKey).path[0]);
}

/**
 * Patches the tasks in every cached read, first cancelling what is in flight (so a refetch that
 * started before the write can't overwrite the patch), and returns the function that puts the
 * cache back, for a failed write. The write's own `changed` refetches the real rows after it.
 */
export async function patchTaskInCaches(
  queryClient: QueryClient,
  ids: readonly TaskId[],
  patch: TaskPatch,
): Promise<() => void> {
  const snapshot = queryClient.getQueriesData({ predicate: patchedQueries });
  const patched = patchValue(new Set(ids), patch);
  // at once, so the change shows on the frame it was made; then again once what was in flight is
  // cancelled, in case a refetch landed in between
  queryClient.setQueriesData({ predicate: patchedQueries }, patched);
  await queryClient.cancelQueries({ predicate: patchedQueries });
  queryClient.setQueriesData({ predicate: patchedQueries }, patched);
  return () => {
    for (const [key, data] of snapshot) queryClient.setQueryData(key, data);
  };
}

/** The notes Link to › offers: the 50 edited last. */
export const linkNotesQuery = ({ trpc }: WorkspaceApi) =>
  trpc.notes.list.queryOptions({ sort: { sortBy: 'updatedAt', direction: 'desc' }, limit: 50 });

/**
 * The tasks Make subtask of › offers while nothing is typed: open local top-level tasks, the 100
 * changed last. A search's matches are narrowed the same way (`canBeParent`).
 */
export const parentTasksQuery = ({ trpc }: WorkspaceApi) =>
  trpc.tasks.list.queryOptions({
    filter: { excludeSubtasks: true, excludeClosed: true, origin: 'local' },
    sort: { sortBy: 'updatedAt', direction: 'desc' },
    limit: 100,
  });

/** A task's note: the one whose `linkedTaskId` is the task. */
export function taskNoteQuery({ trpc }: WorkspaceApi, taskId: TaskId) {
  return trpc.notes.list.queryOptions({ filter: { linkedTaskId: taskId }, limit: 1 });
}
