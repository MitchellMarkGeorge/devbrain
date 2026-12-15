import { useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  GroupHeading,
  PROJECT_STATUS_LABELS,
  ProjectStatusIcon,
  type ProjectListGroup,
} from '@renderer/components';
import type { ProjectListItem } from '@common/types';
import { trpc } from '@renderer/ipc';
import { today } from '@renderer/features/tasks/api/loaders';
import { projectGroupQuery } from '../../api/queries';
import {
  PROJECT_GROUPS,
  PROJECT_STATUS_OF,
  projectGroupInput,
  type ResolvedProjectsSearch,
} from '../../api/search';
import { ProjectListFrame } from './ProjectListFrame';
import { ProjectsEmptyState, ProjectsErrorState, ProjectsLoading } from './ProjectsStates';
import styles from './ProjectsView.module.css';

export interface ProjectsGroupsProps {
  resolved: ResolvedProjectsSearch;
  filtered: boolean;
  onClearFilters: () => void;
}

/**
 * The All view's list (the proposal's "All groups by status"): one `ProjectList` with a heading
 * per status (Active, Not started, On hold, Completed), each group its own query
 * (`projectGroupQuery`, all of them in one `useQueries`, primed by the route's loader), under the
 * page's filters and sort. A group with no projects is left out; one with more to load ends with
 * "Show more".
 */
export function ProjectsGroups({ resolved, filtered, onClearFilters }: ProjectsGroupsProps) {
  const queryClient = useQueryClient();
  // how many pages each group has shown; "Show more" adds one
  const [pages, setPages] = useState<Readonly<Record<string, number>>>({});
  const day = today();
  const results = useQueries({
    queries: PROJECT_GROUPS.map((status) => {
      const input = projectGroupInput(resolved, status, day);
      const shownPages = pages[status] ?? 1;
      return {
        ...projectGroupQuery(input, shownPages),
        // while "Show more" loads the next page, the pages shown so far stay on screen
        placeholderData: () =>
          shownPages > 1
            ? queryClient.getQueryData(projectGroupQuery(input, shownPages - 1).queryKey)
            : undefined,
      };
    }),
  });

  if (results.some((result) => result.isPending)) return <ProjectsLoading grouped />;
  if (results.every((result) => result.isError)) {
    return (
      <ProjectsErrorState
        onRetry={() => queryClient.refetchQueries({ queryKey: trpc.projects.list.pathKey() })}
      />
    );
  }

  const groups: ProjectListGroup<ProjectListItem>[] = PROJECT_GROUPS.flatMap((status, i) => {
    const result = results[i];
    const projects = result.data?.items ?? [];
    if (projects.length === 0) return [];
    const more = (result.data?.nextCursor ?? null) !== null;
    return [
      {
        id: status,
        heading: (
          <GroupHeading
            label={PROJECT_STATUS_LABELS[PROJECT_STATUS_OF[status]]}
            icon={<ProjectStatusIcon status={PROJECT_STATUS_OF[status]} size={14} decorative />}
            // the count once every page has loaded; none while more are to come
            count={more ? undefined : projects.length}
          />
        ),
        projects,
        footer: more ? (
          <div className={styles.more}>
            <Button
              size="sm"
              variant="ghost"
              disabled={result.isFetching}
              onClick={() =>
                setPages((current) => ({ ...current, [status]: (current[status] ?? 1) + 1 }))
              }
            >
              Show more
            </Button>
          </div>
        ) : undefined,
      },
    ];
  });

  if (groups.length === 0) {
    return <ProjectsEmptyState view="all" filtered={filtered} onClearFilters={onClearFilters} />;
  }
  return <ProjectListFrame groups={groups} />;
}
