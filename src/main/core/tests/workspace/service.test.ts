import { defaultWorkspaceSettings } from '@common/types';
import { deferred, onWorkspaceChange, testAppScope, WORKSPACE_OPTIONS } from '../utils';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WorkspaceId } from '@common/ids';
import type { DisconnectResult, Integration, WorkspaceInfo } from '@common/types';
import {
  InvalidInputError,
  NotFoundError,
  WorkspaceDataMissingError,
  WorkspaceNotOpenError,
} from '../../shared/errors';
import { FakeCipher } from '../__mocks__/fake-cipher';
import { readManifest, writeManifest } from '../../workspace/manifest';

// Mock what connects to a workspace's database, so these tests don't need SQLite
vi.mock('../../workspace/connection', () => ({
  connectNewWorkspace: vi.fn(),
  connectWorkspace: vi.fn(),
  startIndexes: vi.fn(),
}));

// and so that they need no integrations' rows
vi.mock('../../integrations', () => ({
  listIntegrations: vi.fn(() => []),
  disconnect: vi.fn(),
  markUnreadableNeedsReauth: vi.fn(),
}));

import { disconnect, listIntegrations } from '../../integrations';
import type { AppScope, OpenWorkspace } from '../../scope';
import type { Logger } from '../../shared/logger';
import {
  closeWorkspace,
  createWorkspace,
  currentWorkspace,
  deleteWorkspace,
  getWorkspace,
  getWorkspaceByName,
  listWorkspaces,
  openIfNoneOpen,
  openWorkspace,
  setLastPage,
  setWorkspaceSetting,
  updateWorkspace,
  type WorkspaceChange,
} from '../../workspace';
import { connectNewWorkspace, connectWorkspace, startIndexes } from '../../workspace/connection';

const makeInfo = (overrides: Partial<WorkspaceInfo> = {}): WorkspaceInfo => ({
  id: 'wsp_test001' as WorkspaceId,
  name: 'Test Workspace',
  color: '#000000',
  path: '/fake/workspaces/wsp_test001',
  createdAt: Date.now(),
  lastOpenedAt: null,
  lastPage: null,
  settings: defaultWorkspaceSettings(),
  ...overrides,
});

// makes these the open workspace's integrations, recording each disconnect in `calls`
const fakeIntegrations = (ids: string[], calls: string[] = []) => {
  vi.mocked(listIntegrations).mockReturnValue(ids.map((id) => ({ id })) as Integration[]);
  vi.mocked(disconnect).mockImplementation(async (_ws, id) => {
    calls.push(`disconnect ${id}`);
    return {} as DisconnectResult;
  });
};

// a registry from before manifests, with each workspace's details in its entry (the last page was
// never kept there)
const makeRegistry = (infos: Omit<WorkspaceInfo, 'lastPage'>[]) =>
  Object.fromEntries(
    infos.map((info) => [
      info.id,
      Object.fromEntries(
        Object.entries(info).filter(([key]) => key !== 'lastPage' && key !== 'settings'),
      ),
    ]),
  ) as Record<WorkspaceId, Omit<WorkspaceInfo, 'lastPage'>>;

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-wssvc-'));
  vi.resetAllMocks();
  fakeIntegrations([]);
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true });
});

const writeRegistry = (dir: string, infos: Omit<WorkspaceInfo, 'lastPage'>[]) => {
  fsSync.writeFileSync(
    path.join(dir, 'workspaces.json'),
    JSON.stringify(makeRegistry(infos), null, 2),
    'utf8',
  );
};

// Establish state through the public lifecycle API rather than mutating app.open.
async function setOpenWorkspace(app: AppScope, workspace: { scope: { info: WorkspaceInfo } }) {
  const info = listWorkspaces(app).items.find((item) => item.id === workspace.scope.info.id) ?? {
    ...workspace.scope.info,
    path: path.join(tmpDir, 'fixtures', workspace.scope.info.id),
  };
  await fs.mkdir(info.path, { recursive: true });
  const registry = makeRegistry(listWorkspaces(app).items);
  registry[info.id] ??= info;
  writeRegistry(tmpDir, Object.values(registry));
  if (!('sync' in workspace)) Object.assign(workspace, { sync: { start: vi.fn() } });
  if (!('reminders' in workspace)) Object.assign(workspace, { reminders: { start: vi.fn() } });
  vi.mocked(connectWorkspace).mockResolvedValueOnce(workspace as never);
  await openWorkspace(app, WORKSPACE_OPTIONS, info.id);
}

describe('Workspaces — registry reads', () => {
  it('listAll() returns empty array when workspaces.json is absent', () => {
    const app = testAppScope({ rootPath: tmpDir });
    expect(listWorkspaces(app).items).toEqual([]);
  });

  it('listAll() returns all workspace infos', () => {
    const infos = [makeInfo(), makeInfo({ id: 'wsp_test002' as WorkspaceId, name: 'Second' })];
    writeRegistry(tmpDir, infos);
    const app = testAppScope({ rootPath: tmpDir });
    expect(listWorkspaces(app).items).toHaveLength(2);
  });

  it('getById() returns matching workspace info', () => {
    const info = makeInfo();
    writeRegistry(tmpDir, [info]);
    const app = testAppScope({ rootPath: tmpDir });
    expect(getWorkspace(app, info.id)).toMatchObject({ id: info.id, name: info.name });
  });

  it('getById() throws NotFoundError for unknown id', () => {
    writeRegistry(tmpDir, [makeInfo()]);
    const app = testAppScope({ rootPath: tmpDir });
    expect(() => getWorkspace(app, 'wsp_unknown' as WorkspaceId)).toThrow(NotFoundError);
  });

  it('getByName() returns matching workspace info', () => {
    const info = makeInfo({ name: 'Unique Name' });
    writeRegistry(tmpDir, [info]);
    const app = testAppScope({ rootPath: tmpDir });
    expect(getWorkspaceByName(app, 'Unique Name')).toMatchObject({ id: info.id });
  });

  it('getByName() returns null for unknown name', () => {
    writeRegistry(tmpDir, [makeInfo()]);
    const app = testAppScope({ rootPath: tmpDir });
    expect(getWorkspaceByName(app, 'Unknown')).toBeNull();
  });

  it('getByName() is case-sensitive', () => {
    const info = makeInfo({ name: 'MyWorkspace' });
    writeRegistry(tmpDir, [info]);
    const app = testAppScope({ rootPath: tmpDir });
    expect(getWorkspaceByName(app, 'myworkspace')).toBeNull();
    expect(getWorkspaceByName(app, 'MYWORKSPACE')).toBeNull();
    expect(getWorkspaceByName(app, 'MyWorkspace')).not.toBeNull();
  });
});

describe('Workspaces — create', () => {
  it('adds a new entry to workspaces.json', async () => {
    writeRegistry(tmpDir, []);
    const workspacesDir = path.join(tmpDir, 'workspaces');
    await fs.mkdir(workspacesDir);

    const fakeWorkspace = {
      scope: { info: makeInfo() },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectNewWorkspace).mockResolvedValue(fakeWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'New WS', color: '#ff0000' });

    expect(listWorkspaces(app).items).toHaveLength(1);
    expect(listWorkspaces(app).items[0].name).toBe('New WS');
  });

  it('persists the workspace color', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    const fakeWorkspace = {
      scope: { info: makeInfo() },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectNewWorkspace).mockResolvedValue(fakeWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'Colored', color: '#aabbcc' });

    expect(listWorkspaces(app).items[0].color).toBe('#aabbcc');
  });

  it('creates unique ids for multiple workspaces', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    vi.mocked(connectNewWorkspace).mockResolvedValue({
      scope: { info: makeInfo() },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    } as never);

    const app = testAppScope({ rootPath: tmpDir });
    await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'WS 1', color: '#000000' });
    await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'WS 2', color: '#000000' });

    const all = listWorkspaces(app).items;
    expect(all).toHaveLength(2);
    expect(all[0].id).not.toBe(all[1].id);
  });

  it('sends created once the workspace is registered, and nothing when creating fails', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));
    vi.mocked(connectNewWorkspace)
      .mockResolvedValueOnce({ scope: { info: makeInfo() }, close: vi.fn() } as never)
      .mockRejectedValueOnce(new Error('migration failed'));
    const app = testAppScope({ rootPath: tmpDir });
    const sent: { type: string; registered: boolean }[] = [];
    onWorkspaceChange(app, (change) =>
      sent.push({
        type: change.type,
        registered: change.type === 'created' && listWorkspaces(app).items.length === 1,
      }),
    );

    const created = await createWorkspace(app, WORKSPACE_OPTIONS, {
      name: 'New WS',
      color: '#ff0000',
    });
    await expect(
      createWorkspace(app, WORKSPACE_OPTIONS, { name: 'Broken', color: '#ff0000' }),
    ).rejects.toThrow();

    expect(sent).toEqual([{ type: 'created', registered: true }]);
    expect(created.name).toBe('New WS');
  });

  it('calls connectNewWorkspace with the generated workspace info', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    const fakeWorkspace = {
      scope: { info: makeInfo() },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectNewWorkspace).mockResolvedValue(fakeWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'Check Args', color: '#000' });

    expect(connectNewWorkspace).toHaveBeenCalledOnce();
    const calledInfo = vi.mocked(connectNewWorkspace).mock.calls[0][2];
    expect(calledInfo.name).toBe('Check Args');
    expect(calledInfo.id).toMatch(/^wsp_/);
  });

  it('sets createdAt to a recent timestamp', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    const before = Date.now();
    vi.mocked(connectNewWorkspace).mockResolvedValue({
      scope: { info: makeInfo() },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    } as never);

    const app = testAppScope({ rootPath: tmpDir });
    await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'Timestamp', color: '#000000' });
    const after = Date.now();

    const created = listWorkspaces(app).items[0];
    expect(created.createdAt).toBeGreaterThanOrEqual(before);
    expect(created.createdAt).toBeLessThanOrEqual(after);
  });

  it('new workspace has lastOpenedAt as null', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    vi.mocked(connectNewWorkspace).mockResolvedValue({
      scope: { info: makeInfo() },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    } as never);

    const app = testAppScope({ rootPath: tmpDir });
    await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'New', color: '#000000' });

    expect(listWorkspaces(app).items[0].lastOpenedAt).toBeNull();
  });
});

describe('Workspaces — update', () => {
  // two workspaces in the registry, and an app recording every change it sends
  function setup() {
    const infos = [
      makeInfo({
        id: 'wsp_first' as WorkspaceId,
        name: 'First',
        color: '#fb2c36',
        path: path.join(tmpDir, 'wsp_first'),
      }),
      makeInfo({
        id: 'wsp_second' as WorkspaceId,
        name: 'Second',
        color: '#2b7fff',
        path: path.join(tmpDir, 'wsp_second'),
      }),
    ];
    writeRegistry(tmpDir, infos);
    for (const info of infos) fsSync.mkdirSync(info.path, { recursive: true });
    const app = testAppScope({ rootPath: tmpDir });
    const changes: WorkspaceChange[] = [];
    onWorkspaceChange(app, (change) => changes.push(change));
    return { app, infos, changes };
  }

  const readRegistryFile = (file = 'workspaces.json') =>
    JSON.parse(fsSync.readFileSync(path.join(tmpDir, file), 'utf8'));

  it('renames a workspace, trimming the name, and keeps its colour', async () => {
    const { app, infos } = setup();

    const updated = await updateWorkspace(app, infos[0].id, { name: '  Side projects ' });

    expect(updated).toEqual({ ...infos[0], name: 'Side projects' });
    expect(getWorkspace(app, infos[0].id)).toEqual(updated);
    expect(getWorkspace(app, infos[1].id)).toEqual(infos[1]);
  });

  it('recolours a workspace and keeps its name', async () => {
    const { app, infos } = setup();

    const updated = await updateWorkspace(app, infos[0].id, { color: '#00bc7d' });

    expect(updated).toEqual({ ...infos[0], color: '#00bc7d' });
    expect(getWorkspace(app, infos[0].id)).toEqual(updated);
  });

  it('changes both at once', async () => {
    const { app, infos } = setup();
    const updated = await updateWorkspace(app, infos[1].id, { name: 'Work', color: '#615fff' });
    expect(getWorkspace(app, infos[1].id)).toEqual({ ...infos[1], name: 'Work', color: '#615fff' });
    expect(updated).toEqual(getWorkspace(app, infos[1].id));
  });

  it('keeps the name and colour only in the folder, dropping the copy an older registry had', async () => {
    const { app, infos } = setup();

    await updateWorkspace(app, infos[0].id, { name: 'Renamed', color: '#f6339a' });

    const expected = {
      ...makeRegistry([infos[1]]),
      [infos[0].id]: { id: infos[0].id, path: infos[0].path, lastOpenedAt: null },
    };
    expect(readRegistryFile()).toEqual(expected);
    expect(readRegistryFile('workspaces.json.bak')).toEqual(expected);
    expect(getWorkspace(app, infos[0].id)).toMatchObject({ name: 'Renamed', color: '#f6339a' });
  });

  it("rewrites the folder's manifest, so a copy carries the new name and colour", async () => {
    const { app, infos } = setup();

    await updateWorkspace(app, infos[0].id, { name: 'Renamed' });
    expect(readManifest(infos[0].path)).toEqual({
      id: infos[0].id,
      name: 'Renamed',
      color: infos[0].color,
      createdAt: infos[0].createdAt,
      lastPage: null,
      settings: defaultWorkspaceSettings(),
    });

    await updateWorkspace(app, infos[0].id, { color: '#00bc7d' });
    expect(readManifest(infos[0].path)).toMatchObject({ name: 'Renamed', color: '#00bc7d' });
    // the other workspace's folder is left alone
    expect(readManifest(infos[1].path)).toBeNull();
  });

  it('throws WorkspaceDataMissingError when the folder is gone, changing and sending nothing', async () => {
    const { app, infos, changes } = setup();
    await fs.rm(infos[0].path, { recursive: true });
    const before = readRegistryFile();

    await expect(updateWorkspace(app, infos[0].id, { name: 'Renamed' })).rejects.toBeInstanceOf(
      WorkspaceDataMissingError,
    );

    expect(readRegistryFile()).toEqual(before);
    expect(getWorkspace(app, infos[0].id).name).toBe('First');
    // and the folder is not brought back empty
    expect(fsSync.existsSync(infos[0].path)).toBe(false);
    expect(changes).toEqual([]);
  });

  it('sends updated with the new info once it is written', async () => {
    const { app, infos, changes } = setup();
    let registeredWhenSent: WorkspaceInfo | undefined;
    onWorkspaceChange(app, () => (registeredWhenSent = getWorkspace(app, infos[0].id)));

    const updated = await updateWorkspace(app, infos[0].id, { name: 'Renamed' });

    expect(changes).toEqual([{ type: 'updated', workspace: updated }]);
    expect(registeredWhenSent).toEqual(updated);
  });

  it("updates the open workspace's info when it is the one changed", async () => {
    const { app, infos } = setup();
    const open = {
      scope: { info: { ...infos[0] } },
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    await setOpenWorkspace(app, open);

    await updateWorkspace(app, infos[0].id, { name: 'Renamed', color: '#fe9a00' });

    expect(currentWorkspace(app)).toBe(open);
    expect(open.scope.info).toMatchObject({ id: infos[0].id, name: 'Renamed', color: '#fe9a00' });
  });

  it("leaves the open workspace's info alone when another one is changed", async () => {
    const { app, infos } = setup();
    const open = {
      scope: { info: { ...infos[0] } },
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    await setOpenWorkspace(app, open);

    await updateWorkspace(app, infos[1].id, { name: 'Other' });

    expect(open.scope.info).toMatchObject({ name: 'First', color: '#fb2c36' });
  });

  it('writes and sends nothing when no value changes', async () => {
    const { app, infos, changes } = setup();
    // an old mtime, which a write would replace
    fsSync.utimesSync(path.join(tmpDir, 'workspaces.json'), 0, 0);

    expect(await updateWorkspace(app, infos[0].id, { name: ' First ', color: '#fb2c36' })).toEqual(
      infos[0],
    );
    expect(await updateWorkspace(app, infos[0].id, {})).toEqual(infos[0]);

    expect(changes).toEqual([]);
    expect(fsSync.statSync(path.join(tmpDir, 'workspaces.json')).mtimeMs).toBe(0);
    expect(fsSync.existsSync(path.join(tmpDir, 'workspaces.json.bak'))).toBe(false);
  });

  it.each([
    ['an empty name', { name: '' }],
    ['a blank name', { name: '   ' }],
    ['a color that is not #rrggbb', { color: 'red' }],
    ['a short hex colour', { color: '#fff' }],
    ['a colour with alpha', { color: '#fb2c36ff' }],
  ])('refuses %s, changing nothing', async (_label, options) => {
    const { app, infos, changes } = setup();
    const registry = readRegistryFile();

    await expect(updateWorkspace(app, infos[0].id, options)).rejects.toBeInstanceOf(
      InvalidInputError,
    );

    expect(readRegistryFile()).toEqual(registry);
    expect(changes).toEqual([]);
  });

  it('refuses an invalid value even when the other one is valid', async () => {
    const { app, infos } = setup();
    await expect(
      updateWorkspace(app, infos[0].id, { name: 'Fine', color: 'nope' }),
    ).rejects.toBeInstanceOf(InvalidInputError);
    expect(getWorkspace(app, infos[0].id)).toEqual(infos[0]);
  });

  it('throws NotFoundError for an unknown id, changing nothing', async () => {
    const { app, changes } = setup();
    const registry = readRegistryFile();

    await expect(
      updateWorkspace(app, 'wsp_missing' as WorkspaceId, { name: 'Ghost' }),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(readRegistryFile()).toEqual(registry);
    expect(changes).toEqual([]);
  });

  it('waits for a running transition, so it never writes over the registry mid-open', async () => {
    const { app, infos } = setup();
    const opening = deferred<unknown>();
    vi.mocked(connectWorkspace).mockReturnValueOnce(opening.promise as never);

    const open = openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);
    const update = updateWorkspace(app, infos[0].id, { name: 'Renamed' });
    opening.resolve({
      scope: { info: { ...infos[0] } },
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    });
    await Promise.all([open, update]);

    // open's lastOpenedAt write and the rename both landed
    const saved = getWorkspace(app, infos[0].id);
    expect(saved.name).toBe('Renamed');
    expect(saved.lastOpenedAt).not.toBeNull();
    expect(currentWorkspace(app)?.scope.info.name).toBe('Renamed');
  });
});

describe('Workspaces — setSetting', () => {
  function setup() {
    const info = makeInfo({
      id: 'wsp_a' as WorkspaceId,
      path: path.join(tmpDir, 'workspaces', 'wsp_a'),
    });
    writeRegistry(tmpDir, [info]);
    fsSync.mkdirSync(info.path, { recursive: true });
    writeManifest(info.path, info);
    const app = testAppScope({ rootPath: tmpDir });
    const changes: WorkspaceChange[] = [];
    onWorkspaceChange(app, (change) => changes.push(change));
    return { app, info, changes };
  }
  const manifestFile = (folder: string) => path.join(folder, 'workspace.json');

  it("keeps one value in the folder's manifest, and sends updated", () => {
    const { app, info, changes } = setup();
    expect(getWorkspace(app, info.id).settings).toEqual({
      calendar: { showTasks: true },
    });
    const updated = setWorkspaceSetting(app, info.id, 'calendar.showTasks', false);
    expect(updated.settings).toEqual({
      calendar: { showTasks: false },
    });
    expect(readManifest(info.path)).toMatchObject({
      name: info.name,
      settings: { calendar: { showTasks: false } },
    });
    expect(getWorkspace(app, info.id).settings.calendar.showTasks).toBe(false);
    expect(changes).toEqual([{ type: 'updated', workspace: updated }]);
  });

  it('writes a group whole, and nothing when the value is unchanged', () => {
    const { app, info, changes } = setup();
    setWorkspaceSetting(app, info.id, 'calendar', { showTasks: false });
    expect(getWorkspace(app, info.id).settings.calendar.showTasks).toBe(false);
    const before = fsSync.statSync(manifestFile(info.path)).mtimeMs;
    setWorkspaceSetting(app, info.id, 'calendar.showTasks', false);
    expect(fsSync.statSync(manifestFile(info.path)).mtimeMs).toBe(before);
    expect(changes).toHaveLength(1);
  });

  it('keeps the settings through a rename and a saved page', async () => {
    const { app, info } = setup();
    setWorkspaceSetting(app, info.id, 'calendar.showTasks', false);
    await updateWorkspace(app, info.id, { name: 'Renamed' });
    setLastPage(app, info.id, '/app/wsp_a/notes');
    expect(getWorkspace(app, info.id)).toMatchObject({
      name: 'Renamed',
      lastPage: '/app/wsp_a/notes',
      settings: { calendar: { showTasks: false } },
    });
  });

  it('reads a manifest without settings, or with a wrong one, as the defaults, keeping its name', () => {
    const { app, info } = setup();
    const file = manifestFile(info.path);
    const manifest = JSON.parse(fsSync.readFileSync(file, 'utf8')) as Record<string, unknown>;
    // written before it had settings
    delete manifest.settings;
    fsSync.writeFileSync(file, JSON.stringify(manifest));
    expect(getWorkspace(app, info.id)).toMatchObject({
      name: info.name,
      settings: { calendar: { showTasks: true } },
    });
    // a group without a value added since, and a wrong value
    fsSync.writeFileSync(file, JSON.stringify({ ...manifest, settings: { calendar: {} } }));
    expect(getWorkspace(app, info.id).settings).toEqual({
      calendar: { showTasks: true },
    });
    // written while "Only scheduled" was the workspace's: it is the settings file's now, and the
    // manifest's value is left out, the one still its own kept
    fsSync.writeFileSync(
      file,
      JSON.stringify({
        ...manifest,
        settings: { calendar: { showTasks: false, onlyScheduledTasks: true } },
      }),
    );
    expect(getWorkspace(app, info.id).settings).toEqual({
      calendar: { showTasks: false },
    });
    fsSync.writeFileSync(
      file,
      JSON.stringify({ ...manifest, settings: { calendar: { showTasks: 'yes' } } }),
    );
    expect(getWorkspace(app, info.id)).toMatchObject({
      name: info.name,
      settings: { calendar: { showTasks: true } },
    });
  });

  it('refuses a wrong value, an unknown workspace and a missing folder', () => {
    const { app, info } = setup();
    expect(() => setWorkspaceSetting(app, info.id, 'calendar.showTasks', 'yes' as never)).toThrow(
      InvalidInputError,
    );
    expect(() =>
      setWorkspaceSetting(app, 'wsp_nope' as WorkspaceId, 'calendar.showTasks', false),
    ).toThrow(NotFoundError);
    fsSync.rmSync(info.path, { recursive: true });
    expect(() => setWorkspaceSetting(app, info.id, 'calendar.showTasks', false)).toThrow(
      WorkspaceDataMissingError,
    );
  });
});

describe('Workspaces — setLastPage', () => {
  function setup() {
    const infos = [
      makeInfo({ id: 'wsp_a' as WorkspaceId, path: path.join(tmpDir, 'workspaces', 'wsp_a') }),
    ];
    writeRegistry(tmpDir, infos);
    for (const info of infos) {
      fsSync.mkdirSync(info.path, { recursive: true });
      writeManifest(info.path, info);
    }
    const app = testAppScope({ rootPath: tmpDir });
    const changes: WorkspaceChange[] = [];
    onWorkspaceChange(app, (change) => changes.push(change));
    return { app, info: infos[0], changes };
  }

  it("keeps the page in the folder's manifest, sending no change", () => {
    const { app, info, changes } = setup();
    setLastPage(app, info.id, '/app/wsp_a/projects?view=card');
    expect(readManifest(info.path)).toMatchObject({
      name: info.name,
      lastPage: '/app/wsp_a/projects?view=card',
    });
    expect(getWorkspace(app, info.id).lastPage).toBe('/app/wsp_a/projects?view=card');
    expect(changes).toEqual([]);
  });

  it('keeps the page through a rename', async () => {
    const { app, info } = setup();
    setLastPage(app, info.id, '/app/wsp_a/notes');
    await updateWorkspace(app, info.id, { name: 'Renamed' });
    expect(getWorkspace(app, info.id)).toMatchObject({
      name: 'Renamed',
      lastPage: '/app/wsp_a/notes',
    });
  });

  it("refuses a page outside the app, another workspace's page, an unknown workspace and a missing folder", () => {
    const { app, info } = setup();
    expect(() => setLastPage(app, info.id, '/onboarding')).toThrow(InvalidInputError);
    expect(() => setLastPage(app, info.id, '/app/tasks')).toThrow(InvalidInputError);
    expect(() => setLastPage(app, info.id, '/app/wsp_b/tasks')).toThrow(InvalidInputError);
    expect(() => setLastPage(app, 'wsp_nope' as WorkspaceId, '/app/wsp_nope')).toThrow(
      NotFoundError,
    );
    fsSync.rmSync(info.path, { recursive: true });
    expect(() => setLastPage(app, info.id, '/app/wsp_a')).toThrow(WorkspaceDataMissingError);
  });
});

describe('Workspaces — delete', () => {
  // an app whose open workspace is `info`, as openWorkspace leaves it
  async function openApp(info: WorkspaceInfo) {
    const workspace = { scope: { info }, close: vi.fn() };
    const app = testAppScope({ rootPath: tmpDir });
    await setOpenWorkspace(app, workspace);
    return { app, workspace };
  }

  it('removes the workspace from the registry', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const { app } = await openApp(info);
    await deleteWorkspace(app, info.id);

    expect(listWorkspaces(app).items).toHaveLength(0);
  });

  it('removes the workspace directory from the filesystem', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const { app } = await openApp(info);
    await deleteWorkspace(app, info.id);

    await expect(fs.stat(info.path)).rejects.toThrow();
  });

  it('throws when no matching workspace exists in registry', async () => {
    writeRegistry(tmpDir, []);
    const app = testAppScope({ rootPath: tmpDir });
    await expect(deleteWorkspace(app, 'wsp_missing' as WorkspaceId)).rejects.toThrow(NotFoundError);
  });

  it('throws WorkspaceDataMissingError when the workspace directory is gone', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);

    const { app } = await openApp(info);
    await fs.rm(info.path, { recursive: true });
    await expect(deleteWorkspace(app, info.id)).rejects.toMatchObject({
      code: 'workspace_data_missing',
      workspaceId: info.id,
    });
    expect(listWorkspaces(app).items).toHaveLength(1);
  });

  it('refuses a workspace that is not open, changing nothing', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    const other = makeInfo({
      id: 'wsp_other' as WorkspaceId,
      path: path.join(tmpDir, 'workspaces', 'wsp_other'),
    });
    writeRegistry(tmpDir, [info, other]);
    await fs.mkdir(info.path, { recursive: true });

    // nothing open, then another workspace open
    await expect(deleteWorkspace(testAppScope({ rootPath: tmpDir }), info.id)).rejects.toThrow(
      WorkspaceNotOpenError,
    );
    const { app, workspace } = await openApp(other);
    await expect(deleteWorkspace(app, info.id)).rejects.toThrow(WorkspaceNotOpenError);

    expect(connectWorkspace).toHaveBeenCalledOnce();
    expect(disconnect).not.toHaveBeenCalled();
    expect(workspace.close).not.toHaveBeenCalled();
    expect(currentWorkspace(app)).toBe(workspace);
    expect(listWorkspaces(app).items).toHaveLength(2);
    await expect(fs.stat(info.path)).resolves.toBeDefined();
  });

  it('throws when the workspace directory does not exist on disk, before disconnecting', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_missing_dir') });
    writeRegistry(tmpDir, [info]);
    // Do NOT create the directory

    fakeIntegrations(['int_a']);
    const { app } = await openApp(info);
    await fs.rm(info.path, { recursive: true });
    await expect(deleteWorkspace(app, info.id)).rejects.toThrow(/directory not found/i);
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('closes the workspace before deleting it', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const { app, workspace } = await openApp(info);
    await deleteWorkspace(app, info.id);

    expect(workspace.close).toHaveBeenCalled();
    expect(currentWorkspace(app)).toBeNull();
  });

  it('disconnects its integrations, keeping copies, before closing it', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const calls: string[] = [];
    fakeIntegrations(['int_a', 'int_b'], calls);
    const { app, workspace } = await openApp(info);
    workspace.close.mockImplementation(() => calls.push('close'));

    await deleteWorkspace(app, info.id);

    expect(calls).toEqual(['disconnect int_a', 'disconnect int_b', 'close']);
    expect(disconnect).toHaveBeenCalledWith(workspace.scope, 'int_a', {
      keepLocalCopies: true,
    });
  });

  it('deletes the workspace when an integration fails to disconnect', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    fakeIntegrations(['int_a', 'int_b']);
    vi.mocked(disconnect).mockRejectedValueOnce(new Error('database is locked'));

    const { app } = await openApp(info);
    await deleteWorkspace(app, info.id);

    expect(disconnect).toHaveBeenCalledTimes(2);
    await expect(fs.stat(info.path)).rejects.toThrow();
  });

  it('removes only the targeted workspace when multiple exist', async () => {
    const a = makeInfo({
      id: 'wsp_aaa' as WorkspaceId,
      path: path.join(tmpDir, 'workspaces', 'wsp_aaa'),
    });
    const b = makeInfo({
      id: 'wsp_bbb' as WorkspaceId,
      name: 'B',
      path: path.join(tmpDir, 'workspaces', 'wsp_bbb'),
    });
    writeRegistry(tmpDir, [a, b]);
    await fs.mkdir(a.path, { recursive: true });
    await fs.mkdir(b.path, { recursive: true });

    const { app } = await openApp(a);
    await deleteWorkspace(app, a.id);

    const remaining = listWorkspaces(app).items;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('wsp_bbb');
    await expect(fs.stat(b.path)).resolves.toBeDefined();
  });
});

describe('Workspaces — open', () => {
  it('throws when workspace id is not in registry', async () => {
    writeRegistry(tmpDir, []);
    const app = testAppScope({ rootPath: tmpDir });
    await expect(
      openWorkspace(app, WORKSPACE_OPTIONS, 'wsp_unknown' as WorkspaceId),
    ).rejects.toThrow(NotFoundError);
  });

  it('throws when workspace directory does not exist', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_missing') });
    writeRegistry(tmpDir, [info]);
    const app = testAppScope({ rootPath: tmpDir });
    await expect(openWorkspace(app, WORKSPACE_OPTIONS, info.id)).rejects.toThrow(
      WorkspaceDataMissingError,
    );
    await expect(openWorkspace(app, WORKSPACE_OPTIONS, info.id)).rejects.toMatchObject({
      code: 'workspace_data_missing',
      workspaceId: info.id,
    });
  });

  it('sets currentWorkspace after a successful open', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const fakeWorkspace = {
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectWorkspace).mockResolvedValue(fakeWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    await openWorkspace(app, WORKSPACE_OPTIONS, info.id);

    expect(currentWorkspace(app)).toBe(fakeWorkspace);
  });

  it('updates lastOpenedAt in the registry', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const fakeWorkspace = {
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectWorkspace).mockResolvedValue(fakeWorkspace as never);

    const before = Date.now();
    const app = testAppScope({ rootPath: tmpDir });
    await openWorkspace(app, WORKSPACE_OPTIONS, info.id);
    const after = Date.now();

    const updated = getWorkspace(app, info.id);
    expect(updated.lastOpenedAt).toBeTypeOf('number');
    expect(updated.lastOpenedAt).toBeGreaterThanOrEqual(before);
    expect(updated.lastOpenedAt).toBeLessThanOrEqual(after);
  });

  it('returns the opened workspace', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const fakeWorkspace = {
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectWorkspace).mockResolvedValue(fakeWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    const result = await openWorkspace(app, WORKSPACE_OPTIONS, info.id);

    expect(result).toBe(fakeWorkspace);
  });

  it('calls connectWorkspace (not connectNewWorkspace)', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    vi.mocked(connectWorkspace).mockResolvedValue({
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    } as never);

    const app = testAppScope({ rootPath: tmpDir });
    await openWorkspace(app, WORKSPACE_OPTIONS, info.id);

    expect(connectWorkspace).toHaveBeenCalledOnce();
    expect(connectNewWorkspace).not.toHaveBeenCalled();
  });
});

describe('Workspaces — sync', () => {
  it('open starts syncing the opened workspace, its reminders, and building its indexes if they never were', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const fakeWorkspace = {
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectWorkspace).mockResolvedValue(fakeWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    await openWorkspace(app, WORKSPACE_OPTIONS, info.id);

    expect(fakeWorkspace.sync.start).toHaveBeenCalledOnce();
    expect(fakeWorkspace.reminders.start).toHaveBeenCalledOnce();
    expect(startIndexes).toHaveBeenCalledExactlyOnceWith(fakeWorkspace.scope);
  });

  it('create leaves the workspace closed and not current: only an opened one is', async () => {
    const created = {
      scope: { info: makeInfo() },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectNewWorkspace).mockResolvedValue(created as never);
    const app = testAppScope({ rootPath: tmpDir });
    const types: string[] = [];
    onWorkspaceChange(app, (change) => types.push(change.type));

    const info = await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'New', color: '#000000' });

    expect(created.sync.start).not.toHaveBeenCalled();
    expect(created.close).toHaveBeenCalledOnce();
    expect(currentWorkspace(app)).toBeNull();
    // it never became current, so neither opened nor closed is sent, only that it was registered
    expect(types).toEqual(['created']);
    expect(info).toEqual(getWorkspace(app, info.id));
  });

  it('open waits for the current workspace to close before opening the next', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    let finishClose!: () => void;
    const prevWorkspace = {
      scope: { info: makeInfo({ id: 'wsp_prev' as WorkspaceId }) },
      close: vi.fn(() => new Promise<void>((resolve) => (finishClose = resolve))),
    };
    const nextWorkspace = {
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectWorkspace).mockResolvedValue(nextWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    await setOpenWorkspace(app, prevWorkspace);

    const switching = openWorkspace(app, WORKSPACE_OPTIONS, info.id);
    await vi.waitFor(() => expect(prevWorkspace.close).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    expect(connectWorkspace).toHaveBeenCalledOnce();

    finishClose();
    await expect(switching).resolves.toBe(nextWorkspace);
    expect(nextWorkspace.sync.start).toHaveBeenCalledOnce();
  });

  it('opening another workspace closes the current one first', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const prevWorkspace = {
      scope: { info: makeInfo({ id: 'wsp_prev' as WorkspaceId }) },
      close: vi.fn(),
    };
    vi.mocked(connectWorkspace).mockResolvedValue({
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    } as never);

    const app = testAppScope({ rootPath: tmpDir });
    await setOpenWorkspace(app, prevWorkspace);
    await openWorkspace(app, WORKSPACE_OPTIONS, info.id);

    expect(prevWorkspace.close).toHaveBeenCalledOnce();
  });

  it('delete waits for the current workspace to close before removing its directory', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    let finishClose!: () => void;
    const current = {
      scope: { info },
      close: vi.fn(() => new Promise<void>((resolve) => (finishClose = resolve))),
    };
    const app = testAppScope({ rootPath: tmpDir });
    await setOpenWorkspace(app, current);

    const deleting = deleteWorkspace(app, info.id);
    await vi.waitFor(() => expect(current.close).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    expect(fsSync.existsSync(info.path)).toBe(true);

    finishClose();
    await deleting;
    expect(fsSync.existsSync(info.path)).toBe(false);
  });
});

describe('Workspaces — opening while another is open', () => {
  it('closes current workspace before opening new one', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const prevWorkspace = {
      scope: { info: makeInfo({ id: 'wsp_prev' as WorkspaceId }) },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    const nextWorkspace = {
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectWorkspace).mockResolvedValue(nextWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    await setOpenWorkspace(app, prevWorkspace);

    await openWorkspace(app, WORKSPACE_OPTIONS, info.id);

    expect(prevWorkspace.close).toHaveBeenCalled();
    expect(currentWorkspace(app)).toBe(nextWorkspace);
  });

  it('returns the newly opened workspace', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const nextWorkspace = {
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectWorkspace).mockResolvedValue(nextWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    const result = await openWorkspace(app, WORKSPACE_OPTIONS, info.id);

    expect(result).toBe(nextWorkspace);
  });

  it('works when there is no current workspace (does not close anything)', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const nextWorkspace = {
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    };
    vi.mocked(connectWorkspace).mockResolvedValue(nextWorkspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    expect(currentWorkspace(app)).toBeNull();

    await expect(openWorkspace(app, WORKSPACE_OPTIONS, info.id)).resolves.toBe(nextWorkspace);
  });

  it('throws when the target workspace does not exist', async () => {
    writeRegistry(tmpDir, []);
    const app = testAppScope({ rootPath: tmpDir });
    await expect(
      openWorkspace(app, WORKSPACE_OPTIONS, 'wsp_nope' as WorkspaceId),
    ).rejects.toThrow();
  });
});

describe('Workspaces — workspace options', () => {
  const options = { ...WORKSPACE_OPTIONS, cipher: new FakeCipher(), fetch: vi.fn() };

  it('passes its options to every workspace it creates', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));
    vi.mocked(connectNewWorkspace).mockResolvedValue({
      scope: { info: makeInfo() },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    } as never);

    await createWorkspace(testAppScope({ rootPath: tmpDir }), options, {
      name: 'WS',
      color: '#000000',
    });

    expect(vi.mocked(connectNewWorkspace).mock.calls[0][1]).toBe(options);
  });

  it('passes its options to every workspace it opens', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    vi.mocked(connectWorkspace).mockResolvedValue({
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    } as never);

    const app = testAppScope({ rootPath: tmpDir });
    await openWorkspace(app, options, info.id);

    expect(vi.mocked(connectWorkspace)).toHaveBeenCalledWith(app, options, info);
  });
});

describe('Workspaces — cursor pagination', () => {
  const infos = Array.from({ length: 5 }, (_, i) =>
    makeInfo({
      id: `wsp_p${i}` as WorkspaceId,
      name: `WS${i}`,
      // pairs share createdAt to exercise the id tiebreaker
      createdAt: 1000 + Math.floor(i / 2),
    }),
  );

  it('returns a null nextCursor when everything fits', () => {
    writeRegistry(tmpDir, infos);
    const page = listWorkspaces(testAppScope({ rootPath: tmpDir }));
    expect(page.items).toHaveLength(5);
    expect(page.nextCursor).toBeNull();
  });

  it('pages through every workspace exactly once', () => {
    writeRegistry(tmpDir, infos);
    const app = testAppScope({ rootPath: tmpDir });
    const ids: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = listWorkspaces(app, { limit: 2, cursor });
      ids.push(...page.items.map((w) => w.id));
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(ids).toEqual(infos.map((w) => w.id));
  });

  it('rejects invalid limit and garbage cursor', () => {
    writeRegistry(tmpDir, infos);
    const app = testAppScope({ rootPath: tmpDir });
    expect(() => listWorkspaces(app, { limit: 0 })).toThrow(RangeError);
    expect(() => listWorkspaces(app, { cursor: 'bad' })).toThrow();
  });
});

describe('Workspaces — changes', () => {
  // two workspaces in the registry, with directories, and an app recording every change
  async function setup(logger?: Logger) {
    const infos = ['first', 'second'].map((name) =>
      makeInfo({ id: `wsp_${name}` as WorkspaceId, name, path: path.join(tmpDir, name) }),
    );
    writeRegistry(tmpDir, infos);
    await Promise.all(infos.map((info) => fs.mkdir(info.path)));
    // what happened, in order: lifecycle calls on the workspaces and the changes sent
    const log: string[] = [];
    const workspaces = infos.map((info) => ({
      scope: { info },
      close: vi.fn(async () => log.push(`close ${info.id}`)),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    }));
    const app = testAppScope({ rootPath: tmpDir, logger });
    const changes: WorkspaceChange[] = [];
    onWorkspaceChange(app, (change) => {
      changes.push(change);
      if (change.type === 'opening') log.push(`opening ${change.workspaceId}`);
      if (change.type === 'opened') log.push(`opened ${change.workspace.scope.info.id}`);
      if (change.type === 'openFailed') log.push(`openFailed ${change.workspaceId}`);
      if (change.type === 'closed') log.push(`closed ${change.workspaceId}`);
    });
    return { app, infos, workspaces, changes, log };
  }

  it('open sends opening as it starts, and opened once the workspace is current', async () => {
    const { app, infos, workspaces, changes } = await setup();
    vi.mocked(connectWorkspace).mockResolvedValueOnce(workspaces[0] as never);
    let currentWhenSent: unknown;
    onWorkspaceChange(app, () => (currentWhenSent = currentWorkspace(app)));

    await openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);

    expect(changes).toEqual([
      { type: 'opening', workspaceId: infos[0].id },
      { type: 'opened', workspace: workspaces[0] },
    ]);
    expect(currentWhenSent).toBe(workspaces[0]);
  });

  it('sends nothing for a workspace that is not there to open', async () => {
    const { app, changes } = await setup();

    await expect(
      openWorkspace(app, WORKSPACE_OPTIONS, 'wsp_missing' as WorkspaceId),
    ).rejects.toThrow();

    expect(changes).toEqual([]);
  });

  it('sends openFailed when the open fails, once the old workspace has closed', async () => {
    const { app, infos, workspaces, changes, log } = await setup();
    vi.mocked(connectWorkspace)
      .mockResolvedValueOnce(workspaces[0] as never)
      .mockRejectedValueOnce(new Error('corrupt'));
    await openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);

    await expect(openWorkspace(app, WORKSPACE_OPTIONS, infos[1].id)).rejects.toThrow('corrupt');

    expect(changes.slice(2)).toEqual([
      { type: 'opening', workspaceId: infos[1].id },
      { type: 'closed', workspaceId: infos[0].id },
      { type: 'openFailed', workspaceId: infos[1].id },
    ]);
    expect(log.slice(-4)).toEqual([
      'opening wsp_second',
      'close wsp_first',
      'closed wsp_first',
      'openFailed wsp_second',
    ]);
    expect(currentWorkspace(app)).toBeNull();
  });

  it('opening another sends opening first, then closed for the old workspace once it has closed, then opened', async () => {
    const { app, infos, workspaces, changes, log } = await setup();
    vi.mocked(connectWorkspace)
      .mockResolvedValueOnce(workspaces[0] as never)
      .mockResolvedValueOnce(workspaces[1] as never);
    await openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);

    await openWorkspace(app, WORKSPACE_OPTIONS, infos[1].id);

    expect(changes).toEqual([
      { type: 'opening', workspaceId: infos[0].id },
      { type: 'opened', workspace: workspaces[0] },
      { type: 'opening', workspaceId: infos[1].id },
      { type: 'closed', workspaceId: infos[0].id },
      { type: 'opened', workspace: workspaces[1] },
    ]);
    expect(log).toEqual([
      'opening wsp_first',
      'opened wsp_first',
      'opening wsp_second',
      'close wsp_first',
      'closed wsp_first',
      'opened wsp_second',
    ]);
  });

  it('close sends closed once the workspace has closed', async () => {
    const { app, infos, workspaces, changes, log } = await setup();
    vi.mocked(connectWorkspace).mockResolvedValueOnce(workspaces[0] as never);
    await openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);

    await closeWorkspace(app);

    expect(changes.at(-1)).toEqual({ type: 'closed', workspaceId: infos[0].id });
    expect(log.slice(-2)).toEqual(['close wsp_first', 'closed wsp_first']);
  });

  it('delete sends closed once the workspace has closed', async () => {
    const { app, infos, workspaces, changes, log } = await setup();
    vi.mocked(connectWorkspace).mockResolvedValueOnce(workspaces[0] as never);
    await openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);

    await deleteWorkspace(app, infos[0].id);

    expect(changes).toEqual([
      { type: 'opening', workspaceId: infos[0].id },
      { type: 'opened', workspace: workspaces[0] },
      { type: 'closed', workspaceId: infos[0].id },
    ]);
    expect(log.slice(-2)).toEqual(['close wsp_first', 'closed wsp_first']);
  });

  it('create registers the workspace only once its database is created and closed', async () => {
    const { app } = await setup();
    let registeredWhenClosed: boolean | null = null;
    vi.mocked(connectNewWorkspace).mockImplementationOnce(
      async (_app, _options, info) =>
        ({
          scope: { info },
          close: vi.fn(async () => {
            registeredWhenClosed = getWorkspaceByName(app, 'New') !== null;
          }),
        }) as never,
    );

    const info = await createWorkspace(app, WORKSPACE_OPTIONS, { name: 'New', color: '#000000' });

    expect(registeredWhenClosed).toBe(false);
    expect(getWorkspace(app, info.id)).toEqual(info);
  });

  it('a create whose database fails registers nothing, removes its directory and sends nothing', async () => {
    const { app, changes } = await setup();
    let createdPath: string | null = null;
    vi.mocked(connectNewWorkspace).mockImplementationOnce(async (_app, _options, info) => {
      createdPath = info.path;
      throw new Error('migration failed');
    });

    await expect(
      createWorkspace(app, WORKSPACE_OPTIONS, { name: 'New', color: '#000000' }),
    ).rejects.toThrow('migration failed');

    expect(getWorkspaceByName(app, 'New')).toBeNull();
    expect(createdPath).not.toBeNull();
    expect(fsSync.existsSync(createdPath!)).toBe(false);
    expect(changes).toEqual([]);
  });

  it('sends nothing when nothing changes', async () => {
    const { app, infos, changes } = await setup();
    // closing with no workspace open
    await closeWorkspace(app);
    // opening an unknown workspace, or one whose directory is gone
    await expect(openWorkspace(app, WORKSPACE_OPTIONS, 'wsp_nope' as WorkspaceId)).rejects.toThrow(
      NotFoundError,
    );
    await fs.rm(infos[1].path, { recursive: true });
    await expect(openWorkspace(app, WORKSPACE_OPTIONS, infos[1].id)).rejects.toThrow(
      WorkspaceDataMissingError,
    );
    // deleting a workspace that is not open
    await expect(deleteWorkspace(app, infos[0].id)).rejects.toThrow(WorkspaceNotOpenError);

    expect(changes).toEqual([]);
    expect(currentWorkspace(app)).toBeNull();
  });

  it('a workspace that fails to start syncing never becomes current: opening, then openFailed', async () => {
    const { app, infos, workspaces, changes } = await setup();
    workspaces[0].sync.start.mockImplementationOnce(() => {
      throw new Error('start failed');
    });
    vi.mocked(connectWorkspace).mockResolvedValueOnce(workspaces[0] as never);

    await expect(openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id)).rejects.toThrow(
      'start failed',
    );

    expect(changes).toEqual([
      { type: 'opening', workspaceId: infos[0].id },
      { type: 'openFailed', workspaceId: infos[0].id },
    ]);
    expect(currentWorkspace(app)).toBeNull();
  });

  it('sends closed even when closing fails, as the workspace is no longer current', async () => {
    const { app, infos, workspaces, changes } = await setup();
    vi.mocked(connectWorkspace).mockResolvedValueOnce(workspaces[0] as never);
    await openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);
    workspaces[0].close.mockRejectedValueOnce(new Error('close failed'));

    await expect(closeWorkspace(app)).rejects.toThrow('close failed');

    expect(changes.at(-1)).toEqual({ type: 'closed', workspaceId: infos[0].id });
    expect(currentWorkspace(app)).toBeNull();
  });

  it('a listener that throws is logged and fails neither the call nor the other listeners', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { app, infos, workspaces, changes } = await setup(logger);
    onWorkspaceChange(app, () => {
      throw new TypeError('listener failed');
    });
    const after = vi.fn();
    onWorkspaceChange(app, after);
    vi.mocked(connectWorkspace).mockResolvedValueOnce(workspaces[0] as never);

    await expect(openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id)).resolves.toBe(workspaces[0]);
    await expect(closeWorkspace(app)).resolves.toBeUndefined();

    expect(changes.map((change) => change.type)).toEqual(['opening', 'opened', 'closed']);
    expect(after).toHaveBeenCalledTimes(3);
    expect(logger.error).toHaveBeenCalledWith('Test change listener threw error=TypeError');
    expect(workspaces[0].close).toHaveBeenCalledOnce();
  });

  it('stops sending to a listener once it unsubscribes', async () => {
    const { app, infos, workspaces } = await setup();
    const listener = vi.fn();
    const unsubscribe = onWorkspaceChange(app, listener);
    vi.mocked(connectWorkspace).mockResolvedValueOnce(workspaces[0] as never);
    await openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);

    unsubscribe();
    await closeWorkspace(app);

    // opening and opened, nothing after
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('Workspaces — overlapping transitions', () => {
  async function setup() {
    const infos = ['first', 'second'].map((name) =>
      makeInfo({
        id: `wsp_${name}` as WorkspaceId,
        name,
        path: path.join(tmpDir, name),
      }),
    );
    writeRegistry(tmpDir, infos);
    await Promise.all(infos.map((info) => fs.mkdir(info.path)));
    const workspaces = infos.map((info) => ({
      scope: { info },
      close: vi.fn(async () => {}),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    }));
    return { app: testAppScope({ rootPath: tmpDir }), infos, workspaces };
  }

  it('serializes opens and closes, including repeated closes', async () => {
    const { app, infos, workspaces } = await setup();
    const opening = deferred<OpenWorkspace>();
    vi.mocked(connectWorkspace)
      .mockReturnValueOnce(opening.promise)
      .mockResolvedValueOnce(workspaces[1] as never);
    const first = openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);
    const switching = openWorkspace(app, WORKSPACE_OPTIONS, infos[1].id);
    const closing = closeWorkspace(app);
    const closingAgain = closeWorkspace(app);
    await vi.waitFor(() => expect(connectWorkspace).toHaveBeenCalledOnce());
    expect(currentWorkspace(app)).toBeNull();
    opening.resolve(workspaces[0] as never);
    await Promise.all([first, switching, closing, closingAgain]);
    expect(workspaces[0].close).toHaveBeenCalledOnce();
    expect(workspaces[1].close).toHaveBeenCalledOnce();
    expect(currentWorkspace(app)).toBeNull();
  });

  it('finishes deletion before opening the next workspace', async () => {
    const { app, infos, workspaces } = await setup();
    vi.mocked(connectWorkspace)
      .mockResolvedValueOnce(workspaces[0] as never)
      .mockResolvedValueOnce(workspaces[1] as never);
    await openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);
    const closed = deferred<void>();
    workspaces[0].close.mockReturnValueOnce(closed.promise);
    const deleting = deleteWorkspace(app, infos[0].id);
    const switching = openWorkspace(app, WORKSPACE_OPTIONS, infos[1].id);
    await vi.waitFor(() => expect(workspaces[0].close).toHaveBeenCalledOnce());
    expect(connectWorkspace).toHaveBeenCalledOnce();
    expect(fsSync.existsSync(infos[0].path)).toBe(true);
    closed.resolve(undefined);
    await Promise.all([deleting, switching]);
    expect(fsSync.existsSync(infos[0].path)).toBe(false);
    expect(currentWorkspace(app)).toBe(workspaces[1]);
  });

  it('drains an opening workspace on shutdown even when no workspace is current yet', async () => {
    const { app, infos, workspaces } = await setup();
    const opened = deferred<OpenWorkspace>();
    vi.mocked(connectWorkspace).mockReturnValueOnce(opened.promise);
    const opening = openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id);
    await vi.waitFor(() => expect(connectWorkspace).toHaveBeenCalledOnce());
    let closed = false;
    const closing = closeWorkspace(app).then(() => {
      closed = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);
    opened.resolve(workspaces[0] as never);
    await Promise.all([opening, closing]);
    expect(workspaces[0].close).toHaveBeenCalledOnce();
    expect(currentWorkspace(app)).toBeNull();
  });

  it('cleans up a failed open and allows the next queued transition', async () => {
    const { app, infos, workspaces } = await setup();
    workspaces[0].sync.start.mockImplementationOnce(() => {
      throw new Error('start failed');
    });
    vi.mocked(connectWorkspace)
      .mockResolvedValueOnce(workspaces[0] as never)
      .mockResolvedValueOnce(workspaces[1] as never);
    const failed = expect(openWorkspace(app, WORKSPACE_OPTIONS, infos[0].id)).rejects.toThrow(
      'start failed',
    );
    const next = openWorkspace(app, WORKSPACE_OPTIONS, infos[1].id);
    await failed;
    await next;
    expect(workspaces[0].close).toHaveBeenCalledOnce();
    expect(currentWorkspace(app)).toBe(workspaces[1]);
  });
});

describe('Workspaces — openIfNoneOpen', () => {
  const fakeOf = (info: WorkspaceInfo) => ({
    scope: { info },
    close: vi.fn(),
    sync: { start: vi.fn() },
    reminders: { start: vi.fn() },
  });

  it('opens the workspace it is given while none is open', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const workspace = fakeOf(info);
    vi.mocked(connectWorkspace).mockResolvedValue(workspace as never);

    const app = testAppScope({ rootPath: tmpDir });
    await expect(openIfNoneOpen(app, WORKSPACE_OPTIONS, () => info.id)).resolves.toBe(workspace);
    expect(currentWorkspace(app)).toBe(workspace);
  });

  it('returns null, opening nothing, when it is given none', async () => {
    writeRegistry(tmpDir, []);
    const app = testAppScope({ rootPath: tmpDir });
    await expect(openIfNoneOpen(app, WORKSPACE_OPTIONS, () => null)).resolves.toBeNull();
    expect(connectWorkspace).not.toHaveBeenCalled();
  });

  it('returns the open workspace without asking for an id or reopening it', async () => {
    const open = fakeOf(makeInfo({ id: 'wsp_open' as WorkspaceId }));
    const app = testAppScope({ rootPath: tmpDir });
    await setOpenWorkspace(app, open);
    const chooseId = vi.fn(() => 'wsp_other' as WorkspaceId);

    await expect(openIfNoneOpen(app, WORKSPACE_OPTIONS, chooseId)).resolves.toBe(open);
    expect(chooseId).not.toHaveBeenCalled();
    expect(open.close).not.toHaveBeenCalled();
    expect(connectWorkspace).toHaveBeenCalledOnce();
  });

  it('opens once when called twice at once: the second finds the first one open', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const opening = deferred<unknown>();
    vi.mocked(connectWorkspace).mockReturnValue(opening.promise as never);

    const app = testAppScope({ rootPath: tmpDir });
    const first = openIfNoneOpen(app, WORKSPACE_OPTIONS, () => info.id);
    const second = openIfNoneOpen(app, WORKSPACE_OPTIONS, () => info.id);
    const workspace = fakeOf(info);
    opening.resolve(workspace);

    await expect(Promise.all([first, second])).resolves.toEqual([workspace, workspace]);
    expect(connectWorkspace).toHaveBeenCalledOnce();
  });

  it('throws what open throws', async () => {
    writeRegistry(tmpDir, []);
    const app = testAppScope({ rootPath: tmpDir });
    await expect(
      openIfNoneOpen(app, WORKSPACE_OPTIONS, () => 'wsp_gone' as WorkspaceId),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('Workspaces — one at a time', () => {
  it("sends opening only after the caller's turn, with nothing to wait for", async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    vi.mocked(connectWorkspace).mockResolvedValue({
      scope: { info },
      close: vi.fn(),
      sync: { start: vi.fn() },
      reminders: { start: vi.fn() },
    } as never);
    const app = testAppScope({ rootPath: tmpDir });
    const read = vi.spyOn(fsSync, 'readFileSync');

    const opening = openWorkspace(app, WORKSPACE_OPTIONS, info.id);
    // not even the registry has been read yet
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
    await opening;
  });

  it('logs a failed one once, by its error class only', async () => {
    writeRegistry(tmpDir, []);
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const app = testAppScope({ rootPath: tmpDir, logger });

    await expect(openWorkspace(app, WORKSPACE_OPTIONS, 'wsp_nope' as WorkspaceId)).rejects.toThrow(
      NotFoundError,
    );

    expect(logger.error.mock.calls).toEqual([['Job workspaces failed error=NotFoundError']]);
  });
});
