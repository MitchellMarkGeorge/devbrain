import { QueryClient } from '@tanstack/react-query';
import { createTRPCClient } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { inferRouterInputs } from '@trpc/server';
import type { AppEvents } from '@common/ipc/app-events';
import type { WorkspaceId } from '@common/ids';
import type { AppRouter } from '@main/ipc/router';
import { createEventClient } from './events';
import { createQueryInvalidator } from './query-invalidator';
import { ipcLink } from './link';
import { isAppRouter, type AppRouterName } from './query-keys';

// The clients, the cache and the events. A component reads with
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

// a client whose every call names a workspace, or none
const clientFor = (workspaceId: WorkspaceId | null) =>
  createTRPCClient<AppRouter>({
    links: [ipcLink({ onChanged: (changed) => queryInvalidator.onChanged(changed), workspaceId })],
  });

type Client = ReturnType<typeof clientFor>;

const appClient = clientFor(null);

// The app's client, for what belongs to no workspace: the settings, the workspaces, the app and its
// updates. Its types have no other router: a workspace's data is read and written with that
// workspace's client (`useWorkspaceApi`), and main would refuse a call for it that names none.

/** The app's plain client: `ipc.settings.set.mutate(…)`. */
export const ipc: Pick<Client, AppRouterName> = appClient;

/** The app's client for React Query: `useQuery(trpc.settings.get.queryOptions())`. */
export const trpc: Pick<ReturnType<typeof appOptions>, AppRouterName> = appOptions(appClient);

function appOptions(client: Client) {
  return createTRPCOptionsProxy<AppRouter>({ client, queryClient });
}

/** What each route takes, by router and route: `RouteInputs['tasks']['list']`. */
export type RouteInputs = inferRouterInputs<AppRouter>;

// a workspace's client's options, whose query keys start with the workspace's id
const workspaceOptions = (client: Client, id: WorkspaceId) =>
  createTRPCOptionsProxy<AppRouter, { keyPrefix: true }>({ client, queryClient, keyPrefix: id });

type WorkspaceTrpc = Omit<ReturnType<typeof workspaceOptions>, AppRouterName> & typeof trpc;

/**
 * The client of one workspace: every call it makes names that workspace, so a page's last save
 * reaches its own workspace, and nothing it sends reaches another.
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
  ipc: Client;
}

const workspaceApis = new Map<WorkspaceId, WorkspaceApi>();

/** A workspace's client, the same one each time. */
export function workspaceApiOf(id: WorkspaceId): WorkspaceApi {
  let api = workspaceApis.get(id);
  if (!api) {
    const client = clientFor(id);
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
