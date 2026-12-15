import type { RouterContext } from '@renderer/app/router';
import { primeWithin } from '@renderer/shared/api/loaders';
import { trashListQuery } from './queries';
import { trashEntityType, type TrashTab } from './search';

// What the trash route loads before its first frame (routes/app/$workspaceId/trash.tsx): it only
// primes React Query's cache, which the page reads.

/**
 * The tab's rows, and for a tab of one kind the whole trash's first page too: Empty trash needs to
 * know whether anything is in the trash before the page draws. For `PAGE_LOAD_WAIT_MS` at most: a
 * slower read draws the page's header at once and its rows' loading state (`primeWithin`).
 */
export function loadTrash({ queryClient }: RouterContext, tab: TrashTab | undefined) {
  return primeWithin(
    Promise.all(
      [...new Set([trashEntityType(tab), 'all' as const])].map((entityType) =>
        queryClient.infiniteQuery({ ...trashListQuery(entityType), staleTime: 'static' }),
      ),
    ),
  );
}
