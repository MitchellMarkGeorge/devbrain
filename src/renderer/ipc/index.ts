import { QueryClient } from '@tanstack/react-query';
import { createTRPCClient } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { AppEvents } from '@common/ipc/app-events';
import type { WorkspaceId } from '@common/ids';
import type { AppRouter } from '@main/ipc/router';
import { createEventClient } from './events';
import { createQueryInvalidator } from './query-invalidator';
import { ipcLink } from './link';

// The app's client, cache and events. A component reads with
// `useQuery(trpc.app.version.queryOptions())` and writes with
// `useMutation(trpc.….mutationOptions())`; it never says what to refetch: what a call changed is
// refetched before it settles, and what changed elsewhere when main says so (./query-invalidator.ts).

// No refetch on window focus: main says what changed (./query-invalidator.ts), so focusing the
// window never makes data stale, and the window's focus also starts a sync in main, whose writes
// arrive as changes.
// No retries: React Query's are for a flaky network, and a read here is a call to main on this
// machine, answered from the database or the notes folder. Its errors (not found, not open, a bad
// input) give the same answer when asked again, only seconds later, and a mutation waits for the
// refetches it causes. A page that offers to read again does so itself (a Retry button).
export const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } },
});
export const events = createEventClient<AppEvents>();

export const queryInvalidator = createQueryInvalidator({ queryClient });

// Which workspace a call is for. The router knows (`workspaceOfCalls`, app/workspace-route.ts), and
// it is made after the client, which its routes load with: until it is, calls name none
let readWorkspaceId: () => WorkspaceId | null = () => null;

/** Has every call from now on name the workspace `read` answers, as the call is made. */
export function nameWorkspaceOfCalls(read: () => WorkspaceId | null): void {
  readWorkspaceId = read;
}

export const ipc = createTRPCClient<AppRouter>({
  links: [
    ipcLink({
      onChanged: (changed) => queryInvalidator.onChanged(changed),
      workspaceId: () => readWorkspaceId(),
    }),
  ],
});

export const trpc = createTRPCOptionsProxy<AppRouter>({ client: ipc, queryClient });
