import { createContext, useContext, useState, type ReactNode } from 'react';
import type { WorkspaceApi } from '@renderer/ipc';

// The workspace's client, for every component of its pages (docs/ipc/design.md, "The workspace a
// call is for"). The workspace's route provides it around the layout, and `useModals` around each
// dialog, which is drawn outside the page that opened it.

export const WorkspaceApiContext = createContext<WorkspaceApi | null>(null);

/**
 * Gives what is under it a workspace's client: the one it mounted with, whatever it is given
 * later. The workspace's route passes its context's (`enterWorkspace` makes one on each
 * navigation), so a page's hooks see one client for as long as it is mounted, and an old page
 * keeps its own while it stays mounted, hidden, during a switch. The route mounts it again for
 * another workspace.
 */
export function WorkspaceApiProvider({
  api,
  children,
}: {
  api: WorkspaceApi;
  children: ReactNode;
}) {
  const [kept] = useState<WorkspaceApi>(() => ({ trpc: api.trpc, ipc: api.ipc }));
  return <WorkspaceApiContext.Provider value={kept}>{children}</WorkspaceApiContext.Provider>;
}

/** This page's workspace's client: `const { trpc, ipc } = useWorkspaceApi()`. */
export function useWorkspaceApi(): WorkspaceApi {
  const api = useContext(WorkspaceApiContext);
  if (api === null) {
    throw new Error("useWorkspaceApi needs a workspace's page (or a dialog one opened) around it");
  }
  return api;
}
