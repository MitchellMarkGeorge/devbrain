import { hashKey, type QueryClient, type QueryKey } from '@tanstack/react-query';
import type { RouterContext } from '@renderer/app/router';

/** `queryClient.query` and `infiniteQuery`, as a route's loader reads a workspace's data. */
export interface Primer {
  query: QueryClient['query'];
  infiniteQuery: QueryClient['infiniteQuery'];
}

/**
 * How a route's loader reads what its page shows (docs/renderer/routing.md, "Reads"): once each
 * time the page is gone to, so it draws what the workspace holds now, and its components don't
 * read it again as they mount.
 *
 * - A navigation reads each query from main, except one that is on screen (a list behind the
 *   sheet being opened: the query invalidator keeps it current) or that this primer already read
 *   (an event that is its own series).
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
  const read = new Set<string>();
  const staleTimeOf = (queryKey: QueryKey): number => {
    if (preload) return Infinity;
    const hash = hashKey(queryKey);
    if (read.has(hash)) return Infinity;
    if (queryClient.getQueryCache().find({ queryKey, exact: true })?.isActive()) return Infinity;
    read.add(hash);
    return 0;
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
