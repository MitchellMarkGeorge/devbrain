import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { Project } from '@common/types';
import { Inert, PageFavoriteButton, Page, PageContent } from '@renderer/components';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';
import { NotFoundPage } from '@renderer/shared/components/NotFoundPage';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import { useConfirmRestore } from '@renderer/shared/hooks/use-confirm-restore';
import { TrashedActions } from '@renderer/shared/components/Trashed';
import { useTrashActions } from '@renderer/features/trash/hooks/use-trash-actions';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { projectRoute } from '../api/route-api';
import type { ProjectTab } from '../api/search';
import { useProjectActions } from '../hooks/use-project-actions';
import { ProjectMenu } from '../components/detail/ProjectMenu';
import { ProjectNotesTab } from '../components/detail/ProjectNotesTab';
import { ProjectOverview } from '../components/detail/ProjectOverview';
import { ProjectTasksTab } from '../components/detail/ProjectTasksTab';
import { ProjectTabs, ProjectTabsBar } from '../components/detail/ProjectTabs';
import { ProjectLoading } from '../components/detail/ProjectLoading';
import { LoadError } from '@renderer/shared/components/LoadError';

/**
 * A project's page (`/app/$workspaceId/projects/$projectId`, Figma `7159:12540`, `7159:13218`,
 * `7159:13886`): the star and the "…" menu in the title bar, then the tabs in `?tab` (each an entry
 * in the history), as the list pages' views at the top of the page, each tab's actions at the
 * row's end: Overview (the project as a document, beside a rail of its properties, progress and notes,
 * laid out as a task's page), Tasks
 * n (the tasks views with the project fixed; Filter and Display) and Notes n (its notes as rows; New
 * note). A synced project's
 * fields are its provider's, so they are read-only here. One in the trash (opened from Trash) is
 * shown read-only under a "This project is in the trash" bar until it is restored. The loader has
 * the project before the first frame; a project deleted while it is open shows not-found.
 */
export function ProjectPage() {
  const { trpc } = useWorkspaceApi();
  const { projectId } = projectRoute.useParams();
  const project = useQuery(trpc.projects.get.queryOptions({ id: projectId }));
  // a visit to what is there: once it has loaded, not to an id that names nothing
  useRecordView(projectId, project.data !== undefined);
  if (project.data === undefined) {
    // the page's own not-found (gone, or deleted while open), and for any other failure its own
    // error, in its frame, with Retry
    if (project.isError && ipcErrorCode(project.error) === 'not_found') return <NotFoundPage />;
    if (project.isError) {
      return (
        <Page title="Projects">
          <PageContent>
            <LoadError
              title="This project couldn't be loaded"
              onRetry={() => void project.refetch()}
              retrying={project.isFetching}
            />
          </PageContent>
        </Page>
      );
    }
    // read by the loader for a moment at most: until it arrives, the page with its data left out
    return <ProjectLoading />;
  }
  // a new project, a fresh page: the name and description start from it
  return <ProjectPageContent key={project.data.id} project={project.data} />;
}

function ProjectPageContent({ project }: { project: Project }) {
  const { ipc } = useWorkspaceApi();
  const { workspaceId } = projectRoute.useParams();
  const search = projectRoute.useSearch();
  const navigate = projectRoute.useNavigate();
  const appNavigate = useNavigate();
  const actions = useProjectActions();
  const tab = search.tab ?? 'overview';
  const showError = useMutationErrorToast();
  const confirmRestore = useConfirmRestore();
  const trashActions = useTrashActions();
  // opened from Trash: shown as it is, read-only, until it's restored
  const trashed = project.archivedAt !== null;

  // a tab has an entry of its own, so Back and Forward step through the tabs opened; switching
  // leaves the other tab's params
  const setTab = (next: ProjectTab) => {
    navigate({ search: { tab: next === 'overview' ? undefined : next } });
  };

  // to the projects list, in this entry's place: the tabs opened are entries behind it, so going
  // back would show another tab of the project just moved to the trash
  async function trash() {
    if (!(await actions.trash(project))) return;
    appNavigate({ to: '/app/$workspaceId/projects', params: { workspaceId }, replace: true });
  }

  // one sync moved to the trash comes back detached, after asking
  async function restore() {
    if (!(await confirmRestore([project]))) return;
    ipc.archive.restoreProject
      .mutate({ id: project.id })
      .catch((error: unknown) => showError(error, "Couldn't restore the project"));
  }

  // gone for good: to the projects list, in this entry's place, as after moving it to the trash.
  // It leaves once confirmed, then deletes: nothing on screen asks for the project once it is gone
  function deleteForever() {
    return trashActions.remove(
      { ...project, entityType: 'projects' },
      {
        leave: () =>
          appNavigate({ to: '/app/$workspaceId/projects', params: { workspaceId }, replace: true }),
      },
    );
  }

  const tabs = <ProjectTabs tab={tab} onTabChange={setTab} />;

  return (
    <Page
      title={project.title}
      actions={
        trashed ? (
          <TrashedActions onRestore={() => void restore()} onDelete={() => void deleteForever()} />
        ) : (
          <>
            <PageFavoriteButton
              favorite={project.favoritedAt !== null}
              onFavoriteChange={(favorite) => actions.setFavorite(project, favorite)}
            />
            <ProjectMenu project={project} actions={actions} onTrash={() => trash()} />
          </>
        )
      }
    >
      {tab === 'tasks' ? (
        <ProjectTasksTab project={project} tabs={tabs} trashed={trashed} />
      ) : tab === 'notes' ? (
        <ProjectNotesTab project={project} tabs={tabs} trashed={trashed} />
      ) : (
        <>
          <ProjectTabsBar tabs={tabs} />
          {/* inert while trashed: the tabs still switch, and what they show can't be changed */}
          <Inert when={trashed} data-trashed={trashed ? '' : undefined}>
            <ProjectOverview project={project} />
          </Inert>
        </>
      )}
    </Page>
  );
}
