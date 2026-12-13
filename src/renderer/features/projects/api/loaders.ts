import { noop } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import type { ProjectId } from '@common/ids';
import { isId } from '@common/ids';
import type { RouterContext } from '@renderer/app/router';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { loadTasks } from '@renderer/features/tasks/api/loaders';
import { primeMentions } from '@renderer/shared/api/loaders';
import {
  overviewNotesQuery,
  projectGroupQuery,
  projectListQuery,
  projectNotesQuery,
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
 * All view's list, the first page of each status's group.
 */
export async function loadProjects({ queryClient }: RouterContext, search: ProjectsSearch) {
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
 * The project page: the project (a missing one is the route's not-found), what mentions it, the
 * tabs' counts (its stats and its notes, which are the Notes tab's list), then the tab's first
 * data: the Overview's latest notes or the Tasks tab's view (as the tasks page loads it).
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
  // the tabs' counts, on every tab: its tasks from the stats, its notes from the Notes tab's list
  const counts = Promise.all([
    queryClient.query({ ...trpc.projects.stats.queryOptions({ id }), staleTime: 'static' }),
    queryClient.infiniteQuery({ ...projectNotesQuery(id), staleTime: 'static' }),
  ]).catch(noop);
  const tab = search.tab ?? 'overview';
  if (tab === 'tasks') {
    await loadTasks(context, projectTasksSearch(search, id));
  } else if (tab === 'overview') {
    await queryClient.query({ ...overviewNotesQuery(id), staleTime: 'static' });
  }
  await Promise.all([mentions, counts]);
}
