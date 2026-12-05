import { createContext, createElement, useCallback, useContext, type ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import type { ProjectId } from '@common/ids';
import { trpc } from '@renderer/ipc';
import { focusRoute, tasksRoute } from '../api/route-api';
import {
  focusTasksSearch,
  resolveTasksSearch,
  type ResolvedTasksSearch,
  type TasksSearch,
} from '../api/search';

export interface SetTasksSearchOptions {
  /** a new history entry (Back undoes it); a toolbar change replaces the entry */
  push?: boolean;
}

/** The tasks views' state from the URL, and the function that changes it. */
export interface TasksSearchState {
  /** the params in the URL, without a fixed project's */
  search: TasksSearch;
  /** every missing param filled from the settings; `project` is the fixed project, if any */
  resolved: ResolvedTasksSearch;
  setSearch: (patch: Partial<TasksSearch>, options?: SetTasksSearchOptions) => void;
  /**
   * The project the views are fixed to (a project's Tasks tab): the Filter menu has no project,
   * Group by no "Project", and New Task files the task there.
   */
  project?: ProjectId;
  /**
   * The Focus page: its list is always grouped by Focus, so Display has no Group by. On the tasks
   * page (neither this nor `project`), Group by has no Focus.
   */
  focus?: boolean;
}

const TasksSearchContext = createContext<TasksSearchState | null>(null);

/** The context itself, for a piece also drawn outside the tasks views (their empty state). */
export const TasksSearchContextOrNull = TasksSearchContext;

/**
 * Gives the tasks views (toolbar, list, group view, board) the state they read: the tasks page's
 * own URL, or a project page's with its project fixed.
 */
export function TasksSearchProvider({
  value,
  children,
}: {
  value: TasksSearchState;
  children: ReactNode;
}) {
  return createElement(TasksSearchContext.Provider, { value }, children);
}

/** The tasks views' state, from the page around them (`TasksSearchProvider`). */
export function useTasksSearch(): TasksSearchState {
  const state = useContext(TasksSearchContext);
  if (!state) throw new Error('useTasksSearch needs a TasksSearchProvider');
  return state;
}

/**
 * The tasks page's state from its URL, every missing param filled from the settings, and the
 * function that changes it. A toolbar change replaces the history entry (Back goes to the
 * previous page, not the previous filter). The board's sheet is `useSheet`'s, which pushes.
 */
export function useTasksRouteSearch(): TasksSearchState {
  const search = tasksRoute.useSearch();
  const navigate = tasksRoute.useNavigate();
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const setSearch = useCallback(
    (patch: Partial<TasksSearch>, options: SetTasksSearchOptions = {}) => {
      // the tasks page has no Focus grouping (its Group by doesn't offer it)
      const { group_by, ...rest } = patch;
      const next =
        'group_by' in patch
          ? { ...rest, group_by: group_by === 'focus' ? undefined : group_by }
          : rest;
      navigate({
        search: (previous) => ({ ...previous, ...next }),
        replace: !options.push,
      });
    },
    [navigate],
  );
  return { search, resolved: resolveTasksSearch(search, settings), setSearch };
}

const toBoard = (view: TasksSearch['view']) => (view === 'board' ? ('board' as const) : undefined);

/**
 * The Focus page's state from its URL: the tasks page's filters and sort, over the list grouped
 * by Focus or the board. A change of grouping is dropped, and any view but the board is the list.
 */
export function useFocusRouteSearch(): TasksSearchState {
  const search = focusRoute.useSearch();
  const navigate = focusRoute.useNavigate();
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const setSearch = useCallback(
    (patch: Partial<TasksSearch>, options: SetTasksSearchOptions = {}) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { group_by, view, ...rest } = patch;
      // a patch that names a view sets it: the board, or none (the list grouped by Focus)
      const next = 'view' in patch ? { ...rest, view: toBoard(view) } : rest;
      navigate({
        search: (previous) => ({ ...previous, ...next }),
        replace: !options.push,
      });
    },
    [navigate],
  );
  return {
    search,
    resolved: resolveTasksSearch(focusTasksSearch(search), settings),
    setSearch,
    focus: true,
  };
}
