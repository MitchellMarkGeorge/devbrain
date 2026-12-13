import { useCallback, useMemo, type ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import type { Project } from '@common/types';
import { trpc } from '@renderer/ipc';
import { resolveTasksSearch, type TasksSearch } from '@renderer/features/tasks/api/search';
import {
  TasksSearchProvider,
  type SetTasksSearchOptions,
  type TasksSearchState,
} from '@renderer/features/tasks/hooks/use-tasks-search';
import { TasksView } from '@renderer/features/tasks/components/views/TasksView';
import { projectRoute } from '../../api/route-api';
import { projectTasksSearch } from '../../api/search';

/**
 * The Tasks tab: the tasks page's views (list, grouped or board, with Filter and Display) over this
 * project's tasks, the project's tabs in place of the views, and each row without its project. Its
 * params live in the project page's URL beside `tab`; the project is fixed, so the Filter menu has
 * no project and a task created from its empty state is filed here. A trashed project's tasks are
 * drawn inert.
 */
export function ProjectTasksTab({
  project,
  tabs,
  trashed,
}: {
  project: Project;
  /** the project's tabs, at the start of the header's row */
  tabs: ReactNode;
  trashed: boolean;
}) {
  const search = projectRoute.useSearch();
  const navigate = projectRoute.useNavigate();
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const setSearch = useCallback(
    (patch: Partial<TasksSearch>, options: SetTasksSearchOptions = {}) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { project: _fixed, group_by, ...rest } = patch;
      // Focus has a page of its own: the tab doesn't group by it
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
  const state = useMemo<TasksSearchState>(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { tab, ...tasks } = search;
    return {
      search: tasks,
      resolved: resolveTasksSearch(projectTasksSearch(search, project.id), settings),
      setSearch,
      project: project.id,
    };
  }, [search, project.id, settings, setSearch]);
  return (
    <TasksSearchProvider value={state}>
      <TasksView showProjectPill={false} views={tabs} inert={trashed} />
    </TasksSearchProvider>
  );
}
