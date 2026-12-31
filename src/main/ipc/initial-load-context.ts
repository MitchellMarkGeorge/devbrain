import { ipcMain } from 'electron';
import type { IpcMainEvent } from 'electron';
import { IPC_INITIAL_LOAD_CONTEXT_CHANNEL } from '@common/ipc/constants';
import type { InitialLoadContext } from '@common/ipc/types';
import type { Page, WorkspaceInfo } from '@common/types';
import type { AppScope } from '@main/core';
import { getSetting } from '@main/core/settings';
import { currentWorkspace, listWorkspaces } from '@main/core/workspace';

const NO_WORKSPACES: Page<WorkspaceInfo> = { items: [], nextCursor: null };

export function initialLoadContext(app: AppScope | null): InitialLoadContext {
  if (app === null) {
    return {
      devBrainAvailable: false,
      current: null,
      workspaces: NO_WORKSPACES,
      settings: null,
    };
  }
  return {
    devBrainAvailable: true,
    current: currentWorkspace(app)?.scope.info ?? null,
    workspaces: listWorkspaces(app),
    settings: getSetting(app, 'settings'),
  };
}

/**
 * Answers the preload's synchronous initial load context message with `build()`, or null when it
 * throws (an unreadable registry), so the page falls back to fetching. The renderer waits on the
 * answer, so one is always given: null too to a sender that isn't the app's page (`isTrusted`,
 * isAppSender in src/main/runtime/security.ts). Returns the function that stops answering.
 */
export function attachInitialLoadContext(
  build: () => InitialLoadContext,
  onError: (error: unknown) => void,
  isTrusted: (event: IpcMainEvent) => boolean = () => true,
): () => void {
  const listener = (event: IpcMainEvent) => {
    if (!isTrusted(event)) {
      event.returnValue = null;
      return;
    }
    try {
      event.returnValue = build();
    } catch (error) {
      onError(error);
      event.returnValue = null;
    }
  };
  ipcMain.on(IPC_INITIAL_LOAD_CONTEXT_CHANNEL, listener);
  return () => {
    ipcMain.removeListener(IPC_INITIAL_LOAD_CONTEXT_CHANNEL, listener);
  };
}
