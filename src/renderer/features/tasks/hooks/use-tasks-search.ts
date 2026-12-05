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
   * The Focus page: the view is fixed to the list grouped by Focus, so Display has no layout and
   * no Group by, only the sort.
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
    (patch: Partial<TasksSearch>, options: SetTasksSearchOptions = {}) =>
      navigate({
        search: (previous) => ({ ...previous, ...patch }),
        replace: !options.push,
      }),
    [navigate],
  );
  return { search, resolved: resolveTasksSearch(search, settings), setSearch };
}

/**
 * The Focus page's state from its URL: the tasks page's filters and sort, with the view fixed to
 * the list grouped by Focus. A change to the view or the grouping is dropped.
 */
export function useFocusRouteSearch(): TasksSearchState {
  const search = focusRoute.useSearch();
  const navigate = focusRoute.useNavigate();
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const setSearch = useCallback(
    (patch: Partial<TasksSearch>, options: SetTasksSearchOptions = {}) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { view, group_by, sheet, ...rest } = patch;
      navigate({
        search: (previous) => ({ ...previous, ...rest }),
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
