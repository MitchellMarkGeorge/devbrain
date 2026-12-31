import { createFileRoute } from '@tanstack/react-router';
import { AppLayout } from '@renderer/layouts/workspace/AppLayout';
import { NotFoundPage } from '@renderer/shared/components/NotFoundPage';
import { WorkspaceEditorHostProvider } from '@renderer/shared/components/WorkspaceEditorHostProvider';
import { WorkspaceApiProvider } from '@renderer/shared/hooks/use-workspace-api';
import { Splash, SPLASH_DELAY_MS } from '@renderer/app/Splash';
import { WorkspaceOpenError } from '@renderer/layouts/workspace/WorkspaceOpenError';
import { workspacePagesOptions } from '@renderer/features/workspaces/api/queries';
import { enterWorkspace, parseWorkspaceParams } from '@renderer/app/workspace-route';
import { trpc as appTrpc } from '@renderer/ipc';

// Every page in a workspace: /app/<its id>/…. The route opens the workspace its URL names when
// it isn't the open one, before any page's loader runs, with the splash as its pending component;
// it does nothing when it is (a reload, a navigation within it). See docs/renderer/routing.md.
export const Route = createFileRoute('/app/$workspaceId')({
  params: parseWorkspaceParams,
  beforeLoad: enterWorkspace,
  // what every page in it may draw from without waiting (and so suspend on): the open workspace,
  // the workspaces and the settings, read here under the splash
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.query({ ...appTrpc.workspaces.current.queryOptions(), staleTime: 'static' }),
      // the workspace menu's first page; Infinity, not 'static', so a list marked out of date (a
      // workspace created or deleted) is read again
      queryClient.infiniteQuery({ ...workspacePagesOptions(), staleTime: Infinity }),
      queryClient.query({ ...appTrpc.settings.get.queryOptions(), staleTime: 'static' }),
    ]),
  component: WorkspaceRoute,
  // shows once a load takes SPLASH_DELAY_MS, which only an open does; the open itself holds it for
  // SPLASH_MINIMUM_MS, so it needs no minimum of its own
  pendingComponent: Splash,
  pendingMs: SPLASH_DELAY_MS,
  pendingMinMs: 0,
  // the old workspace's page stays mounted, hidden, under the splash; once it goes, the new
  // workspace's pages mount fresh rather than carry the old one's state over
  remountDeps: ({ params }) => params.workspaceId,
  // the workspace couldn't be opened: why, and the way back
  errorComponent: WorkspaceOpenError,
  notFoundComponent: NotFoundPage,
});

// the layout and its pages, with the workspace's client and what their editors do in it
function WorkspaceRoute() {
  const { workspaceId } = Route.useParams();
  return (
    <WorkspaceApiProvider workspaceId={workspaceId}>
      <WorkspaceEditorHostProvider>
        <AppLayout />
      </WorkspaceEditorHostProvider>
    </WorkspaceApiProvider>
  );
}
