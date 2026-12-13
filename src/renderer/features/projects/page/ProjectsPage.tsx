import { Page, PageContent } from '@renderer/components';
import { CLEAR_PROJECT_FILTERS, hasProjectFilters, isGroupedProjects } from '../api/search';
import { useProjectsSearch } from '../hooks/use-projects-search';
import { ProjectsFlat } from '../components/views/ProjectsFlat';
import { ProjectsGroups } from '../components/views/ProjectsGroups';
import { ProjectsHeader } from '../components/views/ProjectsToolbar';

/**
 * The projects page (`/app/$workspaceId/projects`), as the tasks page: the header (the views
 * Active, Not started, On hold, Completed and All; Filter and Display; the filters set), over the
 * list (in All grouped by status, unless Display › Group by is None) or the cards. Rows select, with the selection bar (Status S, Due
 * D, Favorite F, Move to trash) and the list keys.
 */
export function ProjectsPage() {
  const { search, resolved, setSearch } = useProjectsSearch();
  const shared = {
    resolved,
    filtered: hasProjectFilters(search),
    onClearFilters: () => setSearch(CLEAR_PROJECT_FILTERS),
  };
  return (
    <Page title="Projects">
      <ProjectsHeader resolved={resolved} setSearch={setSearch} />
      <PageContent
        layout={resolved.view === 'card' ? 'grid' : 'list'}
        data-testid="page"
        data-view={resolved.view}
      >
        {isGroupedProjects(resolved) ? (
          <ProjectsGroups {...shared} />
        ) : (
          <ProjectsFlat {...shared} />
        )}
      </PageContent>
    </Page>
  );
}
