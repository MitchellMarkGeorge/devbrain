import type { QueryClient } from '@tanstack/react-query';
import { ipc, trpc } from '@renderer/ipc';

// What belongs to no workspace, for a workspace's pages: the settings file's settings, the open
// workspace's info and the app's own actions. They are the app's client's (docs/ipc/design.md,
// "The workspace a call is for"), which a workspace's code reaches through these, so `trpc` and
// `ipc` in it are always its workspace's.

/** The settings file's settings. A component that draws from them uses `useSettings`. */
export const settingsQuery = () => trpc.settings.get.queryOptions();

/** The open workspace: its name, colour and own settings. A component uses `useOpenWorkspace`. */
export const openWorkspaceQuery = () => trpc.workspaces.current.queryOptions();

/**
 * The settings, for a loader or a handler. They are always in the cache (startup seeds them, the
 * workspace's route reads them under the splash, and a change refetches them), so this never asks
 * main once they are.
 */
export const readSettings = (queryClient: QueryClient) =>
  queryClient.query({ ...settingsQuery(), staleTime: 'static' });

/** The open workspace, for a loader: read by the workspace's route, so already there. */
export const readOpenWorkspace = (queryClient: QueryClient) =>
  queryClient.query({ ...openWorkspaceQuery(), staleTime: 'static' });

/** The open workspace as the cache has it, without reading or watching it. */
export const cachedOpenWorkspace = (queryClient: QueryClient) =>
  queryClient.getQueryData(openWorkspaceQuery().queryKey);

/** Shows a file or folder in the system's file manager. */
export const showFile = (path: string) => ipc.app.showFile.mutate({ path });
