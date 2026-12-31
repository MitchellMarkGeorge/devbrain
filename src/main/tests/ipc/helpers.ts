import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import type { IpcMainInvokeEvent } from 'electron';
import type { WorkspaceId } from '@common/ids';
import type { IpcRequest, IpcResult } from '@common/ipc/types';
import { closeApp, openApp, type AppScope, type OpenWorkspace } from '@main/core';
import { openMemorySettingsStore } from '@main/core/tests/__mocks__/memory-settings-store';
import { WORKSPACE_OPTIONS } from '@main/core/tests/utils';
import * as workspaces from '@main/core/workspace';
import { createContext, type CreateContextOptions } from '@main/ipc/context';
import type { Desktop } from '@main/ipc/desktop';
import { invokeHandler } from '../__mocks__/electron';

// What the IPC tests share: a context over the app's scope, and a DevBrain folder in a temporary
// directory.

// the app the routes were last attached over
let attached: AppScope | null = null;

export function testContext(
  app: AppScope | null = null,
  desktop?: Desktop,
  workspaceOptions = WORKSPACE_OPTIONS,
) {
  attached = app;
  const log = { debug: vi.fn() };
  return (call: Pick<CreateContextOptions, 'event' | 'workspaceId'>) =>
    createContext({ ...call, app, workspaceOptions, desktop, log });
}

// the workspace a page of the app would name in its calls: the open one, as it shows no other
export const openWorkspaceId = (): WorkspaceId | null =>
  (attached && workspaces.currentWorkspace(attached))?.scope.info.id ?? null;

// Calls a procedure through the transport, as the renderer's link would, naming the open workspace
// unless `workspaceId` says another
export function call<T = unknown>(
  path: string,
  input?: unknown,
  type: 'query' | 'mutation' = 'query',
  workspaceId: WorkspaceId | null = openWorkspaceId(),
): Promise<IpcResult<T>> {
  const event = {} as IpcMainInvokeEvent;
  const request: IpcRequest = { path, type, input, workspaceId };
  return invokeHandler('ipc:call', event, request) as Promise<IpcResult<T>>;
}

// a new DevBrain folder in a temporary directory; `cleanup` closes it and removes the directory
export async function tempDevBrain(): Promise<{ app: AppScope; cleanup: () => Promise<void> }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-ipc-'));
  const app = await openApp({
    path: path.join(dir, 'brain'),
    settingsStore: openMemorySettingsStore,
    createIfMissing: true,
  });
  return {
    app,
    cleanup: async () => {
      await closeApp(app);
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}

// a new workspace in `app`'s folder, closed, as the registry keeps it
export async function createWorkspace(app: AppScope, name: string) {
  const info = await workspaces.createWorkspace(app, WORKSPACE_OPTIONS, {
    name,
    color: '#000000',
  });
  return info.id;
}

// opens a workspace, with nothing it is built with configured unless the test passes it
export function openWorkspace(
  app: AppScope,
  id: WorkspaceId,
  workspaceOptions = WORKSPACE_OPTIONS,
): Promise<OpenWorkspace> {
  return workspaces.openWorkspace(app, workspaceOptions, id);
}
