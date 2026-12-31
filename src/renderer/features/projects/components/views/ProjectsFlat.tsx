import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ItemContextMenu, ProjectCard, VirtualCardGrid } from '@renderer/components';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { isSynced } from '@renderer/features/tasks/api/queries';
import { today } from '@renderer/features/tasks/api/loaders';
import { projectListQuery } from '../../api/queries';
import { projectListInput, type ResolvedProjectsSearch } from '../../api/search';
import { useProjectActions } from '../../hooks/use-project-actions';
import { ProjectStatusPill } from '../ProjectStatusPill';
import { ProjectListFrame } from './ProjectListFrame';
import { ProjectMenuItems } from './ProjectMenuItems';
import { ProjectsEmptyState, ProjectsErrorState, ProjectsLoading } from './ProjectsStates';
import styles from './ProjectsView.module.css';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

// a row of project cards: the card's 16px padding, three rows of text and the bar, and the gap
const CARD_ROW_HEIGHT = 148;

export interface ProjectsFlatProps {
  resolved: ResolvedProjectsSearch;
  filtered: boolean;
  onClearFilters: () => void;
}

/**
 * The projects as one list (a status's view) or as cards (Display › Cards, any view), from the
 * virtualized `projects.list`, each with its progress from the stats the list returns. A row or
 * card opens the project; right-click for Favorite and Move to trash; rows select, with the bar.
 */
export function ProjectsFlat({ resolved, filtered, onClearFilters }: ProjectsFlatProps) {
  const api = useWorkspaceApi();
  const openEntity = useOpenEntity();
  const actions = useProjectActions();
  const query = useInfiniteQuery(projectListQuery(api, projectListInput(resolved, today())));
  const projects = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );
  const onEndReached = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
  };

  if (query.isPending) return <ProjectsLoading />;
  if (query.isLoadingError) return <ProjectsErrorState onRetry={() => query.refetch()} />;
  if (projects.length === 0) {
    return (
      <ProjectsEmptyState
        view={resolved.status}
        filtered={filtered}
        onClearFilters={onClearFilters}
      />
    );
  }
  if (resolved.view === 'list') {
    return <ProjectListFrame projects={projects} onEndReached={onEndReached} />;
  }
  return (
    <div className={styles.region}>
      <VirtualCardGrid
        gap="md"
        items={projects}
        getKey={(project) => project.id}
        estimateRowHeight={CARD_ROW_HEIGHT}
        onEndReached={onEndReached}
        aria-label="Projects"
        renderItem={(project) => (
          <ItemContextMenu
            menu={<ProjectMenuItems project={project} actions={actions} />}
            render={
              <ProjectCard
                project={project}
                stats={project.stats}
                data-project-id={project.id}
                // its name is the button that opens it, stretched over the card; the status pill
                // beside it is a control of its own (a click in its menu, which React bubbles through
                // the portal, reaches no handler that opens the project)
                onOpen={() => openEntity({ id: project.id })}
                statusPill={
                  <ProjectStatusPill
                    status={project.status}
                    disabled={isSynced(project)}
                    onChange={(status) => actions.setStatus(project, status)}
                  />
                }
              />
            }
          />
        )}
      />
    </div>
  );
}
