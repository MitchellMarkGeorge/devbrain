import { useSuspenseQuery } from '@tanstack/react-query';
import type { WorkspaceInfo } from '@common/types';
import { trpc } from '@renderer/ipc';

/**
 * The open workspace (its name, colour and own settings), always read: startup seeds it, and the
 * workspace's route reads it under the splash before any page's loader, so it never waits. It
 * suspends only to say so in its type; one of the three reads a page may suspend on
 * (docs/renderer/routing.md, "Loading"). Null once the workspace has closed (a switch or a delete
 * under way), while the page is still mounted. Write its settings with `useSetWorkspaceSetting`.
 */
export function useOpenWorkspace(): WorkspaceInfo | null {
  return useSuspenseQuery(trpc.workspaces.current.queryOptions()).data;
}
