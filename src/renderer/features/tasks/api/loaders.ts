import { noop } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import { DateTime } from 'luxon';
import type { TaskId } from '@common/ids';
import { isId } from '@common/ids';
import type { RouterContext } from '@renderer/app/router';
import { primeLinks, primeMentions, primeWithin } from '@renderer/shared/api/loaders';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { groupDefs, PRIMED_GROUPS } from '../lib/groups';
import { groupTasksQuery, projectGroupsQuery, subtasksQuery, taskTreeQuery } from './queries';
import {
  resolveTasksSearch,
  taskListInput,
  type ResolvedTasksSearch,
  type TasksScope,
  type TasksSearch,
} from './search';
import { loadSheet } from '@renderer/sheets/load-sheet';
import type { SheetId } from '@renderer/shared/lib/sheet';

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
 * The list page: the settings (its defaults), and the view's first data: the list's first page,
 * or the group view's projects and its first groups, for `PAGE_LOAD_WAIT_MS` at most
 * (`primeWithin`). Switching view, filters or tab runs this again: a quick read draws the new view
 * whole; a slow one draws the page's header at once and the list's own loading state under it,
 * never a pending page in its place. Then what the board's sheet draws from (`loadSheet`).
 */
export async function loadTasks(context: RouterContext, search: TasksSearch, scope?: TasksScope) {
  const { queryClient, trpc } = context;
  const settings = await queryClient.query({
    ...trpc.settings.get.queryOptions(),
    staleTime: 'static',
  });
  const resolved = resolveTasksSearch(search, settings, scope);
  // side by side: each waits 100ms at most, so together they stay under the pending page's 150
  await Promise.all([
    primeWithin(primeView(context, resolved)),
    loadSheet(context, { id: resolved.sheet }),
  ]);
}

/** The view's first data: the list's first page, or the group view's projects and first groups. */
async function primeView({ queryClient }: RouterContext, resolved: ResolvedTasksSearch) {
  if (resolved.view === 'list') {
    await queryClient.infiniteQuery({
      ...taskTreeQuery(taskListInput(resolved, today())),
      staleTime: 'static',
    });
  }
  if (resolved.view === 'group') {
    // the first page of project groups: the view asks for more as the last one comes into view
    const projects =
      resolved.groupBy === 'project'
        ? (
            await queryClient.infiniteQuery({
              ...projectGroupsQuery(resolved, today()),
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
          ...groupTasksQuery(taskListInput(resolved, today(), def.filter), 1),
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
 * The task page: the task (a missing one is the route's not-found), the event or note it links
 * to and what mentions it, for their pills; its subtasks after.
 */
export async function loadTask(context: RouterContext, id: TaskId) {
  const { queryClient, trpc } = context;
  const mentions = primeMentions(context, id);
  let task;
  try {
    task = await queryClient.query({ ...trpc.tasks.get.queryOptions({ id }), staleTime: 'static' });
  } catch (error) {
    if (ipcErrorCode(error) === 'not_found') throw notFound();
    throw error;
  }
  queryClient.infiniteQuery({ ...subtasksQuery(id), staleTime: 'static' }).catch(noop);
  await Promise.all([primeLinks(context, task), mentions]);
}
