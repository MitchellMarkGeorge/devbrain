import { isCancelledError, noop } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import { isId, type WorkspaceId } from '@common/ids';
import { workspaceIdOfPage } from '@common/types';
import { workspaceApiOf, type WorkspaceApi } from '@renderer/ipc';
import { dropWorkspaceData } from '@renderer/ipc/query-invalidator';
import { SPLASH_MINIMUM_MS, type AppRouter, type RouterContext } from './router';

// What the /app/$workspaceId route does before any page in it loads (routes/app/$workspaceId/route.tsx),
// and which workspace the pages' calls are for.

/** The URL's workspace id, checked: anything but a workspace id is no page. */
export const parseWorkspaceParams = {
  parse: ({ workspaceId }: { workspaceId: string }): { workspaceId: WorkspaceId } => {
    if (!isId('workspace', workspaceId)) throw notFound();
    return { workspaceId };
  },
  stringify: ({ workspaceId }: { workspaceId: WorkspaceId }) => ({ workspaceId }),
};

/** A preload into a workspace that isn't open stops here, quietly. */
export class PreloadSkipped extends Error {
  constructor() {
    super('A preload never opens a workspace');
    this.name = 'PreloadSkipped';
  }
}

/**
 * The workspace main has open, from the cache unless an event has made it stale since. A change
 * that comes while it is read (deleting the open workspace sends two) refetches it, as a part draws
 * it (the workspace menu), which cancels this read: it then waits for that refetch instead.
 */
export async function openWorkspaceInfo({ queryClient, trpc }: RouterContext) {
  const options = { ...trpc.workspaces.current.queryOptions(), staleTime: Infinity };
  try {
    return await queryClient.query(options);
  } catch (error) {
    if (!isCancelledError(error)) throw error;
    return queryClient.query(options);
  }
}

/**
 * Opens the workspace the URL names when it isn't the open one, and waits for it, so every loader
 * below runs against it; the splash, the route's pending component, shows meanwhile. The open
 * waits `splashMinimumMs` at least, so the splash doesn't flicker. Nothing when
 * it is open (a reload, a navigation within it). A preload (hovering a link, with
 * `defaultPreload: 'intent'`) never opens one: into a workspace that isn't open it throws, which
 * ends the preload before any loader of its pages runs (they would read the workspace open now).
 * A failed open rejects with its error, for the route's error page.
 */
export async function openWorkspaceOf({
  params,
  preload,
  context,
}: {
  params: { workspaceId: WorkspaceId };
  preload: boolean;
  context: RouterContext;
}): Promise<void> {
  const id = params.workspaceId;
  const open = await openWorkspaceInfo(context);
  if (open?.id === id) return;
  if (preload) throw new PreloadSkipped();
  const { queryClient, trpc } = context;
  // the workspace's name, for the splash and the error page; read while the open starts, so it is
  // there before the splash shows
  queryClient.query(trpc.workspaces.get.queryOptions({ id })).catch(noop);
  try {
    const [info] = await Promise.all([
      context.ipc.workspaces.open.mutate({ id }),
      delay(context.splashMinimumMs ?? SPLASH_MINIMUM_MS),
    ]);
    queryClient.setQueryData(trpc.workspaces.current.queryKey(), info);
    // What the old page has read since the workspace opened, hidden under the splash: main refused
    // it, as its client names a workspace no longer open. The two workspaces' queries have the same
    // keys, so this one's page would share a read still on its way, and show its error
    await dropWorkspaceData(queryClient);
  } catch (error) {
    // the error page offers the way back to the workspace still open, or none: ask main which,
    // as the open may have closed the one before
    await queryClient.query({ ...trpc.workspaces.current.queryOptions(), staleTime: 0 });
    throw error;
  }
}

/**
 * `/app/$workspaceId`'s beforeLoad: opens the workspace (`openWorkspaceOf`), then puts its client in
 * the route's context (`trpc`, `ipc`), for its own loader and every loader below.
 */
export async function enterWorkspace(
  options: Parameters<typeof openWorkspaceOf>[0],
): Promise<WorkspaceApi> {
  await openWorkspaceOf(options);
  return workspaceApiOf(options.params.workspaceId);
}

/**
 * The workspace a call by the app's client (`trpc` and `ipc` from `@renderer/ipc`) is for: the one
 * the URL names, or null on a page outside any. A workspace's own client (`workspaceApiOf`) names
 * its workspace instead.
 */
export function workspaceOfCalls(router: AppRouter): WorkspaceId | null {
  return workspaceIdOfPage(router.latestLocation.pathname);
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
