import { QueryClient } from '@tanstack/react-query';
import { createTRPCClient } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { AppEvents } from '@common/ipc/app-events';
import type { WorkspaceId } from '@common/ids';
import type { AppRouter } from '@main/ipc/router';
import { createEventClient } from './events';
import { createQueryInvalidator } from './query-invalidator';
import { ipcLink } from './link';
import { isAppRouter, type AppRouterName } from './query-keys';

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

type AppTrpc = typeof trpc;

// a workspace's client's options, whose query keys start with the workspace's id
const workspaceOptions = (client: typeof ipc, id: WorkspaceId) =>
  createTRPCOptionsProxy<AppRouter, { keyPrefix: true }>({ client, queryClient, keyPrefix: id });

type WorkspaceTrpc = Omit<ReturnType<typeof workspaceOptions>, AppRouterName> &
  Pick<AppTrpc, AppRouterName>;

/**
 * The client of one workspace: every call it makes names that workspace, whatever the URL says as
 * it is made, so a page's last save reaches its own workspace, and nothing it sends reaches another.
 * A component takes its page's with `useWorkspaceApi` (shared/hooks), a loader has it in its
 * route's context. Its queries are its own in the cache: their keys start with the workspace's id
 * (./query-keys.ts), so no page reads what another workspace's page read, or a call it was refused.
 */
export interface WorkspaceApi {
  /**
   * for React Query: `useQuery(trpc.notes.get.queryOptions({ id }))`. The settings, the workspaces
   * and the rest that belongs to none are the app's `trpc`'s, under the app's keys
   */
  trpc: WorkspaceTrpc;
  /** the plain client: `ipc.notes.update.mutate({ id, title })` */
  ipc: typeof ipc;
}

const workspaceApis = new Map<WorkspaceId, WorkspaceApi>();

/** A workspace's client, the same one each time. */
export function workspaceApiOf(id: WorkspaceId): WorkspaceApi {
  let api = workspaceApis.get(id);
  if (!api) {
    const client = createTRPCClient<AppRouter>({
      links: [
        ipcLink({
          onChanged: (changed) => queryInvalidator.onChanged(changed),
          workspaceId: () => id,
        }),
      ],
    });
    const own = workspaceOptions(client, id);
    api = {
      ipc: client,
      // tRPC's options are a proxy, which makes each router as it is asked for: no object to merge
      trpc: new Proxy({} as WorkspaceTrpc, {
        get: (_, router: string) =>
          isAppRouter(router) ? trpc[router] : own[router as keyof typeof own],
      }),
    };
    workspaceApis.set(id, api);
  }
  return api;
}
