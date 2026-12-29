import { createRouter, type RouterHistory } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { workspaceIdOfPage } from '@common/types';
import type { WorkspaceId } from '@common/ids';
import type { events as appEvents, ipc as appIpc, trpc as appTrpc } from '@renderer/ipc';
import { routeTree } from '@renderer/routeTree.gen';
import { PAGE_SCROLLER_SELECTOR } from '@renderer/components';
import { NotFoundPage } from '@renderer/shared/components/NotFoundPage';
import { RouteErrorPage } from './RouteErrorPage';

// The app's one router (docs/renderer/routing.md). main.tsx makes it once, with hash history, and
// never makes another: not at startup, a switch of workspace or onboarding. Tests make one per
// test over memory history.

/** What every route's beforeLoad and loader get. */
export interface RouterContext {
  queryClient: QueryClient;
  trpc: typeof appTrpc;
  ipc: typeof appIpc;
  /** how long an open shows the splash at least, 600ms by default (tests set 0) */
  splashMinimumMs?: number;
  /**
   * The workspace whose pages' loaders run, or last ran: `/app/$workspaceId`'s beforeLoad sets it
   * once that workspace is open (`openWorkspaceOf`), and `workspaceOfCalls` reads it
   */
  entered: { workspaceId: WorkspaceId | null };
}

/** How long an open shows the splash at least, so a quick switch doesn't flicker. */
export const SPLASH_MINIMUM_MS = 600;

export function createAppRouter({
  history,
  context,
}: {
  history: RouterHistory;
  context: Omit<RouterContext, 'entered'>;
}) {
  // which visit to a workspace this is, in the scroll keys: the router's saved places can't be
  // dropped, so a workspace switched back to asks for them under a new key and starts at the top
  let visit = 0;
  const router = createRouter({
    routeTree,
    history,
    context: { ...context, entered: { workspaceId: null } },
    // hovering a link runs its page's loaders, which prime React Query's cache; the
    // /app/$workspaceId route skips a preload into a workspace that isn't open
    defaultPreload: 'intent',
    // React Query decides freshness; the router caches nothing of its own
    defaultPreloadStaleTime: 0,
    // no pending pages: every page's loader waits PAGE_LOAD_WAIT_MS at most (`loadPage`), then the
    // page draws itself and its own loading state (docs/renderer/routing.md, "Loading"). The splash
    // is the workspace route's own, with its own timing
    defaultNotFoundComponent: NotFoundPage,
    defaultErrorComponent: RouteErrorPage,
    // pages scroll inside WorkspaceShell, not the window (docs/renderer/routing.md, "Scrolling").
    // What scrolled is kept per path, not per history entry, so a page gone back to by any way
    // (Back, the sidebar, a link) is where it was left, until the workspace is left; the page's
    // scroller starts at the top on a page not shown before, never taking the last page's place
    scrollRestoration: true,
    getScrollRestorationKey: (location) => `${location.pathname}#${visit}`,
    scrollToTopSelectors: [PAGE_SCROLLER_SELECTOR],
  });
  // after the router's own listener (set up in createRouter), which saves the last page under
  // the visit it was shown in
  router.subscribe('onBeforeLoad', ({ fromLocation, toLocation }) => {
    if (!fromLocation) return;
    if (workspaceIdOfPage(fromLocation.pathname) !== workspaceIdOfPage(toLocation.pathname)) {
      visit += 1;
    }
  });

  return router;
}

export type AppRouter = ReturnType<typeof createAppRouter>;

/**
 * Follows changes to what is open that come from no navigation of this window's: the open
 * workspace deleted or closed (to onboarding), or another one opened (to its page). The steps of
 * an open (`opening` set), and anything while the router loads (this window's own open, whose
 * route shows how it ended), are left alone. It has already happened, so unsaved changes in a sheet
 * can't hold it (`ignoreBlocker`). Returns the function that stops.
 */
export function followOutsideChanges(router: AppRouter, events: typeof appEvents): () => void {
  return events.on('workspace.changed', ({ id, opening }) => {
    if (opening !== null || router.state.isLoading) return;
    const shown = workspaceIdOfPage(router.latestLocation.pathname);
    if (id === null) {
      if (shown !== null)
        router.navigate({ to: '/onboarding', replace: true, ignoreBlocker: true });
    } else if (shown !== id) {
      router.navigate({
        to: '/app/$workspaceId',
        params: { workspaceId: id },
        ignoreBlocker: true,
      });
    }
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
