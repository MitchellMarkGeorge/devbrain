import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type HomeData } from '../lib/summary';
import { homeQueries } from '../api/queries';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/**
 * Home's data for `today`, or undefined until every read has answered once. At midnight the keys
 * change, and the previous day's data stays up until the new day's arrives (so Home never blanks).
 */
export function useHomeData(today: Date, now: Date) {
  const api = useWorkspaceApi();
  const queries = homeQueries(api, today);
  const keep = { placeholderData: keepPreviousData };
  const events = useQuery({ ...queries.events, ...keep });
  const blocks = useQuery({ ...queries.blocks, ...keep });
  const todayTasks = useQuery({ ...queries.todayTasks, ...keep });
  const todayCount = useQuery({ ...queries.todayCount, ...keep });
  const overdueTasks = useQuery({ ...queries.overdueTasks, ...keep });
  const overdueCount = useQuery({ ...queries.overdueCount, ...keep });
  const anyTask = useQuery(queries.anyTask);
  const dueProjects = useQuery({ ...queries.dueProjects, ...keep });
  const recentProjects = useQuery(queries.recentProjects);
  const recentNotes = useQuery(queries.recentNotes);
  const integrations = useQuery(queries.integrations);
  const all = [
    events,
    blocks,
    todayTasks,
    todayCount,
    overdueTasks,
    overdueCount,
    anyTask,
    dueProjects,
    recentProjects,
    recentNotes,
    integrations,
  ];

  const data: HomeData | undefined =
    events.data &&
    blocks.data &&
    todayTasks.data &&
    todayCount.data !== undefined &&
    overdueTasks.data &&
    overdueCount.data !== undefined &&
    anyTask.data &&
    dueProjects.data &&
    recentProjects.data &&
    recentNotes.data &&
    integrations.data
      ? {
          now,
          events: events.data,
          blocks: blocks.data,
          todayTasks: todayTasks.data.items,
          todayCount: todayCount.data,
          overdueTasks: overdueTasks.data.items,
          overdueCount: overdueCount.data,
          hasTasks: anyTask.data.items.length > 0,
          dueProjects: dueProjects.data.items,
          recentProjects: recentProjects.data.items,
          recentNotes: recentNotes.data.items.flatMap((recent) =>
            recent.entityType === 'notes' ? [recent.entity] : [],
          ),
          integrations: integrations.data,
        }
      : undefined;
  return {
    data,
    isError: !data && all.some((query) => query.isError),
    retry: () => {
      for (const query of all) if (query.isError) query.refetch();
    },
  };
}
