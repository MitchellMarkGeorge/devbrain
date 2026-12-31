import { isId, type WorkspaceId } from '@common/ids';

// The query keys the two clients make (./index.ts), read back: by the invalidator, and by whatever
// looks through the cache rather than for one key.

/**
 * The routers whose data belongs to no workspace. A workspace's client reads them through the app's,
 * under the app's keys, so each is cached once, and stays when the open workspace changes.
 */
export const APP_ROUTERS = ['app', 'notifications', 'settings', 'updates', 'workspaces'] as const;

export type AppRouterName = (typeof APP_ROUTERS)[number];

export function isAppRouter(name: string): name is AppRouterName {
  return (APP_ROUTERS as readonly string[]).includes(name);
}

export interface RouteKey {
  /** the workspace whose client made it; null for the app's */
  workspaceId: WorkspaceId | null;
  /** the route's path, split: ['tasks', 'list']; empty for a key that isn't a route's */
  path: readonly string[];
  input: unknown;
}

/**
 * What a cached query's key says. The app's client makes `[['settings', 'get'], { input, type }]`,
 * and a workspace's puts its id before that: `[['wsp_…'], ['tasks', 'list'], { input, type }]`.
 */
export function readRouteKey(queryKey: readonly unknown[]): RouteKey {
  const [first] = queryKey;
  const owner: unknown = Array.isArray(first) && first.length === 1 ? first[0] : null;
  const workspaceId = typeof owner === 'string' && isId('workspace', owner) ? owner : null;
  const [path, args] = workspaceId === null ? queryKey : queryKey.slice(1);
  return {
    workspaceId,
    path: Array.isArray(path) ? path.map(String) : [],
    input: (args as { input?: unknown } | undefined)?.input,
  };
}
