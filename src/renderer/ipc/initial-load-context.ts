import type { QueryClient } from '@tanstack/react-query';
import type { IpcBridge } from '@common/ipc/types';
import type { InitialLoadContext } from '@common/ipc/types';
import { defaultBridge } from './bridge';
import { trpc } from './index';

export type { InitialLoadContext };

/**
 * Main's initial load context for this page load (src/main/ipc/initial-load-context.ts), or null
 * when there is none: main could not build one, or there is no bridge. With none, the page fetches
 * what it shows.
 */
export function readInitialLoadContext(bridge?: IpcBridge): InitialLoadContext | null {
  try {
    return ((bridge ?? defaultBridge()).initialLoadContext as InitialLoadContext | null) ?? null;
  } catch {
    return null;
  }
}

/**
 * Puts the context in the cache before the first render, so the workspace and settings queries
 * render with data rather than a loading state. They stay fresh until main says the registry, the
 * open workspace or the settings changed (query-invalidator.ts), so they are never refetched just
 * for mounting; and they stay cached while nothing draws them (`gcTime`), so a part that draws
 * them again (the sidebar's workspace menu, back from Settings) has them on its first frame.
 */
export function seedQueryCache(queryClient: QueryClient, context: InitialLoadContext | null): void {
  const kept = { staleTime: Infinity, gcTime: Infinity };
  queryClient.setQueryDefaults(trpc.workspaces.pathKey(), kept);
  queryClient.setQueryDefaults(trpc.settings.get.queryKey(), kept);
  if (context === null) return;
  queryClient.setQueryData(trpc.workspaces.current.queryKey(), context.current);
  queryClient.setQueryData(trpc.workspaces.list.queryKey(), context.workspaces);
  if (context.settings !== null) {
    queryClient.setQueryData(trpc.settings.get.queryKey(), context.settings);
  }
}
