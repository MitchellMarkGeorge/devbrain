import { GroupLoadError } from '@renderer/components';
import { useGroupedPages } from '@renderer/shared/hooks/use-grouped-pages';
import {
  Button,
  GroupHeading,
  PROJECT_STATUS_LABELS,
  ProjectStatusIcon,
  type ProjectListGroup,
} from '@renderer/components';
import type { ProjectListItem } from '@common/types';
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
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

export interface ProjectsGroupsProps {
  resolved: ResolvedProjectsSearch;
  filtered: boolean;
  onClearFilters: () => void;
}

/**
 * The All view's list (the proposal's "All groups by status"): one `ProjectList` with a heading
 * per status (Active, Not started, On hold, Completed), each group its own infinite query
 * (`projectGroupQuery`, all at once through `useGroupedPages`, primed by the route's loader), under the
 * page's filters and sort. A group with no projects is left out; one with more to load ends with
 * "Show more".
 */
export function ProjectsGroups({ resolved, filtered, onClearFilters }: ProjectsGroupsProps) {
  const api = useWorkspaceApi();
  const day = today();
  // every status's group at once: there are four
  const grouped = useGroupedPages(
    PROJECT_GROUPS.map((status) => ({
      id: String(status),
      query: (pages: number) =>
        projectGroupQuery(api, projectGroupInput(resolved, status, day), pages),
    })),
  );

  if (grouped.priming) return <ProjectsLoading grouped />;
  if (PROJECT_GROUPS.every((status) => grouped.groups[String(status)].error)) {
    return <ProjectsErrorState onRetry={grouped.retry} />;
  }

  const groups: ProjectListGroup<ProjectListItem>[] = PROJECT_GROUPS.flatMap((status) => {
    const state = grouped.groups[String(status)];
    const projects = state.items;
    // a group whose read failed stays, to say so: left out, the list would only look shorter
    if (projects.length === 0 && !state.error) return [];
    const more = state.hasNextPage;
    return [
      {
        id: status,
        heading: (
          <GroupHeading
            label={PROJECT_STATUS_LABELS[PROJECT_STATUS_OF[status]]}
            icon={<ProjectStatusIcon status={PROJECT_STATUS_OF[status]} size={14} decorative />}
            // the count once every page has loaded; none while more are to come
            count={more || state.error ? undefined : projects.length}
          />
        ),
        projects,
        footer: state.error ? (
          <GroupLoadError
            noun="projects"
            onRetry={() => grouped.retryGroup(String(status))}
            retrying={state.fetching}
          />
        ) : more ? (
          <div className={styles.more}>
            <Button
              size="sm"
              variant="ghost"
              disabled={state.fetching}
              onClick={() => grouped.showMore(String(status))}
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
