import { useNavigate, useParams } from '@tanstack/react-router';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { WorkspaceButton, WorkspaceSwitcher } from '@renderer/components';
import type { WorkspaceId } from '@common/ids';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { swatchOf } from '@renderer/shared/lib/workspace/colors';
import { useOpenWorkspace } from '@renderer/shared/hooks/use-open-workspace';
import { useOpenFolder } from '@renderer/features/workspaces/hooks/use-open-folder';
import { workspacePagesOptions } from '@renderer/features/workspaces/api/queries';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

/**
 * The workspace menu, at the top of the sidebar. Switching is navigating to the workspace's link, `/app/<id>`,
 * which opens it under the splash and lands on its last or landing page; "New workspace…" goes to
 * Create workspace, a page of its own, over this workspace (it stays open until the new one is
 * created); "Open folder…" adds a folder and goes to it.
 *
 * The button names the open workspace (`useOpenWorkspace`), which the route has read before any
 * page draws, never from the list: the list is paged, and the open one may not be on the
 * pages loaded. The menu shows the list's first page (the route primes it) and "Show more" for
 * the next.
 */
export function WorkspaceMenu() {
  const { trpc } = useWorkspaceApi();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const navigate = useNavigate();
  const open = useOpenWorkspace();
  const list = useInfiniteQuery(workspacePagesOptions());
  const workspaces = list.data?.pages.flatMap((page) => page.items) ?? [];
  const showInFolder = useMutation({
    ...trpc.workspace.showInFolder.mutationOptions(),
    onError: useMutationErrorToast("Couldn't show the workspace's folder"),
  });
  const openFolder = useOpenFolder();
  return (
    <WorkspaceButton name={open?.name ?? ''} color={swatchOf(open?.color)}>
      <WorkspaceSwitcher
        workspaces={workspaces.map(({ id, name, color }) => ({
          id,
          name,
          color: swatchOf(color),
        }))}
        hasMore={list.hasNextPage}
        loadingMore={list.isFetchingNextPage}
        onShowMore={() => void list.fetchNextPage()}
        current={workspaceId}
        onSelect={(id) =>
          navigate({ to: '/app/$workspaceId', params: { workspaceId: id as WorkspaceId } })
        }
        onCreate={() => navigate({ to: '/workspaces/new' })}
        onOpenFolder={openFolder.run}
        onShowInFolder={() => showInFolder.mutate()}
      />
    </WorkspaceButton>
  );
}
