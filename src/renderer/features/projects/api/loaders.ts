import { noop } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import type { ProjectId } from '@common/ids';
import { isId } from '@common/ids';
import type { RouterContext } from '@renderer/app/router';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { loadTasks } from '@renderer/features/tasks/api/loaders';
import { primeMentions, primeWithin } from '@renderer/shared/api/loaders';
import {
  overviewNotesQuery,
  projectGroupQuery,
  projectListQuery,
  projectNotesQuery,
  upNextCountQuery,
  upNextQuery,
} from './queries';
import {
  isGroupedProjects,
  PROJECT_GROUPS,
  projectGroupInput,
  projectListInput,
  projectTasksSearch,
  resolveProjectsSearch,
  type ProjectSearch,
  type ProjectsSearch,
} from './search';

import { today } from '@renderer/features/tasks/api/loaders';

// What the projects routes load before their first frame (routes/app/$workspaceId/projects/):
// they only prime React Query's cache, which the pages read.

/**
 * The list page: the first page of projects, with their stats, for the filters in the URL; in the
 * All view's list, the first page of each status's group. For `PAGE_LOAD_WAIT_MS` at most: a slower
 * read draws the page's header at once and the list's loading state under it (`primeWithin`).
 */
export function loadProjects(context: RouterContext, search: ProjectsSearch) {
  return primeWithin(primeProjects(context, search));
}

async function primeProjects({ queryClient }: RouterContext, search: ProjectsSearch) {
  const resolved = resolveProjectsSearch(search);
  if (isGroupedProjects(resolved)) {
    await Promise.all(
      PROJECT_GROUPS.map((status) =>
        queryClient.query({
          ...projectGroupQuery(projectGroupInput(resolved, status, today()), 1),
          staleTime: 'static',
        }),
      ),
    );
    return;
  }
  await queryClient.infiniteQuery({
    ...projectListQuery(projectListInput(resolved, today())),
    staleTime: 'static',
  });
}

/** The project page's id, checked: anything but a project id is no page. */
export const parseProjectParams = {
  parse: ({ projectId }: { projectId: string }): { projectId: ProjectId } => {
    if (!isId('project', projectId)) throw notFound();
    return { projectId };
  },
  stringify: ({ projectId }: { projectId: ProjectId }) => ({ projectId }),
};

/** What the project page's loader depends on: everything but the board's sheet. */
export function projectLoaderDeps({ search }: { search: ProjectSearch }): ProjectSearch {
  return { ...search, sheet: undefined };
}

/**
 * The project page: the project (a missing one is the route's not-found), its stats and what
 * mentions it, then the tab's first data: the Overview's stats (its Progress), its Up next and
 * latest notes, the Tasks tab's view (as the tasks page loads it), or the notes.
 */
export async function loadProject(context: RouterContext, id: ProjectId, search: ProjectSearch) {
  const { queryClient, trpc } = context;
  const mentions = primeMentions(context, id);
  try {
    await queryClient.query({ ...trpc.projects.get.queryOptions({ id }), staleTime: 'static' });
  } catch (error) {
    if (ipcErrorCode(error) === 'not_found') throw notFound();
    throw error;
  }
  const stats = queryClient
    .query({ ...trpc.projects.stats.queryOptions({ id }), staleTime: 'static' })
    .catch(noop);
  const tab = search.tab ?? 'overview';
  if (tab === 'notes') {
    // as the notes page: a slow read draws the tab's header and its loading state
    await primeWithin(queryClient.infiniteQuery({ ...projectNotesQuery(id), staleTime: 'static' }));
  } else if (tab === 'tasks') {
    await loadTasks(context, projectTasksSearch(search, id));
  } else {
    // the Overview's Progress draws from the stats, and its sections from Up next and the notes:
    // there on its first frame
    await Promise.all([
      stats,
      queryClient.query({ ...upNextQuery(id), staleTime: 'static' }),
      queryClient.query({ ...upNextCountQuery(id), staleTime: 'static' }),
      queryClient.query({ ...overviewNotesQuery(id), staleTime: 'static' }),
    ]);
  }
  await mentions;
}
