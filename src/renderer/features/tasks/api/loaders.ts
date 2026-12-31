import { noop } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import { DateTime } from 'luxon';
import type { TaskId } from '@common/ids';
import { isId } from '@common/ids';
import type { WorkspaceContext } from '@renderer/app/router';
import { loadPage, primeLinks, primeMentions } from '@renderer/shared/api/loaders';
import { groupDefs, PRIMED_GROUPS } from '../lib/groups';
import { groupTasksQuery, projectGroupsQuery, primeSubtasks, taskTreeQuery } from './queries';
import {
  resolveTasksSearch,
  taskListInput,
  type ResolvedTasksSearch,
  type TasksScope,
  type TasksSearch,
} from './search';
import { primeSheet } from '@renderer/sheets/load-sheet';
import { taskNoteQuery } from './queries';
import type { SheetId } from '@renderer/shared/lib/sheet';
import { trpc as appTrpc } from '@renderer/ipc';

// What the tasks routes load before their first frame (routes/app/$workspaceId/tasks/): they only
// prime React Query's cache, which the pages read.

/** The start of today: the day the page's due filters are on (the same key the page builds). */
export function today(): Date {
  return DateTime.now().startOf('day').toJSDate();
}

/** What a list's loader depends on: its view and filters, and the task in the board's sheet. */
export function tasksLoaderDeps({ search }: { search: TasksSearch }): TasksSearch {
  return search;
}

/** What a detail page's loader depends on beside its id: the item in its sheet. */
export function sheetLoaderDeps({ search }: { search: { sheet?: SheetId } }) {
  return { sheet: search.sheet };
}

/**
 * The list page (`loadPage`): the view's first data (the list's first page, or the group view's
 * projects and its first groups) and what the board's sheet draws from. Switching view, filters or
 * tab runs this again: a quick read draws the new view whole; a slow one draws the page's header at
 * once and the list's own loading state under it.
 */
export function loadTasks(context: WorkspaceContext, search: TasksSearch, scope?: TasksScope) {
  return loadPage(primeTasks(context, search, scope));
}

/**
 * The tasks views' reads, as `loadTasks` waits for them: the view's first data and its sheet's. A
 * project's Tasks tab primes the same, inside its own page's wait.
 */
export async function primeTasks(
  context: WorkspaceContext,
  search: TasksSearch,
  scope?: TasksScope,
) {
  const { queryClient } = context;
  // read by the workspace's route: already there
  const settings = await queryClient.query({
    ...appTrpc.settings.get.queryOptions(),
    staleTime: 'static',
  });
  const resolved = resolveTasksSearch(search, settings, scope);
  await Promise.allSettled([
    primeView(context, resolved),
    primeSheet(context, { id: resolved.sheet }),
  ]);
}

/** The view's first data: the list's first page, or the group view's projects and first groups. */
async function primeView(context: WorkspaceContext, resolved: ResolvedTasksSearch) {
  const { queryClient } = context;
  if (resolved.view === 'list') {
    await queryClient.infiniteQuery({
      ...taskTreeQuery(context, taskListInput(resolved, today())),
      staleTime: 'static',
    });
  }
  if (resolved.view === 'group') {
    // the first page of project groups: the view asks for more as the last one comes into view
    const projects =
      resolved.groupBy === 'project'
        ? (
            await queryClient.infiniteQuery({
              ...projectGroupsQuery(context, resolved, today()),
              staleTime: 'static',
            })
          ).pages[0]
        : undefined;
    const defs = groupDefs(
      resolved,
      today(),
      projects?.items ?? [],
      (projects?.nextCursor ?? null) !== null,
    ).slice(0, PRIMED_GROUPS);
    await Promise.all(
      defs.map((def) =>
        queryClient.query({
          ...groupTasksQuery(context, taskListInput(resolved, today(), def.filter), 1),
          staleTime: 'static',
        }),
      ),
    );
  }
}

/** The task page's id, checked: anything but a task id is no page. */
export const parseTaskParams = {
  parse: ({ taskId }: { taskId: string }): { taskId: TaskId } => {
    if (!isId('task', taskId)) throw notFound();
    return { taskId };
  },
  stringify: ({ taskId }: { taskId: TaskId }) => ({ taskId }),
};

/**
 * The task page (`loadPage`): the task, the event or note it links to, its task note and what
 * mentions it, for their pills; its subtasks after; and what the note in its sheet draws from. A
 * missing task is the page's to show (its not-found).
 */
export function loadTask(context: WorkspaceContext, id: TaskId, sheet?: SheetId) {
  const { queryClient, trpc } = context;
  return loadPage(
    primeMentions(context, id),
    queryClient.query({ ...taskNoteQuery(context, id), staleTime: 'static' }),
    primeSheet(context, { id: sheet }),
    queryClient
      .query({ ...trpc.tasks.get.queryOptions({ id }), staleTime: 'static' })
      .then((task) => {
        primeSubtasks(context, queryClient, id, 'static').catch(noop);
        return primeLinks(context, task);
      }),
  );
}
