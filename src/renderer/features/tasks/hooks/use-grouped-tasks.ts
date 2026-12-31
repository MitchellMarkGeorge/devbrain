import type { TaskTreeItem } from '@common/types';
import {
  useGroupedPages,
  type GroupedPages,
  type GroupedPagesState,
} from '@renderer/shared/hooks/use-grouped-pages';
import { groupTasksQuery } from '../api/queries';
import { taskListInput, type ResolvedTasksSearch } from '../api/search';
import { PRIMED_GROUPS, type TaskGroupDef } from '../lib/groups';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/** One group's tasks as the group view draws them. */
export type GroupState = GroupedPagesState<TaskTreeItem>;

/**
 * The group view's tasks (`useGroupedPages`): one infinite query per group (`groupTasksQuery`,
 * the page's filters and the group's), the first `PRIMED_GROUPS` at once and each further one once
 * its heading has been on screen, as a grouping by project can have many groups.
 */
export function useGroupedTasks(
  resolved: ResolvedTasksSearch,
  today: Date,
  defs: readonly TaskGroupDef[],
): GroupedPages<TaskTreeItem> {
  const api = useWorkspaceApi();
  return useGroupedPages(
    defs.map((def) => ({
      id: def.id,
      query: (pages: number) =>
        groupTasksQuery(api, taskListInput(resolved, today, def.filter), pages),
    })),
    { primed: PRIMED_GROUPS },
  );
}
