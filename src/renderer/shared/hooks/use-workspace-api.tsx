import { createContext, useContext, useState, type ReactNode } from 'react';
import type { WorkspaceId } from '@common/ids';
import { createWorkspaceApi, type WorkspaceApi } from '@renderer/ipc';

// The workspace's client, for every component of its pages (docs/ipc/design.md, "The workspace a
// call is for"). The workspace's route provides it around the layout, and `useModals` around each
// dialog, which is drawn outside the page that opened it.

export const WorkspaceApiContext = createContext<WorkspaceApi | null>(null);

/**
 * Gives what is under it the client of a workspace: the one it mounted with, as an old page stays
 * mounted, hidden, while a switch goes on. The route mounts it again for another workspace.
 */
export function WorkspaceApiProvider({
  workspaceId,
  children,
}: {
  workspaceId: WorkspaceId;
  children: ReactNode;
}) {
  const [api] = useState(() => createWorkspaceApi(workspaceId));
  return <WorkspaceApiContext.Provider value={api}>{children}</WorkspaceApiContext.Provider>;
}

/** This page's workspace's client: `const { trpc, ipc } = useWorkspaceApi()`. */
export function useWorkspaceApi(): WorkspaceApi {
  const api = useContext(WorkspaceApiContext);
  if (api === null) {
    throw new Error("useWorkspaceApi needs a workspace's page (or a dialog one opened) around it");
  }
  return api;
}
