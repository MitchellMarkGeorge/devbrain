import { EventEmitter } from 'node:events';
import { connectWorkspace } from '@main/core/workspace/connection';
import { deferred } from '@main/core/tests/utils';
import { closeBeforeQuit } from '../../runtime/lifecycle';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { WorkspaceId } from '@common/ids';
import { WORKSPACE_OPTIONS } from '@main/core/tests/utils';
import { openFileSettingsStore } from './__mocks__/file-store';

import { setSetting } from '@main/core/settings';
import { lastOpenedWorkspace, loadDevBrain } from '../../runtime/start';
import { initialRoute } from '../../runtime/last-page';
import { listTasks } from '@main/core/tasks';
import { closeApp, openApp, type AppScope, type OpenWorkspace } from '@main/core';
import {
  createWorkspace,
  currentWorkspace,
  listWorkspaces,
  openWorkspace,
  setLastPage,
} from '@main/core/workspace';

// Which DevBrain folder and workspace the app opens at start. Settings are kept in the folder's
// settings.json, as electron-store keeps them, so a setting one DevBrain writes is read at the next
// start.

// the real one, which a test can hold
vi.mock('@main/core/workspace/connection', { spy: true });

let tmpDir: string;
let rootPath: string;
let started: AppScope | null = null;

function quietLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

// a DevBrain folder with these workspaces, created in order and closed
async function folderWith(...names: string[]): Promise<{ app: AppScope; ids: WorkspaceId[] }> {
  const app = await openApp({
    settingsStore: openFileSettingsStore,
    path: rootPath,
    createIfMissing: true,
  });
  const ids: WorkspaceId[] = [];
  for (const name of names) {
    const info = await createWorkspace(app, WORKSPACE_OPTIONS, { name, color: '#000000' });
    ids.push(info.id);
  }
  return { app, ids };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-start-'));
  rootPath = path.join(tmpDir, 'brain');
});

afterEach(async () => {
  if (started) await closeApp(started);
  started = null;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('loadDevBrain', () => {
  it('returns null and says how to make one when there is none to load', async () => {
    const logger = quietLogger();
    started = await loadDevBrain({
      settingsStore: openFileSettingsStore,
      rootPath,
      createIfMissing: false,
      logger,
    });
    expect(started).toBeNull();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('npm run seed:dev'));
    await expect(fs.stat(rootPath)).rejects.toThrow();
  });

  it('creates an empty one on first run when asked to, opening nothing', async () => {
    started = await loadDevBrain({
      settingsStore: openFileSettingsStore,
      rootPath,
      createIfMissing: true,
      logger: quietLogger(),
    });
    expect(started).not.toBeNull();
    expect(currentWorkspace(started!)).toBeNull();
    expect((await fs.stat(path.join(rootPath, 'workspaces.json'))).isFile()).toBe(true);
  });

  it('creates one in an empty directory', async () => {
    await fs.mkdir(rootPath);
    started = await loadDevBrain({
      settingsStore: openFileSettingsStore,
      rootPath,
      createIfMissing: true,
      logger: quietLogger(),
    });
    expect(listWorkspaces(started!).items).toEqual([]);
  });

  it('opens no workspace, even the one open last time: the renderer opens what its route names', async () => {
    const { app, ids } = await folderWith('Last');
    setSetting(app, 'state.lastWorkspaceId', ids[0]);
    started = await loadDevBrain({
      settingsStore: openFileSettingsStore,
      rootPath,
      createIfMissing: false,
      logger: quietLogger(),
    });
    expect(currentWorkspace(started!)).toBeNull();
  });

  it('throws for a folder that is not a DevBrain folder, changing nothing', async () => {
    await fs.mkdir(rootPath);
    await fs.writeFile(path.join(rootPath, 'notes.txt'), 'mine');
    await expect(
      loadDevBrain({
        settingsStore: openFileSettingsStore,
        rootPath,
        createIfMissing: true,
        logger: quietLogger(),
      }),
    ).rejects.toThrow('settings.json');
    expect(await fs.readdir(rootPath)).toEqual(['notes.txt']);
  });
});

describe('initialRoute', () => {
  const load = async () =>
    (started = await loadDevBrain({
      settingsStore: openFileSettingsStore,
      rootPath,
      createIfMissing: false,
      logger: quietLogger(),
    }))!;

  it('is onboarding without DevBrain, with no last workspace, or when it has been deleted', async () => {
    expect(initialRoute(null)).toBe('/onboarding');
    const { app } = await folderWith('First', 'Second');
    expect(initialRoute(app)).toBe('/onboarding');
    setSetting(app, 'state.lastWorkspaceId', 'wsp_gone');
    expect(initialRoute(app)).toBe('/onboarding');
  });

  it('is the last workspace, opening nothing: the renderer opens what its route names', async () => {
    const { app, ids } = await folderWith('First', 'Last');
    setSetting(app, 'state.lastWorkspaceId', ids[1]);
    setSetting(app, 'settings.general.openToLastPage', false);
    setLastPage(app, ids[1], `/app/${ids[1]}/notes`);
    const loaded = await load();
    expect(initialRoute(loaded)).toBe(`/app/${ids[1]}`);
    expect(currentWorkspace(loaded)).toBeNull();
  });

  it("is the last workspace's last page with Reopen last page on", async () => {
    const { app, ids } = await folderWith('Last');
    setSetting(app, 'state.lastWorkspaceId', ids[0]);
    setSetting(app, 'settings.general.openToLastPage', true);
    expect(initialRoute(app)).toBe(`/app/${ids[0]}`);
    setLastPage(app, ids[0], `/app/${ids[0]}/tasks?view=board`);
    expect(initialRoute(app)).toBe(`/app/${ids[0]}/tasks?view=board`);
  });

  it('is the open workspace when one is open, on the last page the window showed in it', async () => {
    const { app, ids } = await folderWith('First', 'Last');
    setSetting(app, 'settings.general.openToLastPage', true);
    await openWorkspace(app, WORKSPACE_OPTIONS, ids[0]);
    setSetting(app, 'state.lastWorkspaceId', ids[1]);
    expect(initialRoute(app)).toBe(`/app/${ids[0]}`);
    const seen = { of: (id: WorkspaceId) => (id === ids[0] ? `/app/${ids[0]}/calendar` : null) };
    expect(initialRoute(app, seen)).toBe(`/app/${ids[0]}/calendar`);
    await closeApp(app);
  });
});

describe('lastOpenedWorkspace', () => {
  it('is the last workspace opened, while it is still registered', async () => {
    const { app, ids } = await folderWith('First', 'Last');
    expect(lastOpenedWorkspace(app)).toBeNull();

    setSetting(app, 'state.lastWorkspaceId', ids[1]);
    expect(lastOpenedWorkspace(app)).toBe(ids[1]);

    setSetting(app, 'state.lastWorkspaceId', 'wsp_gone');
    expect(lastOpenedWorkspace(app)).toBeNull();
  });
});

describe('startup shutdown', () => {
  it('holds quit during a pending workspace open and closes it before quitting', async () => {
    const { app, ids } = await folderWith('Opening');
    setSetting(app, 'state.lastWorkspaceId', ids[0]);
    const { connectWorkspace: originalOpen } = await vi.importActual<
      typeof import('@main/core/workspace/connection')
    >('@main/core/workspace/connection');
    const opening = deferred<OpenWorkspace>();
    const release = deferred<void>();
    vi.mocked(connectWorkspace).mockImplementationOnce(async (...args) => {
      const workspace = await originalOpen(...args);
      opening.resolve(workspace);
      await release.promise;
      return workspace;
    });
    try {
      // as the app starts: load DevBrain, hook quit to its close, then the renderer's open
      const loaded = await loadDevBrain({
        settingsStore: openFileSettingsStore,
        rootPath,
        createIfMissing: false,
        logger: quietLogger(),
      });
      started = loaded;
      const app = Object.assign(new EventEmitter(), { quit: vi.fn<() => void>() });
      closeBeforeQuit(app, () => closeApp(loaded!), quietLogger());
      const reopening = openWorkspace(loaded!, WORKSPACE_OPTIONS, ids[0]);
      const workspace = await opening.promise;

      const event = { preventDefault: vi.fn() };
      app.emit('before-quit', event);
      app.emit('before-quit', event);
      expect(event.preventDefault).toHaveBeenCalledTimes(2);
      expect(app.quit).not.toHaveBeenCalled();

      // the close waits for the open to finish, then closes the workspace it opened
      release.resolve(undefined);
      await reopening;
      await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce());
      expect(currentWorkspace(loaded!)).toBeNull();
      expect(() => listTasks(workspace.scope)).toThrow();
    } finally {
      release.resolve(undefined);
    }
  });
});
