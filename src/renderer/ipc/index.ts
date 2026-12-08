import { QueryClient } from '@tanstack/react-query';
import { createTRPCClient } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { AppEvents } from '@common/events';
import type { AppRouter } from '@main/ipc/router';
import { createEventClient } from './events';
import { createQueryInvalidator } from './query-invalidator';
import { ipcLink } from './link';
import { visitReadsOf } from './visit-reads';

// The app's client, cache and events. A component reads with
// `useQuery(trpc.app.version.queryOptions())` and writes with
// `useMutation(trpc.….mutationOptions())`; it never says what to refetch: what a call changed is
// refetched before it settles, and what changed elsewhere when main says so (./query-invalidator.ts).

// A page reads its data once (docs/renderer/routing.md, "Reads"):
// - never stale by time: data is read again when main says it changed (./query-invalidator.ts),
//   not because it is some seconds old. A query invalidated while nothing showed it is read again
//   when something does.
// - a component that mounts reads what nothing read yet on this visit (./visit-reads.ts), so what
//   its route's loader just read is not read twice, and what was cached on an earlier visit is.
// - no refetch on window focus: focusing the window never makes data stale, and it also starts a
//   sync in main, whose writes arrive as changes.
export const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      refetchOnMount: (query) => (visitReadsOf(queryClient).has(query) ? true : 'always'),
      refetchOnWindowFocus: false,
    },
  },
});
visitReadsOf(queryClient);
export const events = createEventClient<AppEvents>();

export const queryInvalidator = createQueryInvalidator({ queryClient });

export const ipc = createTRPCClient<AppRouter>({
  links: [ipcLink({ onChanged: (changed) => queryInvalidator.onChanged(changed) })],
});

export const trpc = createTRPCOptionsProxy<AppRouter>({ client: ipc, queryClient });
