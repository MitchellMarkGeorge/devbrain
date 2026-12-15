import { Add, Display, Filter } from '@renderer/components/ui/icons';
import { Button, Page, PageContent } from '@renderer/components';
import { NotesLoading } from '@renderer/features/notes/components/views/NotesStates';
import { TasksLoading } from '@renderer/features/tasks/components/views/TasksStates';
import { projectRoute } from '../../api/route-api';
import type { ProjectTab } from '../../api/search';
import { ProjectOverviewSkeleton } from './ProjectOverviewSkeleton';
import { ProjectTabs, ProjectTabsBar } from './ProjectTabs';

/**
 * A project's page while its loader is slow (the route's pending page: the project itself is
 * being read), in the shape of what loads, so nothing moves when it arrives. The tabs are the real
 * ones (they need nothing read, and switch as they do on the page), with the tab's actions at the
 * row's end, held disabled until the project is there; then the tab in the URL: the Overview's
 * two columns, or the Tasks or Notes tab's own loading rows, as their lists draw them.
 */
export function ProjectPending() {
  const tab = projectRoute.useSearch().tab ?? 'overview';
  const navigate = projectRoute.useNavigate();
  const setTab = (next: ProjectTab) => {
    navigate({ search: { tab: next === 'overview' ? undefined : next } });
  };
  const tabs = <ProjectTabs tab={tab} onTabChange={setTab} />;
  return (
    <Page aria-busy title="Projects" data-testid="project-pending">
      {tab === 'overview' && (
        <>
          <ProjectTabsBar tabs={tabs} />
          <ProjectOverviewSkeleton />
        </>
      )}
      {tab === 'tasks' && (
        <>
          <ProjectTabsBar
            tabs={tabs}
            end={
              <>
                <Button icon={Filter} disabled>
                  Filter
                </Button>
                <Button icon={Display} disabled>
                  Display
                </Button>
              </>
            }
          />
          <PageContent layout="list">
            <TasksLoading />
          </PageContent>
        </>
      )}
      {tab === 'notes' && (
        <>
          <ProjectTabsBar
            tabs={tabs}
            end={
              <Button icon={Add} disabled>
                New note
              </Button>
            }
          />
          <PageContent layout="list">
            <NotesLoading view="list" />
          </PageContent>
        </>
      )}
    </Page>
  );
}
