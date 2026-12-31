import type { WorkspaceContext } from '@renderer/app/router';
import { loadPage } from '@renderer/shared/api/loaders';
import { trashListQuery } from './queries';
import { trashEntityType, type TrashTab } from './search';

// What the trash route loads before its first frame (routes/app/$workspaceId/trash.tsx): it only
// primes React Query's cache, which the page reads.

/**
 * The tab's rows, and for a tab of one kind the whole trash's first page too: Empty trash needs to
 * know whether anything is in the trash before the page draws (`loadPage`). A slower read draws the
 * page's header at once and its rows' loading state.
 */
export function loadTrash(context: WorkspaceContext, tab: TrashTab | undefined) {
  const { queryClient } = context;
  return loadPage(
    ...[...new Set([trashEntityType(tab), 'all' as const])].map((entityType) =>
      queryClient.infiniteQuery({ ...trashListQuery(context, entityType), staleTime: 'static' }),
    ),
  );
}
