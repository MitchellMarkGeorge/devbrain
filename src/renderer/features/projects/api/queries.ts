import { queryOptions } from '@tanstack/react-query';
import { TaskStatus, type Page, type Project, type ProjectListItem } from '@common/types';
import type { WorkspaceApi } from '@renderer/ipc';
import type { ProjectListInput } from './search';

// The projects pages' reads (docs/renderer/implementation-plan.md, "How the infinite lists work").

/** The projects list (`projects.list`), each with its task stats, paged by core's cursor. */
export function projectListQuery({ trpc }: WorkspaceApi, input: ProjectListInput) {
  return trpc.projects.list.infiniteQueryOptions(input, {
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * A group of the All view (one status's projects): its first `pages` pages of `projects.list` as
 * one list, as the tasks page's groups load theirs (`useQueries` has no infinite form). "Show more"
 * asks for one more page.
 */
export function projectGroupQuery(
  { trpc, ipc }: WorkspaceApi,
  input: ProjectListInput,
  pages: number,
) {
  return queryOptions({
    queryKey: [...trpc.projects.list.queryKey(input), { pages }],
    queryFn: async (): Promise<Page<ProjectListItem>> => {
      const items: ProjectListItem[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < pages; page++) {
        const next = await ipc.projects.list.query({ ...input, cursor });
        items.push(...next.items);
        cursor = next.nextCursor;
        if (cursor === null) break;
      }
      return { items, nextCursor: cursor };
    },
  });
}

/** The notes of a project, newest edit first, for its Notes tab. */
export function projectNotesQuery({ trpc }: WorkspaceApi, projectId: Project['id']) {
  return trpc.notes.list.infiniteQueryOptions(
    { filter: { projectId }, sort: { sortBy: 'updatedAt', direction: 'desc' }, limit: 100 },
    { getNextPageParam: (page) => page.nextCursor },
  );
}

// the project's open tasks, subtasks included: one in progress or due soon is what's next, even
// under a parent that isn't
const upNextFilter = (projectId: Project['id']) => ({
  projectId,
  status: [TaskStatus.IN_PROGRESS, TaskStatus.NOT_STARTED],
});

/**
 * The Overview's Up next: the project's open tasks, subtasks included (each row shows its parent's
 * pill), soonest due first (core puts those with no due date last). The section shows those in
 * progress first, then the rest, three at most.
 */
export function upNextQuery({ trpc }: WorkspaceApi, projectId: Project['id']) {
  return trpc.tasks.list.queryOptions({
    filter: upNextFilter(projectId),
    sort: { sortBy: 'dueDate', direction: 'asc' },
    limit: 20,
  });
}

/**
 * The tasks in progress Up next leads with, as many as it shows. Read on their own: among the
 * twenty soonest due there may be none, when twenty open tasks are due before one in progress or
 * it has no due date, and Up next then showed three not started.
 */
export function upNextInProgressQuery({ trpc }: WorkspaceApi, projectId: Project['id']) {
  return trpc.tasks.list.queryOptions({
    filter: { projectId, status: [TaskStatus.IN_PROGRESS] },
    sort: { sortBy: 'dueDate', direction: 'asc' },
    limit: 3,
  });
}

/** How many tasks Up next is drawn from (`tasks.count`): all of them, not only the page it read. */
export function upNextCountQuery({ trpc }: WorkspaceApi, projectId: Project['id']) {
  return trpc.tasks.count.queryOptions({ filter: upNextFilter(projectId) });
}

/** The Overview's Notes: the three edited last. */
export function overviewNotesQuery({ trpc }: WorkspaceApi, projectId: Project['id']) {
  return trpc.notes.list.queryOptions({
    filter: { projectId },
    sort: { sortBy: 'updatedAt', direction: 'desc' },
    limit: 3,
  });
}
