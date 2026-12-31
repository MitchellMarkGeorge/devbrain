import { notFound } from '@tanstack/react-router';
import type { ProjectId } from '@common/ids';
import { isId } from '@common/ids';
import type { WorkspaceContext } from '@renderer/app/router';
import { primeTasks } from '@renderer/features/tasks/api/loaders';
import { loadPage, primeMentions } from '@renderer/shared/api/loaders';
import {
  overviewNotesQuery,
  projectGroupQuery,
  projectListQuery,
  projectNotesQuery,
  upNextCountQuery,
  upNextInProgressQuery,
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
 * The list page (`loadPage`): the first page of projects, with their stats, for the filters in the
 * URL; in the All view's list, the first page of each status's group. A slower read draws the
 * page's header at once and the list's loading state under it.
 */
export function loadProjects(context: WorkspaceContext, search: ProjectsSearch) {
  return loadPage(primeProjects(context, search));
}

async function primeProjects(context: WorkspaceContext, search: ProjectsSearch) {
  const { queryClient } = context;
  const resolved = resolveProjectsSearch(search);
  if (isGroupedProjects(resolved)) {
    await Promise.all(
      PROJECT_GROUPS.map((status) =>
        queryClient.query({
          ...projectGroupQuery(context, projectGroupInput(resolved, status, today()), 1),
          staleTime: 'static',
        }),
      ),
    );
    return;
  }
  await queryClient.infiniteQuery({
    ...projectListQuery(context, projectListInput(resolved, today())),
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
 * The project page (`loadPage`): the project, its stats and what mentions it, and the tab's first
 * data: the Overview's Up next and latest notes (its Progress draws from the stats), the Tasks
 * tab's view (as the tasks page reads it), or the notes. A missing project is the page's to show
 * (its not-found).
 */
export function loadProject(context: WorkspaceContext, id: ProjectId, search: ProjectSearch) {
  const { queryClient, trpc } = context;
  const tab = search.tab ?? 'overview';
  return loadPage(
    queryClient.query({ ...trpc.projects.get.queryOptions({ id }), staleTime: 'static' }),
    queryClient.query({ ...trpc.projects.stats.queryOptions({ id }), staleTime: 'static' }),
    primeMentions(context, id),
    ...(tab === 'notes'
      ? [queryClient.infiniteQuery({ ...projectNotesQuery(context, id), staleTime: 'static' })]
      : tab === 'tasks'
        ? [primeTasks(context, projectTasksSearch(search, id))]
        : [
            queryClient.query({ ...upNextQuery(context, id), staleTime: 'static' }),
            queryClient.query({ ...upNextInProgressQuery(context, id), staleTime: 'static' }),
            queryClient.query({ ...upNextCountQuery(context, id), staleTime: 'static' }),
            queryClient.query({ ...overviewNotesQuery(context, id), staleTime: 'static' }),
          ]),
  );
}
