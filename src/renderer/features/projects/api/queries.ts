import { queryOptions } from '@tanstack/react-query';
import { TaskStatus, type Page, type Project, type ProjectListItem } from '@common/types';
import { ipc, trpc } from '@renderer/ipc';
import type { ProjectListInput } from './search';

// The projects pages' reads (docs/renderer/implementation-plan.md, "How the infinite lists work").

/** The projects list (`projects.list`), each with its task stats, paged by core's cursor. */
export function projectListQuery(input: ProjectListInput) {
  return trpc.projects.list.infiniteQueryOptions(input, {
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * A group of the All view (one status's projects): its first `pages` pages of `projects.list` as
 * one list, as the tasks page's groups load theirs (`useQueries` has no infinite form). "Show more"
 * asks for one more page.
 */
export function projectGroupQuery(input: ProjectListInput, pages: number) {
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
export function projectNotesQuery(projectId: Project['id']) {
  return trpc.notes.list.infiniteQueryOptions(
    { filter: { projectId }, sort: { sortBy: 'updatedAt', direction: 'desc' }, limit: 100 },
    { getNextPageParam: (page) => page.nextCursor },
  );
}

/**
 * The Overview's Up next: the project's open top-level tasks, soonest due first (core puts those
 * with no due date last). The section shows those in progress first, then the rest, three at most.
 */
export function upNextQuery(projectId: Project['id']) {
  return trpc.tasks.list.queryOptions({
    filter: {
      projectId,
      status: [TaskStatus.IN_PROGRESS, TaskStatus.NOT_STARTED],
      excludeSubtasks: true,
    },
    sort: { sortBy: 'dueDate', direction: 'asc' },
    limit: 20,
  });
}

/** The Overview's Notes: the three edited last. */
export function overviewNotesQuery(projectId: Project['id']) {
  return trpc.notes.list.queryOptions({
    filter: { projectId },
    sort: { sortBy: 'updatedAt', direction: 'desc' },
    limit: 3,
  });
}
