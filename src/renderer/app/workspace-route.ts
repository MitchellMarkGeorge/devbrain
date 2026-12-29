import { isCancelledError, noop } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import { isId, type WorkspaceId } from '@common/ids';
import { workspaceIdOfPage } from '@common/types';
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
 * ends the preload before any loader of its pages runs (their calls would name it, and be refused).
 * A failed open rejects with its error, for the route's error page.
 */
export async function openWorkspaceOf({
  params,
  preload,
  context,
  abortController,
}: {
  params: { workspaceId: WorkspaceId };
  preload: boolean;
  context: RouterContext;
  abortController: AbortController;
}): Promise<void> {
  const id = params.workspaceId;
  // The loaders run next, and their calls name this workspace; not for a navigation another has
  // superseded, whose loaders never run. What the old page read since the switch started goes
  // first: main refused it, as it names a workspace no longer open, and the cache is keyed by
  // route, so this workspace's page would share a read still on its way and show its error
  const enter = async (opened: boolean) => {
    if (preload || abortController.signal.aborted) return;
    if (opened || context.entered.workspaceId !== id) await dropWorkspaceData(context.queryClient);
    if (!abortController.signal.aborted) context.entered.workspaceId = id;
  };
  const open = await openWorkspaceInfo(context);
  if (open?.id === id) return enter(false);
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
    await enter(true);
  } catch (error) {
    // the error page offers the way back to the workspace still open, or none: ask main which,
    // as the open may have closed the one before
    await queryClient.query({ ...trpc.workspaces.current.queryOptions(), staleTime: 0 });
    throw error;
  }
}

/**
 * The workspace the calls made now are for: the one whose page is shown, by its URL, or null on a
 * page outside any. During a switch the URL already names the next workspace while the old page is
 * still mounted (its editors send their last saves, then the splash hides it), so calls stay the
 * old one's until the next one's loaders run (`entered`), and are the next one's from then on.
 */
export function workspaceOfCalls(router: AppRouter): WorkspaceId | null {
  const next = workspaceIdOfPage(router.latestLocation.pathname);
  const { resolvedLocation } = router.state;
  const shown = resolvedLocation ? workspaceIdOfPage(resolvedLocation.pathname) : null;
  return next !== null && next === router.options.context.entered.workspaceId ? next : shown;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
