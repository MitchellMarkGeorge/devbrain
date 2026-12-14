import { useEffect, useMemo } from 'react';

/** What `useEveryPage` reads of an infinite query of pages (`useInfiniteQuery`'s result). */
export interface PagedQuery<T> {
  data: { pages: readonly { items: readonly T[] }[] } | undefined;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
}

/**
 * Every item of a paged list, loading page after page until the last: for a list that is short
 * as a rule (the workspaces, the projects) where something needs all of it, such as a menu that
 * offers every one, or the groups of a grouping. The items so far meanwhile. A page that fails
 * stops it there rather than asking again and again.
 */
export function useEveryPage<T>(query: PagedQuery<T>): T[] {
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  // by the pages loaded too: a page can arrive without a render that shows it being fetched, which
  // leaves the flags as they were
  const pages = query.data?.pages.length ?? 0;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) fetchNextPage();
  }, [pages, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  return useMemo(() => (query.data?.pages ?? []).flatMap((page) => page.items), [query.data]);
}
