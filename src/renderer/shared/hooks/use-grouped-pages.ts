import { useCallback, useState } from 'react';
import { useQueries, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import type { Page } from '@common/types';

/** One group of a grouped list: its id, and its query for a number of pages. */
export interface GroupedPagesGroup<Item> {
  id: string;
  /**
   * The group's query, reading its first `pages` pages into one `Page` (as `groupTasksQuery`,
   * `noteGroupQuery` and `projectGroupQuery` do), with `pages` in its key.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each feature's own key shape
  query: (pages: number) => UseQueryOptions<Page<Item>, Error, Page<Item>, any>;
}

/** One group's items as a grouped list draws them. */
export interface GroupedPagesState<Item> {
  items: Item[];
  /** its query has run: it is among the first groups (`primed`), or its heading has been seen */
  seen: boolean;
  /** its first page not yet read */
  pending: boolean;
  error: boolean;
  /** a page is being read: the first, a refetch, or the one "Show more" asked for */
  fetching: boolean;
  /** "Show more" is reading the next page, the pages shown so far kept on screen meanwhile */
  loadingMore: boolean;
  hasNextPage: boolean;
}

export interface GroupedPages<Item> {
  /** each group's state, by its id */
  groups: Readonly<Record<string, GroupedPagesState<Item>>>;
  /** the first groups are still loading: the list draws its loading state */
  priming: boolean;
  /** a group's heading has been on screen: its query runs from now on */
  onSeen: (id: string) => void;
  /** a group's "Show more": one page more of it */
  showMore: (id: string) => void;
  /** every group's query, read again (the list's Retry) */
  retry: () => void;
  /** one group's query, read again (that group's own Retry, when only it failed) */
  retryGroup: (id: string) => void;
}

/**
 * Infinite queries for a grouped list: one per group, all held in one `useQueries`, so the list
 * draws every group in one virtualized list. React Query has no infinite form of `useQueries`, so
 * each group's query is given how many pages to show (its key holds them), and "Show more" asks
 * for one page more, the pages shown so far staying on screen (`placeholderData`) while it reads.
 * Each group's query is filtered to that group, so its count, its collapse and its actions stand
 * for the whole group.
 *
 * With `primed`, only the first `primed` groups run at once, and one further down once its
 * heading has been on screen (`onSeen`): for a grouping with many groups (the tasks' by project).
 * Without it, every group runs at once. The route's loader primes the groups that run first, so
 * they are usually there on the first frame. The tasks, notes and projects group views draw from it.
 */
export function useGroupedPages<Item>(
  groups: readonly GroupedPagesGroup<Item>[],
  { primed }: { primed?: number } = {},
): GroupedPages<Item> {
  const queryClient = useQueryClient();
  const first = new Set(groups.slice(0, primed ?? groups.length).map((group) => group.id));
  const [seenOnScreen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const seen = (id: string) => first.has(id) || seenOnScreen.has(id);
  const onSeen = useCallback(
    (id: string) => setSeen((current) => (current.has(id) ? current : new Set(current).add(id))),
    [],
  );
  // how many pages each group shows; "Show more" adds one
  const [pages, setPages] = useState<Readonly<Record<string, number>>>({});
  const showMore = useCallback(
    (id: string) => setPages((current) => ({ ...current, [id]: (current[id] ?? 1) + 1 })),
    [],
  );

  // read from the cache on the first render (the loader primes the first groups), so the list
  // never draws a frame without them
  const results = useQueries({
    queries: groups.map((group) => {
      const shownPages = pages[group.id] ?? 1;
      return {
        ...group.query(shownPages),
        enabled: seen(group.id),
        // while "Show more" reads the next page, the pages shown so far stay on screen
        placeholderData: () =>
          shownPages > 1
            ? queryClient.getQueryData<Page<Item>>(group.query(shownPages - 1).queryKey)
            : undefined,
      };
    }),
  });

  const states: Record<string, GroupedPagesState<Item>> = {};
  groups.forEach((group, index) => {
    const result = results[index];
    states[group.id] = {
      items: result.data?.items ?? [],
      seen: seen(group.id),
      pending: result.isPending,
      // of a first read only: a later one that fails keeps the rows it read before
      error: result.isLoadingError,
      fetching: result.isFetching,
      loadingMore: result.isFetching && result.isPlaceholderData,
      hasNextPage: (result.data?.nextCursor ?? null) !== null,
    };
  });
  return {
    groups: states,
    priming: groups.some((group) => first.has(group.id) && states[group.id].pending),
    onSeen,
    showMore,
    retry: () => results.forEach((result) => void result.refetch()),
    retryGroup: (id) => void results[groups.findIndex((group) => group.id === id)]?.refetch(),
  };
}
