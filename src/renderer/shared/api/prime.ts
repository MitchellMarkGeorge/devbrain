import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { RouterContext } from '@renderer/app/router';
import { visitReadsOf } from '@renderer/ipc/visit-reads';

/** `queryClient.query` and `infiniteQuery`, as a route's loader reads a workspace's data. */
export interface Primer {
  query: QueryClient['query'];
  infiniteQuery: QueryClient['infiniteQuery'];
}

/**
 * How a route's loader reads what its page shows (docs/renderer/routing.md, "Reads"): once per
 * visit, so the page draws what the workspace holds now, and its components don't read it again
 * as they mount.
 *
 * - A navigation reads each query from main, except one that is on screen (a list behind the
 *   sheet being opened: the query invalidator keeps it current) or that this visit already read.
 * - A preload (a link hovered) reads only what the cache lacks: the click reads.
 * - Either reads again what was invalidated, and a query with a `staleTime` of its own keeps it
 *   (a note's markdown, which its editor writes).
 *
 * `workspaces.*` and `settings.get` are not read through it: they come with the window and are
 * current until main says otherwise (ipc/initial-load-context.ts).
 */
export function primer({
  queryClient,
  preload,
}: Pick<RouterContext, 'queryClient' | 'preload'>): Primer {
  const visitReads = visitReadsOf(queryClient);
  const staleTimeOf = (queryKey: QueryKey): number => {
    if (preload) return Infinity;
    const query = queryClient.getQueryCache().find({ queryKey, exact: true });
    return query && (query.isActive() || visitReads.has(query)) ? Infinity : 0;
  };
  return {
    query: ((options) =>
      queryClient.query({
        ...options,
        staleTime: options.staleTime ?? staleTimeOf(options.queryKey),
      })) as QueryClient['query'],
    infiniteQuery: ((options) =>
      queryClient.infiniteQuery({
        ...options,
        staleTime: options.staleTime ?? staleTimeOf(options.queryKey),
      })) as QueryClient['infiniteQuery'],
  };
}
