import { noop } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import { DateTime } from 'luxon';
import type { TaskId } from '@common/ids';
import { isId } from '@common/ids';
import type { RouterContext } from '@renderer/app/router';
import { primeLinks, primeMentions } from '@renderer/shared/api/loaders';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { groupDefs, PRIMED_GROUPS } from '../lib/groups';
import { groupTasksQuery, outsideFocusQuery, subtasksQuery, taskTreeQuery } from './queries';
import {
  outsideFocusInput,
  resolveTasksSearch,
  taskListInput,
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
 * or the group view's projects and its first groups. Switching view runs this again, and the old
 * view stays up until it's done, so the new one draws whole, never empty first. Then what the
 * board's sheet draws from (`loadSheet`).
 */
export async function loadTasks(context: RouterContext, search: TasksSearch, scope?: TasksScope) {
  const { queryClient, trpc } = context;
  const settings = await queryClient.query({
    ...trpc.settings.get.queryOptions(),
    staleTime: 'static',
  });
  const resolved = resolveTasksSearch(search, settings, scope);
  if (resolved.view === 'list') {
    await queryClient.infiniteQuery({
      ...taskTreeQuery(taskListInput(resolved, today())),
      staleTime: 'static',
    });
  }
  if (resolved.view === 'group') {
    const projects =
      resolved.groupBy === 'project'
        ? (
            await queryClient.query({
              ...trpc.projects.list.queryOptions({ limit: 200 }),
              staleTime: 'static',
            })
          ).items
        : [];
    const defs = groupDefs(resolved, today(), projects).slice(0, PRIMED_GROUPS);
    await Promise.all(
      defs.map((def) =>
        queryClient.query({
          ...groupTasksQuery(taskListInput(resolved, today(), def.filter), 1),
          staleTime: 'static',
        }),
      ),
    );
  }
  // the Focus page's closing line: how many open tasks it leaves out
  if (resolved.scope === 'focus') {
    await queryClient.query({
      ...outsideFocusQuery(outsideFocusInput(resolved, today())),
      staleTime: 'static',
    });
  }
  await loadSheet(context, { id: resolved.sheet });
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
 * to and what mentions it, for their pills; its subtasks after. Then what its sheet (its task
 * note) draws from.
 */
export async function loadTask(context: RouterContext, id: TaskId, sheet?: SheetId) {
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
  await Promise.all([primeLinks(context, task), mentions, loadSheet(context, { id: sheet })]);
}
