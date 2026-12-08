import type { Query, QueryClient } from '@tanstack/react-query';

// Which queries were read since the navigation under way began: what makes a page read its data
// once (docs/renderer/routing.md, "Reads"). A loader reads what was not read yet on this visit and
// is not on screen, and a component that mounts reads again only what neither it nor a loader
// read on this visit. Counted by events (a navigation starting, a read answering), never by time.

export interface VisitReads {
  /** A navigation starts: nothing was read on this visit yet. */
  start(): void;
  /** Whether main answered a read of `query` since the visit started. */
  has(query: Pick<Query, 'queryHash'>): boolean;
}

const visitReadsByClient = new WeakMap<QueryClient, VisitReads>();

/** The client's visit reads, followed from the first call on. */
export function visitReadsOf(queryClient: QueryClient): VisitReads {
  let visitReads = visitReadsByClient.get(queryClient);
  if (!visitReads) {
    const read = new Set<string>();
    queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'removed') read.delete(event.query.queryHash);
      // a read that answered; a write into the cache (`setQueryData`) is no read
      if (event.type === 'updated' && event.action.type === 'success' && !event.action.manual) {
        read.add(event.query.queryHash);
      }
    });
    visitReads = { start: () => read.clear(), has: (query) => read.has(query.queryHash) };
    visitReadsByClient.set(queryClient, visitReads);
  }
  return visitReads;
}
