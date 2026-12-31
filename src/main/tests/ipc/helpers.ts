import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import type { IpcMainInvokeEvent } from 'electron';
import type { WorkspaceId } from '@common/ids';
import type { IpcRequest, IpcResult } from '@common/ipc/types';
import { openDevBrain, type DevBrain, type WorkspaceOptions } from '@main/core';
import { openMemorySettingsStore } from '@main/core/tests/__mocks__/memory-settings-store';
import { WORKSPACE_OPTIONS } from '@main/core/tests/utils';
import { createContext, type CreateContextOptions } from '@main/ipc/context';
import type { Desktop } from '@main/ipc/desktop';
import { invokeHandler } from '../__mocks__/electron';

// What the IPC tests share: a context over a DevBrain, and a DevBrain folder in a temporary
// directory.

// the DevBrain the routes were last attached over
let attached: DevBrain | null = null;

export function testContext(devBrain: DevBrain | null = null, desktop?: Desktop) {
  attached = devBrain;
  const log = { debug: vi.fn() };
  return (call: Pick<CreateContextOptions, 'event' | 'workspaceId'>) =>
    createContext({ ...call, devBrain, desktop, log });
}

// the workspace a page of the app would name in its calls: the open one, as it shows no other
export const openWorkspaceId = (): WorkspaceId | null =>
  attached?.currentWorkspace?.info.id ?? null;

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
export async function tempDevBrain(
  workspace: Partial<WorkspaceOptions> = {},
): Promise<{ devBrain: DevBrain; cleanup: () => Promise<void> }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-ipc-'));
  const devBrain = await openDevBrain({
    path: path.join(dir, 'brain'),
    settingsStore: openMemorySettingsStore,
    createIfMissing: true,
    workspace: { ...WORKSPACE_OPTIONS, ...workspace },
  });
  return {
    devBrain,
    cleanup: async () => {
      await devBrain.close();
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}

// a new workspace in `devBrain`, closed, as the registry keeps it
export async function createWorkspace(devBrain: DevBrain, name: string) {
  const info = await devBrain.workspaces.create({ name, color: '#000000' });
  return info.id;
}
