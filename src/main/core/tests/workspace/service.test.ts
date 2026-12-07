import { defaultWorkspaceSettings } from '@common/types';
import { deferred, WORKSPACE_OPTIONS } from '../utils';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WorkspaceId } from '@common/ids';
import type { WorkspaceInfo } from '@common/types';
import {
  InvalidInputError,
  NotFoundError,
  WorkspaceDataMissingError,
  WorkspaceNotOpenError,
  WorkspaceTrashError,
} from '../../shared/errors';
import { FakeCipher } from '../__mocks__/fake-cipher';
import { readManifest, writeManifest } from '../../workspace/manifest';

// Mock the Workspace class so WorkspaceService tests don't need SQLite
vi.mock('../../workspace/workspace', () => ({
  Workspace: {
    create: vi.fn(),
    open: vi.fn(),
  },
}));

import { WorkspaceService, type WorkspaceChange } from '../../workspace/service';
import { Workspace } from '../../workspace/workspace';

const makeInfo = (overrides: Partial<WorkspaceInfo> = {}): WorkspaceInfo => ({
  id: 'wsp_test001' as WorkspaceId,
  name: 'Test Workspace',
  color: '#000000',
  path: '/fake/workspaces/wsp_test001',
  createdAt: Date.now(),
  lastOpenedAt: null,
  lastPage: null,
  settings: defaultWorkspaceSettings(),
  folderMissing: false,
  ...overrides,
});

// an IntegrationService with these integrations, recording each disconnect in `calls`
const fakeIntegrations = (ids: string[], calls: string[] = []) => ({
  list: vi.fn(() => ids.map((id) => ({ id }))),
  disconnect: vi.fn(async (id: string) => calls.push(`disconnect ${id}`)),
});

// a registry from before manifests, with each workspace's details in its entry (the last page was
// never kept there)
const makeRegistry = (infos: Omit<WorkspaceInfo, 'lastPage'>[]) =>
  Object.fromEntries(
    infos.map((info) => [
      info.id,
      Object.fromEntries(
        Object.entries(info).filter(
          ([key]) => key !== 'lastPage' && key !== 'settings' && key !== 'folderMissing',
        ),
      ),
    ]),
  ) as Record<WorkspaceId, Omit<WorkspaceInfo, 'lastPage'>>;

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-wssvc-'));
  vi.resetAllMocks();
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

// Establish state through the public lifecycle API rather than mutating currentWorkspace.
async function setOpenWorkspace(service: WorkspaceService, workspace: { info: WorkspaceInfo }) {
  const info = service.listAll().items.find((item) => item.id === workspace.info.id) ?? {
    ...workspace.info,
    path: path.join(tmpDir, 'fixtures', workspace.info.id),
  };
  await fs.mkdir(info.path, { recursive: true });
  const registry = makeRegistry(service.listAll().items);
  registry[info.id] ??= info;
  writeRegistry(tmpDir, Object.values(registry));
  if (!('sync' in workspace))
    Object.assign(workspace, { sync: { start: vi.fn() }, startIndexes: vi.fn() });
  vi.mocked(Workspace.open).mockResolvedValueOnce(workspace as never);
  await service.open(info.id);
}

describe('WorkspaceService — registry reads', () => {
  it('listAll() returns empty array when workspaces.json is absent', () => {
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(service.listAll().items).toEqual([]);
  });

  it('listAll() returns all workspace infos', () => {
    const infos = [makeInfo(), makeInfo({ id: 'wsp_test002' as WorkspaceId, name: 'Second' })];
    writeRegistry(tmpDir, infos);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(service.listAll().items).toHaveLength(2);
  });

  it('getById() returns matching workspace info', () => {
    const info = makeInfo();
    writeRegistry(tmpDir, [info]);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(service.getById(info.id)).toMatchObject({ id: info.id, name: info.name });
  });

  it('getById() throws NotFoundError for unknown id', () => {
    writeRegistry(tmpDir, [makeInfo()]);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(() => service.getById('wsp_unknown' as WorkspaceId)).toThrow(NotFoundError);
  });

  it('getByName() returns matching workspace info', () => {
    const info = makeInfo({ name: 'Unique Name' });
    writeRegistry(tmpDir, [info]);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(service.getByName('Unique Name')).toMatchObject({ id: info.id });
  });

  it('getByName() returns null for unknown name', () => {
    writeRegistry(tmpDir, [makeInfo()]);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(service.getByName('Unknown')).toBeNull();
  });

  it('says which workspaces have lost their folder', async () => {
    const here = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    const gone = makeInfo({
      id: 'wsp_gone' as WorkspaceId,
      name: 'Gone',
      path: path.join(tmpDir, 'workspaces', 'wsp_gone'),
    });
    await fs.mkdir(here.path, { recursive: true });
    writeRegistry(tmpDir, [here, gone]);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);

    expect(service.getById(here.id).folderMissing).toBe(false);
    // listed by the registry's copy of its name
    expect(service.getById(gone.id)).toMatchObject({ name: 'Gone', folderMissing: true });
    expect(Object.fromEntries(service.listAll().items.map((w) => [w.id, w.folderMissing]))).toEqual(
      { [here.id]: false, [gone.id]: true },
    );
  });

  it('getByName() is case-sensitive', () => {
    const info = makeInfo({ name: 'MyWorkspace' });
    writeRegistry(tmpDir, [info]);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(service.getByName('myworkspace')).toBeNull();
    expect(service.getByName('MYWORKSPACE')).toBeNull();
    expect(service.getByName('MyWorkspace')).not.toBeNull();
  });
});

describe('WorkspaceService — create', () => {
  it('adds a new entry to workspaces.json', async () => {
    writeRegistry(tmpDir, []);
    const workspacesDir = path.join(tmpDir, 'workspaces');
    await fs.mkdir(workspacesDir);

    const fakeWorkspace = {
      info: makeInfo(),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.create).mockResolvedValue(fakeWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.create({ name: 'New WS', color: '#ff0000' });

    expect(service.listAll().items).toHaveLength(1);
    expect(service.listAll().items[0].name).toBe('New WS');
  });

  it('persists the workspace color', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    const fakeWorkspace = {
      info: makeInfo(),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.create).mockResolvedValue(fakeWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.create({ name: 'Coloured', color: '#aabbcc' });

    expect(service.listAll().items[0].color).toBe('#aabbcc');
  });

  it('creates unique ids for multiple workspaces', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    vi.mocked(Workspace.create).mockResolvedValue({
      info: makeInfo(),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    } as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.create({ name: 'WS 1', color: '#000000' });
    await service.create({ name: 'WS 2', color: '#000000' });

    const all = service.listAll().items;
    expect(all).toHaveLength(2);
    expect(all[0].id).not.toBe(all[1].id);
  });

  it('sends created once the workspace is registered, and nothing when creating fails', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));
    vi.mocked(Workspace.create)
      .mockResolvedValueOnce({ info: makeInfo(), close: vi.fn() } as never)
      .mockRejectedValueOnce(new Error('migration failed'));
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const sent: { type: string; registered: boolean }[] = [];
    service.onChange((change) =>
      sent.push({
        type: change.type,
        registered: change.type === 'created' && service.listAll().items.length === 1,
      }),
    );

    const created = await service.create({ name: 'New WS', color: '#ff0000' });
    await expect(service.create({ name: 'Broken', color: '#ff0000' })).rejects.toThrow();

    expect(sent).toEqual([{ type: 'created', registered: true }]);
    expect(created.name).toBe('New WS');
  });

  it('calls Workspace.create with the generated workspace info', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    const fakeWorkspace = {
      info: makeInfo(),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.create).mockResolvedValue(fakeWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.create({ name: 'Check Args', color: '#000' });

    expect(Workspace.create).toHaveBeenCalledOnce();
    const calledInfo = vi.mocked(Workspace.create).mock.calls[0][0];
    expect(calledInfo.name).toBe('Check Args');
    expect(calledInfo.id).toMatch(/^wsp_/);
  });

  it('sets createdAt to a recent timestamp', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    const before = Date.now();
    vi.mocked(Workspace.create).mockResolvedValue({
      info: makeInfo(),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    } as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.create({ name: 'Timestamp', color: '#000000' });
    const after = Date.now();

    const created = service.listAll().items[0];
    expect(created.createdAt).toBeGreaterThanOrEqual(before);
    expect(created.createdAt).toBeLessThanOrEqual(after);
  });

  it('new workspace has lastOpenedAt as null', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));

    vi.mocked(Workspace.create).mockResolvedValue({
      info: makeInfo(),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    } as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.create({ name: 'New', color: '#000000' });

    expect(service.listAll().items[0].lastOpenedAt).toBeNull();
  });
});

describe('WorkspaceService — update', () => {
  // two workspaces in the registry, and a service recording every change it sends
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
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const changes: WorkspaceChange[] = [];
    service.onChange((change) => changes.push(change));
    return { service, infos, changes };
  }

  const readRegistryFile = (file = 'workspaces.json') =>
    JSON.parse(fsSync.readFileSync(path.join(tmpDir, file), 'utf8'));

  it('renames a workspace, trimming the name, and keeps its colour', async () => {
    const { service, infos } = setup();

    const updated = await service.update(infos[0].id, { name: '  Side projects ' });

    expect(updated).toEqual({ ...infos[0], name: 'Side projects' });
    expect(service.getById(infos[0].id)).toEqual(updated);
    expect(service.getById(infos[1].id)).toEqual(infos[1]);
  });

  it('recolours a workspace and keeps its name', async () => {
    const { service, infos } = setup();

    const updated = await service.update(infos[0].id, { color: '#00bc7d' });

    expect(updated).toEqual({ ...infos[0], color: '#00bc7d' });
    expect(service.getById(infos[0].id)).toEqual(updated);
  });

  it('changes both at once', async () => {
    const { service, infos } = setup();
    const updated = await service.update(infos[1].id, { name: 'Work', color: '#615fff' });
    expect(service.getById(infos[1].id)).toEqual({ ...infos[1], name: 'Work', color: '#615fff' });
    expect(updated).toEqual(service.getById(infos[1].id));
  });

  it("updates the registry's display copy with the folder's manifest", async () => {
    const { service, infos } = setup();

    await service.update(infos[0].id, { name: 'Renamed', color: '#f6339a' });

    const expected = {
      ...makeRegistry([infos[1]]),
      [infos[0].id]: {
        id: infos[0].id,
        path: infos[0].path,
        lastOpenedAt: null,
        name: 'Renamed',
        color: '#f6339a',
        createdAt: infos[0].createdAt,
      },
    };
    expect(readRegistryFile()).toEqual(expected);
    expect(readRegistryFile('workspaces.json.bak')).toEqual(expected);
    expect(service.getById(infos[0].id)).toMatchObject({ name: 'Renamed', color: '#f6339a' });
  });

  it("rewrites the folder's manifest, so a copy carries the new name and colour", async () => {
    const { service, infos } = setup();

    await service.update(infos[0].id, { name: 'Renamed' });
    expect(readManifest(infos[0].path)).toEqual({
      id: infos[0].id,
      name: 'Renamed',
      color: infos[0].color,
      createdAt: infos[0].createdAt,
      lastPage: null,
      settings: defaultWorkspaceSettings(),
    });

    await service.update(infos[0].id, { color: '#00bc7d' });
    expect(readManifest(infos[0].path)).toMatchObject({ name: 'Renamed', color: '#00bc7d' });
    // the other workspace's folder is left alone
    expect(readManifest(infos[1].path)).toBeNull();
  });

  it('throws WorkspaceDataMissingError when the folder is gone, changing and sending nothing', async () => {
    const { service, infos, changes } = setup();
    await fs.rm(infos[0].path, { recursive: true });
    const before = readRegistryFile();

    await expect(service.update(infos[0].id, { name: 'Renamed' })).rejects.toBeInstanceOf(
      WorkspaceDataMissingError,
    );

    expect(readRegistryFile()).toEqual(before);
    expect(service.getById(infos[0].id).name).toBe('First');
    // and the folder is not brought back empty
    expect(fsSync.existsSync(infos[0].path)).toBe(false);
    expect(changes).toEqual([]);
  });

  it('sends updated with the new info once it is written', async () => {
    const { service, infos, changes } = setup();
    let registeredWhenSent: WorkspaceInfo | undefined;
    service.onChange(() => (registeredWhenSent = service.getById(infos[0].id)));

    const updated = await service.update(infos[0].id, { name: 'Renamed' });

    expect(changes).toEqual([{ type: 'updated', workspace: updated }]);
    expect(registeredWhenSent).toEqual(updated);
  });

  it('updates the open workspace’s info when it is the one changed', async () => {
    const { service, infos } = setup();
    const open = { info: { ...infos[0] }, sync: { start: vi.fn() }, startIndexes: vi.fn() };
    await setOpenWorkspace(service, open);

    await service.update(infos[0].id, { name: 'Renamed', color: '#fe9a00' });

    expect(service.currentWorkspace).toBe(open);
    expect(open.info).toMatchObject({ id: infos[0].id, name: 'Renamed', color: '#fe9a00' });
  });

  it('leaves the open workspace’s info alone when another one is changed', async () => {
    const { service, infos } = setup();
    const open = { info: { ...infos[0] }, sync: { start: vi.fn() }, startIndexes: vi.fn() };
    await setOpenWorkspace(service, open);

    await service.update(infos[1].id, { name: 'Other' });

    expect(open.info).toMatchObject({ name: 'First', color: '#fb2c36' });
  });

  it('writes and sends nothing when no value changes', async () => {
    const { service, infos, changes } = setup();
    // an old mtime, which a write would replace
    fsSync.utimesSync(path.join(tmpDir, 'workspaces.json'), 0, 0);

    expect(await service.update(infos[0].id, { name: ' First ', color: '#fb2c36' })).toEqual(
      infos[0],
    );
    expect(await service.update(infos[0].id, {})).toEqual(infos[0]);

    expect(changes).toEqual([]);
    expect(fsSync.statSync(path.join(tmpDir, 'workspaces.json')).mtimeMs).toBe(0);
    expect(fsSync.existsSync(path.join(tmpDir, 'workspaces.json.bak'))).toBe(false);
  });

  it.each([
    ['an empty name', { name: '' }],
    ['a blank name', { name: '   ' }],
    ['a colour that is not #rrggbb', { color: 'red' }],
    ['a short hex colour', { color: '#fff' }],
    ['a colour with alpha', { color: '#fb2c36ff' }],
  ])('refuses %s, changing nothing', async (_label, options) => {
    const { service, infos, changes } = setup();
    const registry = readRegistryFile();

    await expect(service.update(infos[0].id, options)).rejects.toBeInstanceOf(InvalidInputError);

    expect(readRegistryFile()).toEqual(registry);
    expect(changes).toEqual([]);
  });

  it('refuses an invalid value even when the other one is valid', async () => {
    const { service, infos } = setup();
    await expect(
      service.update(infos[0].id, { name: 'Fine', color: 'nope' }),
    ).rejects.toBeInstanceOf(InvalidInputError);
    expect(service.getById(infos[0].id)).toEqual(infos[0]);
  });

  it('throws NotFoundError for an unknown id, changing nothing', async () => {
    const { service, changes } = setup();
    const registry = readRegistryFile();

    await expect(
      service.update('wsp_missing' as WorkspaceId, { name: 'Ghost' }),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(readRegistryFile()).toEqual(registry);
    expect(changes).toEqual([]);
  });

  it('waits for a running transition, so it never writes over the registry mid-open', async () => {
    const { service, infos } = setup();
    const opening = deferred<unknown>();
    vi.mocked(Workspace.open).mockReturnValueOnce(opening.promise as never);

    const open = service.open(infos[0].id);
    const update = service.update(infos[0].id, { name: 'Renamed' });
    opening.resolve({ info: { ...infos[0] }, sync: { start: vi.fn() }, startIndexes: vi.fn() });
    await Promise.all([open, update]);

    // open's lastOpenedAt write and the rename both landed
    const saved = service.getById(infos[0].id);
    expect(saved.name).toBe('Renamed');
    expect(saved.lastOpenedAt).not.toBeNull();
    expect(service.currentWorkspace?.info.name).toBe('Renamed');
  });
});

describe('WorkspaceService — setSetting', () => {
  function setup() {
    const info = makeInfo({
      id: 'wsp_a' as WorkspaceId,
      path: path.join(tmpDir, 'workspaces', 'wsp_a'),
    });
    writeRegistry(tmpDir, [info]);
    fsSync.mkdirSync(info.path, { recursive: true });
    writeManifest(info.path, info);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const changes: WorkspaceChange[] = [];
    service.onChange((change) => changes.push(change));
    return { service, info, changes };
  }
  const manifestFile = (folder: string) => path.join(folder, 'workspace.json');

  it("keeps one value in the folder's manifest, and sends updated", () => {
    const { service, info, changes } = setup();
    expect(service.getById(info.id).settings).toEqual({ calendar: { showTasks: true } });
    const updated = service.setSetting(info.id, 'calendar.showTasks', false);
    expect(updated.settings).toEqual({ calendar: { showTasks: false } });
    expect(readManifest(info.path)).toMatchObject({
      name: info.name,
      settings: { calendar: { showTasks: false } },
    });
    expect(service.getById(info.id).settings.calendar.showTasks).toBe(false);
    expect(changes).toEqual([{ type: 'updated', workspace: updated }]);
  });

  it('writes a group whole, and nothing when the value is unchanged', () => {
    const { service, info, changes } = setup();
    service.setSetting(info.id, 'calendar', { showTasks: false });
    expect(service.getById(info.id).settings.calendar.showTasks).toBe(false);
    const before = fsSync.statSync(manifestFile(info.path)).mtimeMs;
    service.setSetting(info.id, 'calendar.showTasks', false);
    expect(fsSync.statSync(manifestFile(info.path)).mtimeMs).toBe(before);
    expect(changes).toHaveLength(1);
  });

  it('keeps the settings through a rename and a saved page', async () => {
    const { service, info } = setup();
    service.setSetting(info.id, 'calendar.showTasks', false);
    await service.update(info.id, { name: 'Renamed' });
    service.setLastPage(info.id, '/app/wsp_a/notes');
    expect(service.getById(info.id)).toMatchObject({
      name: 'Renamed',
      lastPage: '/app/wsp_a/notes',
      settings: { calendar: { showTasks: false } },
    });
  });

  it('reads a manifest without settings, or with a wrong one, as the defaults, keeping its name', () => {
    const { service, info } = setup();
    const file = manifestFile(info.path);
    const manifest = JSON.parse(fsSync.readFileSync(file, 'utf8')) as Record<string, unknown>;
    // written before it had settings
    delete manifest.settings;
    fsSync.writeFileSync(file, JSON.stringify(manifest));
    expect(service.getById(info.id)).toMatchObject({
      name: info.name,
      settings: { calendar: { showTasks: true } },
    });
    // a group without a value added since, and a wrong value
    fsSync.writeFileSync(file, JSON.stringify({ ...manifest, settings: { calendar: {} } }));
    expect(service.getById(info.id).settings).toEqual({ calendar: { showTasks: true } });
    fsSync.writeFileSync(
      file,
      JSON.stringify({ ...manifest, settings: { calendar: { showTasks: 'yes' } } }),
    );
    expect(service.getById(info.id)).toMatchObject({
      name: info.name,
      settings: { calendar: { showTasks: true } },
    });
  });

  it('refuses a wrong value, an unknown workspace and a missing folder', () => {
    const { service, info } = setup();
    expect(() => service.setSetting(info.id, 'calendar.showTasks', 'yes' as never)).toThrow(
      InvalidInputError,
    );
    expect(() =>
      service.setSetting('wsp_nope' as WorkspaceId, 'calendar.showTasks', false),
    ).toThrow(NotFoundError);
    fsSync.rmSync(info.path, { recursive: true });
    expect(() => service.setSetting(info.id, 'calendar.showTasks', false)).toThrow(
      WorkspaceDataMissingError,
    );
  });
});

describe('WorkspaceService — setLastPage', () => {
  function setup() {
    const infos = [
      makeInfo({ id: 'wsp_a' as WorkspaceId, path: path.join(tmpDir, 'workspaces', 'wsp_a') }),
    ];
    writeRegistry(tmpDir, infos);
    for (const info of infos) {
      fsSync.mkdirSync(info.path, { recursive: true });
      writeManifest(info.path, info);
    }
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const changes: WorkspaceChange[] = [];
    service.onChange((change) => changes.push(change));
    return { service, info: infos[0], changes };
  }

  it("keeps the page in the folder's manifest, sending no change", () => {
    const { service, info, changes } = setup();
    service.setLastPage(info.id, '/app/wsp_a/projects?view=card');
    expect(readManifest(info.path)).toMatchObject({
      name: info.name,
      lastPage: '/app/wsp_a/projects?view=card',
    });
    expect(service.getById(info.id).lastPage).toBe('/app/wsp_a/projects?view=card');
    expect(changes).toEqual([]);
  });

  it('keeps the page through a rename', async () => {
    const { service, info } = setup();
    service.setLastPage(info.id, '/app/wsp_a/notes');
    await service.update(info.id, { name: 'Renamed' });
    expect(service.getById(info.id)).toMatchObject({
      name: 'Renamed',
      lastPage: '/app/wsp_a/notes',
    });
  });

  it("refuses a page outside the app, another workspace's page, an unknown workspace and a missing folder", () => {
    const { service, info } = setup();
    expect(() => service.setLastPage(info.id, '/onboarding')).toThrow(InvalidInputError);
    expect(() => service.setLastPage(info.id, '/app/tasks')).toThrow(InvalidInputError);
    expect(() => service.setLastPage(info.id, '/app/wsp_b/tasks')).toThrow(InvalidInputError);
    expect(() => service.setLastPage('wsp_nope' as WorkspaceId, '/app/wsp_nope')).toThrow(
      NotFoundError,
    );
    fsSync.rmSync(info.path, { recursive: true });
    expect(() => service.setLastPage(info.id, '/app/wsp_a')).toThrow(WorkspaceDataMissingError);
  });
});

describe('WorkspaceService — delete', () => {
  // a service whose open workspace is `info`, as WorkspaceService.open leaves it
  async function openService(info: WorkspaceInfo, integrations = fakeIntegrations([])) {
    const workspace = { info, close: vi.fn(), integrations };
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await setOpenWorkspace(service, workspace);
    return { service, workspace };
  }

  it('removes the workspace from the registry', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const { service } = await openService(info);
    await service.delete(info.id);

    expect(service.listAll().items).toHaveLength(0);
  });

  it('removes the workspace directory from the filesystem', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const { service } = await openService(info);
    await service.delete(info.id);

    await expect(fs.stat(info.path)).rejects.toThrow();
  });

  it('throws when no matching workspace exists in registry', async () => {
    writeRegistry(tmpDir, []);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await expect(service.delete('wsp_missing' as WorkspaceId)).rejects.toThrow(NotFoundError);
  });

  it('throws WorkspaceDataMissingError when the workspace directory is gone', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);

    const { service } = await openService(info);
    await fs.rm(info.path, { recursive: true });
    await expect(service.delete(info.id)).rejects.toMatchObject({
      code: 'workspace_data_missing',
      workspaceId: info.id,
    });
    expect(service.listAll().items).toHaveLength(1);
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
    await expect(new WorkspaceService(tmpDir, WORKSPACE_OPTIONS).delete(info.id)).rejects.toThrow(
      WorkspaceNotOpenError,
    );
    const { service, workspace } = await openService(other);
    await expect(service.delete(info.id)).rejects.toThrow(WorkspaceNotOpenError);

    expect(Workspace.open).toHaveBeenCalledOnce();
    expect(workspace.integrations.disconnect).not.toHaveBeenCalled();
    expect(workspace.close).not.toHaveBeenCalled();
    expect(service.currentWorkspace).toBe(workspace);
    expect(service.listAll().items).toHaveLength(2);
    await expect(fs.stat(info.path)).resolves.toBeDefined();
  });

  it('throws when the workspace directory does not exist on disk, before disconnecting', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_missing_dir') });
    writeRegistry(tmpDir, [info]);
    // Do NOT create the directory

    const { service, workspace } = await openService(info, fakeIntegrations(['int_a']));
    await fs.rm(info.path, { recursive: true });
    await expect(service.delete(info.id)).rejects.toThrow(/directory not found/i);
    expect(workspace.integrations.disconnect).not.toHaveBeenCalled();
  });

  it('closes the workspace before deleting it', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const { service, workspace } = await openService(info);
    await service.delete(info.id);

    expect(workspace.close).toHaveBeenCalled();
    expect(service.currentWorkspace).toBeNull();
  });

  it('disconnects its integrations, keeping copies, before closing it', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const calls: string[] = [];
    const { service, workspace } = await openService(
      info,
      fakeIntegrations(['int_a', 'int_b'], calls),
    );
    workspace.close.mockImplementation(() => calls.push('close'));

    await service.delete(info.id);

    expect(calls).toEqual(['disconnect int_a', 'disconnect int_b', 'close']);
    expect(workspace.integrations.disconnect).toHaveBeenCalledWith('int_a', {
      keepLocalCopies: true,
    });
  });

  it('deletes the workspace when an integration fails to disconnect', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const integrations = fakeIntegrations(['int_a', 'int_b']);
    integrations.disconnect.mockRejectedValueOnce(new Error('database is locked'));

    const { service } = await openService(info, integrations);
    await service.delete(info.id);

    expect(integrations.disconnect).toHaveBeenCalledTimes(2);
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

    const { service } = await openService(a);
    await service.delete(a.id);

    const remaining = service.listAll().items;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('wsp_bbb');
    await expect(fs.stat(b.path)).resolves.toBeDefined();
  });
});

describe('WorkspaceService — delete to the trash', () => {
  // A trash that records what it was given and when, and keeps the folder at `trashed`: what is
  // in it once the move is done
  function fakeTrash(calls: string[], fail: Error | null = null) {
    const trashed = path.join(tmpDir, 'trash');
    const trash = vi.fn(async (folder: string) => {
      calls.push(`trash ${path.basename(folder)}`);
      if (fail) throw fail;
      await fs.mkdir(trashed, { recursive: true });
      await fs.rename(folder, path.join(trashed, path.basename(folder)));
    });
    return { trash, trashed };
  }

  async function openWith(
    trash: (folder: string) => Promise<void>,
    calls: string[],
    overrides: Partial<WorkspaceInfo> = {},
  ) {
    const info = makeInfo({
      name: 'Work',
      path: path.join(tmpDir, 'workspaces', 'wsp_test001'),
      ...overrides,
    });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(path.join(info.path, 'notes'), { recursive: true });
    await fs.writeFile(path.join(info.path, 'notes', 'a.md'), 'A note');
    const workspace = {
      info,
      close: vi.fn(async () => calls.push('close')),
      integrations: fakeIntegrations(['int_a'], calls),
    };
    const service = new WorkspaceService(tmpDir, { ...WORKSPACE_OPTIONS, trash });
    await setOpenWorkspace(service, workspace);
    return { service, info, workspace };
  }

  it('revokes, closes, then trashes the folder under the workspace’s name, then drops the entry', async () => {
    const calls: string[] = [];
    const { trash, trashed } = fakeTrash(calls);
    const { service, info } = await openWith(trash, calls);
    const changes: WorkspaceChange[] = [];
    service.onChange((change) => changes.push(change));

    await service.delete(info.id);

    expect(calls).toEqual(['disconnect int_a', 'close', 'trash Work (DevBrain workspace)']);
    expect(
      await fs.readFile(path.join(trashed, 'Work (DevBrain workspace)', 'notes', 'a.md'), 'utf8'),
    ).toBe('A note');
    await expect(fs.stat(info.path)).rejects.toThrow();
    expect(service.listAll().items).toEqual([]);
    expect(changes.at(-1)).toEqual({ type: 'removed', workspaceId: info.id });
  });

  it('leaves the folder whole and the workspace listed, closed, when the trash fails', async () => {
    const calls: string[] = [];
    const { trash } = fakeTrash(calls, new Error('Failed to move item to trash'));
    const { service, info } = await openWith(trash, calls);
    const changes: WorkspaceChange[] = [];
    service.onChange((change) => changes.push(change));

    const failure = service.delete(info.id);

    await expect(failure).rejects.toBeInstanceOf(WorkspaceTrashError);
    await expect(failure).rejects.toMatchObject({
      code: 'workspace_trash_failed',
      workspaceId: info.id,
    });
    // put back under its own name
    expect(await fs.readFile(path.join(info.path, 'notes', 'a.md'), 'utf8')).toBe('A note');
    expect(await fs.readdir(path.dirname(info.path))).toEqual([path.basename(info.path)]);
    expect(service.getById(info.id).path).toBe(info.path);
    expect(service.currentWorkspace).toBeNull();
    expect(changes.map((c) => c.type)).toEqual(['closed']);
  });

  it('deletes permanently once asked, without disconnecting again', async () => {
    const calls: string[] = [];
    const { trash } = fakeTrash(calls, new Error('No trash on this drive'));
    const { service, info, workspace } = await openWith(trash, calls);
    await expect(service.delete(info.id)).rejects.toBeInstanceOf(WorkspaceTrashError);
    calls.length = 0;

    await service.delete(info.id, { permanently: true });

    expect(calls).toEqual([]);
    expect(workspace.integrations.disconnect).toHaveBeenCalledTimes(1);
    await expect(fs.stat(info.path)).rejects.toThrow();
    expect(service.listAll().items).toEqual([]);
  });

  it('trashes the folder as it is when the rename fails', async () => {
    const calls: string[] = [];
    const { trash } = fakeTrash(calls);
    const { service, info } = await openWith(trash, calls);
    const rename = vi
      .spyOn(fs, 'rename')
      .mockRejectedValueOnce(Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' }));

    await service.delete(info.id);

    expect(calls.at(-1)).toBe('trash wsp_test001');
    expect(service.listAll().items).toEqual([]);
    rename.mockRestore();
  });

  it('takes a free name when the workspace’s is taken, and makes the name safe for a folder', async () => {
    const calls: string[] = [];
    const { trash } = fakeTrash(calls);
    const { service, info } = await openWith(trash, calls, { name: 'a/b: c? ' });
    await fs.mkdir(path.join(path.dirname(info.path), 'a-b- c- (DevBrain workspace)'));

    await service.delete(info.id);

    expect(calls.at(-1)).toBe('trash a-b- c- 2 (DevBrain workspace)');
  });

  it('refuses without a trash, never deleting on its own', async () => {
    const calls: string[] = [];
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const service = new WorkspaceService(tmpDir, {
      ...WORKSPACE_OPTIONS,
      trash: undefined,
    });
    await setOpenWorkspace(service, {
      info,
      close: vi.fn(async () => calls.push('close')),
      integrations: fakeIntegrations([]),
    } as never);

    await expect(service.delete(info.id)).rejects.toBeInstanceOf(WorkspaceTrashError);
    await expect(fs.stat(info.path)).resolves.toBeDefined();
  });

  it('still refuses a workspace that is not open unless deleting permanently', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);

    await expect(service.delete(info.id)).rejects.toBeInstanceOf(WorkspaceNotOpenError);
    await service.delete(info.id, { permanently: true });
    await expect(fs.stat(info.path)).rejects.toThrow();
  });
});

describe('WorkspaceService — open', () => {
  it('throws when workspace id is not in registry', async () => {
    writeRegistry(tmpDir, []);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await expect(service.open('wsp_unknown' as WorkspaceId)).rejects.toThrow(NotFoundError);
  });

  it('throws when workspace directory does not exist', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_missing') });
    writeRegistry(tmpDir, [info]);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await expect(service.open(info.id)).rejects.toThrow(WorkspaceDataMissingError);
    await expect(service.open(info.id)).rejects.toMatchObject({
      code: 'workspace_data_missing',
      workspaceId: info.id,
    });
  });

  it('sets currentWorkspace after a successful open', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const fakeWorkspace = {
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.open).mockResolvedValue(fakeWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.open(info.id);

    expect(service.currentWorkspace).toBe(fakeWorkspace);
  });

  it('updates lastOpenedAt in the registry', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const fakeWorkspace = {
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.open).mockResolvedValue(fakeWorkspace as never);

    const before = Date.now();
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.open(info.id);
    const after = Date.now();

    const updated = service.getById(info.id);
    expect(updated.lastOpenedAt).toBeTypeOf('number');
    expect(updated.lastOpenedAt).toBeGreaterThanOrEqual(before);
    expect(updated.lastOpenedAt).toBeLessThanOrEqual(after);
  });

  it('returns the opened workspace', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const fakeWorkspace = {
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.open).mockResolvedValue(fakeWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const result = await service.open(info.id);

    expect(result).toBe(fakeWorkspace);
  });

  it('calls Workspace.open (not Workspace.create)', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    vi.mocked(Workspace.open).mockResolvedValue({
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    } as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.open(info.id);

    expect(Workspace.open).toHaveBeenCalledOnce();
    expect(Workspace.create).not.toHaveBeenCalled();
  });
});

describe('WorkspaceService — sync', () => {
  it('open starts syncing the opened workspace, and building its indexes if they never were', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const fakeWorkspace = {
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.open).mockResolvedValue(fakeWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await service.open(info.id);

    expect(fakeWorkspace.sync.start).toHaveBeenCalledOnce();
    expect(fakeWorkspace.startIndexes).toHaveBeenCalledOnce();
  });

  it('create leaves the workspace closed and not current: only an opened one is', async () => {
    const created = {
      info: makeInfo(),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.create).mockResolvedValue(created as never);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const types: string[] = [];
    service.onChange((change) => types.push(change.type));

    const info = await service.create({ name: 'New', color: '#000000' });

    expect(created.sync.start).not.toHaveBeenCalled();
    expect(created.close).toHaveBeenCalledOnce();
    expect(service.currentWorkspace).toBeNull();
    // it never became current, so neither opened nor closed is sent, only that it was registered
    expect(types).toEqual(['created']);
    expect(info).toEqual(service.getById(info.id));
  });

  it('open waits for the current workspace to close before opening the next', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    let finishClose!: () => void;
    const prevWorkspace = {
      info: makeInfo({ id: 'wsp_prev' as WorkspaceId }),
      close: vi.fn(() => new Promise<void>((resolve) => (finishClose = resolve))),
    };
    const nextWorkspace = {
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.open).mockResolvedValue(nextWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await setOpenWorkspace(service, prevWorkspace);

    const switching = service.open(info.id);
    await vi.waitFor(() => expect(prevWorkspace.close).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    expect(Workspace.open).toHaveBeenCalledOnce();

    finishClose();
    await expect(switching).resolves.toBe(nextWorkspace);
    expect(nextWorkspace.sync.start).toHaveBeenCalledOnce();
  });

  it('opening another workspace closes the current one first', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const prevWorkspace = { info: makeInfo({ id: 'wsp_prev' as WorkspaceId }), close: vi.fn() };
    vi.mocked(Workspace.open).mockResolvedValue({
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    } as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await setOpenWorkspace(service, prevWorkspace);
    await service.open(info.id);

    expect(prevWorkspace.close).toHaveBeenCalledOnce();
  });

  it('delete waits for the current workspace to close before removing its directory', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    let finishClose!: () => void;
    const current = {
      info,
      close: vi.fn(() => new Promise<void>((resolve) => (finishClose = resolve))),
      integrations: fakeIntegrations([]),
    };
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await setOpenWorkspace(service, current);

    const deleting = service.delete(info.id);
    await vi.waitFor(() => expect(current.close).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    expect(fsSync.existsSync(info.path)).toBe(true);

    finishClose();
    await deleting;
    expect(fsSync.existsSync(info.path)).toBe(false);
  });
});

describe('WorkspaceService — opening while another is open', () => {
  it('closes current workspace before opening new one', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const prevWorkspace = {
      info: makeInfo({ id: 'wsp_prev' as WorkspaceId }),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    const nextWorkspace = {
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.open).mockResolvedValue(nextWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await setOpenWorkspace(service, prevWorkspace);

    await service.open(info.id);

    expect(prevWorkspace.close).toHaveBeenCalled();
    expect(service.currentWorkspace).toBe(nextWorkspace);
  });

  it('returns the newly opened workspace', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const nextWorkspace = {
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.open).mockResolvedValue(nextWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const result = await service.open(info.id);

    expect(result).toBe(nextWorkspace);
  });

  it('works when there is no current workspace (does not close anything)', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });

    const nextWorkspace = {
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    };
    vi.mocked(Workspace.open).mockResolvedValue(nextWorkspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(service.currentWorkspace).toBeNull();

    await expect(service.open(info.id)).resolves.toBe(nextWorkspace);
  });

  it('throws when the target workspace does not exist', async () => {
    writeRegistry(tmpDir, []);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await expect(service.open('wsp_nope' as WorkspaceId)).rejects.toThrow();
  });
});

describe('WorkspaceService — workspace options', () => {
  const options = { ...WORKSPACE_OPTIONS, cipher: new FakeCipher(), fetch: vi.fn() };

  it('passes its options to every workspace it creates', async () => {
    writeRegistry(tmpDir, []);
    await fs.mkdir(path.join(tmpDir, 'workspaces'));
    vi.mocked(Workspace.create).mockResolvedValue({
      info: makeInfo(),
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    } as never);

    await new WorkspaceService(tmpDir, options).create({ name: 'WS', color: '#000000' });

    expect(vi.mocked(Workspace.create).mock.calls[0][1]).toBe(options);
  });

  it('passes its options to every workspace it opens', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    vi.mocked(Workspace.open).mockResolvedValue({
      info,
      close: vi.fn(),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
    } as never);

    await new WorkspaceService(tmpDir, options).open(info.id);

    expect(vi.mocked(Workspace.open)).toHaveBeenCalledWith(info, options);
  });
});

describe('WorkspaceService — cursor pagination', () => {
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
    const page = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS).listAll();
    expect(page.items).toHaveLength(5);
    expect(page.nextCursor).toBeNull();
  });

  it('pages through every workspace exactly once', () => {
    writeRegistry(tmpDir, infos);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const ids: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = service.listAll({ limit: 2, cursor });
      ids.push(...page.items.map((w) => w.id));
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(ids).toEqual(infos.map((w) => w.id));
  });

  it('rejects invalid limit and garbage cursor', () => {
    writeRegistry(tmpDir, infos);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    expect(() => service.listAll({ limit: 0 })).toThrow(RangeError);
    expect(() => service.listAll({ cursor: 'bad' })).toThrow();
  });
});

describe('WorkspaceService — onChange', () => {
  // two workspaces in the registry, with directories, and a service recording every change
  async function setup(options = WORKSPACE_OPTIONS) {
    const infos = ['first', 'second'].map((name) =>
      makeInfo({ id: `wsp_${name}` as WorkspaceId, name, path: path.join(tmpDir, name) }),
    );
    writeRegistry(tmpDir, infos);
    await Promise.all(infos.map((info) => fs.mkdir(info.path)));
    // what happened, in order: lifecycle calls on the workspaces and the changes sent
    const log: string[] = [];
    const workspaces = infos.map((info) => ({
      info,
      close: vi.fn(async () => log.push(`close ${info.id}`)),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
      integrations: fakeIntegrations([]),
    }));
    const service = new WorkspaceService(tmpDir, options);
    const changes: WorkspaceChange[] = [];
    service.onChange((change) => {
      changes.push(change);
      if (change.type === 'opening') log.push(`opening ${change.workspaceId}`);
      if (change.type === 'opened') log.push(`opened ${change.workspace.info.id}`);
      if (change.type === 'openFailed') log.push(`openFailed ${change.workspaceId}`);
      if (change.type === 'closed') log.push(`closed ${change.workspaceId}`);
    });
    return { service, infos, workspaces, changes, log };
  }

  it('open sends opening as it starts, and opened once the workspace is current', async () => {
    const { service, infos, workspaces, changes } = await setup();
    vi.mocked(Workspace.open).mockResolvedValueOnce(workspaces[0] as never);
    let currentWhenSent: unknown;
    service.onChange(() => (currentWhenSent = service.currentWorkspace));

    await service.open(infos[0].id);

    expect(changes).toEqual([
      { type: 'opening', workspaceId: infos[0].id },
      { type: 'opened', workspace: workspaces[0] },
    ]);
    expect(currentWhenSent).toBe(workspaces[0]);
  });

  it('sends nothing for a workspace that is not there to open', async () => {
    const { service, changes } = await setup();

    await expect(service.open('wsp_missing' as WorkspaceId)).rejects.toThrow();

    expect(changes).toEqual([]);
  });

  it('sends openFailed when the open fails, once the old workspace has closed', async () => {
    const { service, infos, workspaces, changes, log } = await setup();
    vi.mocked(Workspace.open)
      .mockResolvedValueOnce(workspaces[0] as never)
      .mockRejectedValueOnce(new Error('corrupt'));
    await service.open(infos[0].id);

    await expect(service.open(infos[1].id)).rejects.toThrow('corrupt');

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
    expect(service.currentWorkspace).toBeNull();
  });

  it('opening another sends opening first, then closed for the old workspace once it has closed, then opened', async () => {
    const { service, infos, workspaces, changes, log } = await setup();
    vi.mocked(Workspace.open)
      .mockResolvedValueOnce(workspaces[0] as never)
      .mockResolvedValueOnce(workspaces[1] as never);
    await service.open(infos[0].id);

    await service.open(infos[1].id);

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
    const { service, infos, workspaces, changes, log } = await setup();
    vi.mocked(Workspace.open).mockResolvedValueOnce(workspaces[0] as never);
    await service.open(infos[0].id);

    await service.close();

    expect(changes.at(-1)).toEqual({ type: 'closed', workspaceId: infos[0].id });
    expect(log.slice(-2)).toEqual(['close wsp_first', 'closed wsp_first']);
  });

  it('delete sends closed once the workspace has closed, then removed once it is off the list', async () => {
    const { service, infos, workspaces, changes, log } = await setup();
    vi.mocked(Workspace.open).mockResolvedValueOnce(workspaces[0] as never);
    await service.open(infos[0].id);

    await service.delete(infos[0].id);

    expect(changes).toEqual([
      { type: 'opening', workspaceId: infos[0].id },
      { type: 'opened', workspace: workspaces[0] },
      { type: 'closed', workspaceId: infos[0].id },
      { type: 'removed', workspaceId: infos[0].id },
    ]);
    expect(log.slice(-2)).toEqual(['close wsp_first', 'closed wsp_first']);
  });

  it('create registers the workspace only once its database is created and closed', async () => {
    const { service } = await setup();
    let registeredWhenClosed: boolean | null = null;
    vi.mocked(Workspace.create).mockImplementationOnce(
      async (info) =>
        ({
          info,
          close: vi.fn(async () => {
            registeredWhenClosed = service.getByName('New') !== null;
          }),
        }) as never,
    );

    const info = await service.create({ name: 'New', color: '#000000' });

    expect(registeredWhenClosed).toBe(false);
    expect(service.getById(info.id)).toEqual(info);
  });

  it('a create whose database fails registers nothing, removes its directory and sends nothing', async () => {
    const { service, changes } = await setup();
    let createdPath: string | null = null;
    vi.mocked(Workspace.create).mockImplementationOnce(async (info) => {
      createdPath = info.path;
      throw new Error('migration failed');
    });

    await expect(service.create({ name: 'New', color: '#000000' })).rejects.toThrow(
      'migration failed',
    );

    expect(service.getByName('New')).toBeNull();
    expect(createdPath).not.toBeNull();
    expect(fsSync.existsSync(createdPath!)).toBe(false);
    expect(changes).toEqual([]);
  });

  it('sends nothing when nothing changes', async () => {
    const { service, infos, changes } = await setup();
    // closing with no workspace open
    await service.close();
    // opening an unknown workspace, or one whose directory is gone
    await expect(service.open('wsp_nope' as WorkspaceId)).rejects.toThrow(NotFoundError);
    await fs.rm(infos[1].path, { recursive: true });
    await expect(service.open(infos[1].id)).rejects.toThrow(WorkspaceDataMissingError);
    // deleting a workspace that is not open
    await expect(service.delete(infos[0].id)).rejects.toThrow(WorkspaceNotOpenError);

    expect(changes).toEqual([]);
    expect(service.currentWorkspace).toBeNull();
  });

  it('a workspace that fails to start syncing never becomes current: opening, then openFailed', async () => {
    const { service, infos, workspaces, changes } = await setup();
    workspaces[0].sync.start.mockImplementationOnce(() => {
      throw new Error('start failed');
    });
    vi.mocked(Workspace.open).mockResolvedValueOnce(workspaces[0] as never);

    await expect(service.open(infos[0].id)).rejects.toThrow('start failed');

    expect(changes).toEqual([
      { type: 'opening', workspaceId: infos[0].id },
      { type: 'openFailed', workspaceId: infos[0].id },
    ]);
    expect(service.currentWorkspace).toBeNull();
  });

  it('sends closed even when closing fails, as the workspace is no longer current', async () => {
    const { service, infos, workspaces, changes } = await setup();
    vi.mocked(Workspace.open).mockResolvedValueOnce(workspaces[0] as never);
    await service.open(infos[0].id);
    workspaces[0].close.mockRejectedValueOnce(new Error('close failed'));

    await expect(service.close()).rejects.toThrow('close failed');

    expect(changes.at(-1)).toEqual({ type: 'closed', workspaceId: infos[0].id });
    expect(service.currentWorkspace).toBeNull();
  });

  it('a listener that throws is logged and fails neither the call nor the other listeners', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { service, infos, workspaces, changes } = await setup({ ...WORKSPACE_OPTIONS, logger });
    service.onChange(() => {
      throw new TypeError('listener failed');
    });
    const after = vi.fn();
    service.onChange(after);
    vi.mocked(Workspace.open).mockResolvedValueOnce(workspaces[0] as never);

    await expect(service.open(infos[0].id)).resolves.toBe(workspaces[0]);
    await expect(service.close()).resolves.toBeUndefined();

    expect(changes.map((change) => change.type)).toEqual(['opening', 'opened', 'closed']);
    expect(after).toHaveBeenCalledTimes(3);
    expect(logger.error).toHaveBeenCalledWith('Workspace change listener threw error=TypeError');
    expect(workspaces[0].close).toHaveBeenCalledOnce();
  });

  it('stops sending to a listener once it unsubscribes', async () => {
    const { service, infos, workspaces } = await setup();
    const listener = vi.fn();
    const unsubscribe = service.onChange(listener);
    vi.mocked(Workspace.open).mockResolvedValueOnce(workspaces[0] as never);
    await service.open(infos[0].id);

    unsubscribe();
    await service.close();

    // opening and opened, nothing after
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('WorkspaceService — overlapping transitions', () => {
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
      info,
      close: vi.fn(async () => {}),
      sync: { start: vi.fn() },
      startIndexes: vi.fn(),
      integrations: fakeIntegrations([]),
    }));
    return { service: new WorkspaceService(tmpDir, WORKSPACE_OPTIONS), infos, workspaces };
  }

  it('serializes opens and closes, including repeated closes', async () => {
    const { service, infos, workspaces } = await setup();
    const opening = deferred<Workspace>();
    vi.mocked(Workspace.open)
      .mockReturnValueOnce(opening.promise)
      .mockResolvedValueOnce(workspaces[1] as never);
    const first = service.open(infos[0].id);
    const switching = service.open(infos[1].id);
    const closing = service.close();
    const closingAgain = service.close();
    await vi.waitFor(() => expect(Workspace.open).toHaveBeenCalledOnce());
    expect(service.currentWorkspace).toBeNull();
    opening.resolve(workspaces[0] as never);
    await Promise.all([first, switching, closing, closingAgain]);
    expect(workspaces[0].close).toHaveBeenCalledOnce();
    expect(workspaces[1].close).toHaveBeenCalledOnce();
    expect(service.currentWorkspace).toBeNull();
  });

  it('finishes deletion before opening the next workspace', async () => {
    const { service, infos, workspaces } = await setup();
    vi.mocked(Workspace.open)
      .mockResolvedValueOnce(workspaces[0] as never)
      .mockResolvedValueOnce(workspaces[1] as never);
    await service.open(infos[0].id);
    const closed = deferred<void>();
    workspaces[0].close.mockReturnValueOnce(closed.promise);
    const deleting = service.delete(infos[0].id);
    const switching = service.open(infos[1].id);
    await vi.waitFor(() => expect(workspaces[0].close).toHaveBeenCalledOnce());
    expect(Workspace.open).toHaveBeenCalledOnce();
    expect(fsSync.existsSync(infos[0].path)).toBe(true);
    closed.resolve(undefined);
    await Promise.all([deleting, switching]);
    expect(fsSync.existsSync(infos[0].path)).toBe(false);
    expect(service.currentWorkspace).toBe(workspaces[1]);
  });

  it('drains an opening workspace on shutdown even when no workspace is current yet', async () => {
    const { service, infos, workspaces } = await setup();
    const opened = deferred<Workspace>();
    vi.mocked(Workspace.open).mockReturnValueOnce(opened.promise);
    const opening = service.open(infos[0].id);
    await vi.waitFor(() => expect(Workspace.open).toHaveBeenCalledOnce());
    let closed = false;
    const closing = service.close().then(() => {
      closed = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);
    opened.resolve(workspaces[0] as never);
    await Promise.all([opening, closing]);
    expect(workspaces[0].close).toHaveBeenCalledOnce();
    expect(service.currentWorkspace).toBeNull();
  });

  it('cleans up a failed open and allows the next queued transition', async () => {
    const { service, infos, workspaces } = await setup();
    workspaces[0].sync.start.mockImplementationOnce(() => {
      throw new Error('start failed');
    });
    vi.mocked(Workspace.open)
      .mockResolvedValueOnce(workspaces[0] as never)
      .mockResolvedValueOnce(workspaces[1] as never);
    const failed = expect(service.open(infos[0].id)).rejects.toThrow('start failed');
    const next = service.open(infos[1].id);
    await failed;
    await next;
    expect(workspaces[0].close).toHaveBeenCalledOnce();
    expect(service.currentWorkspace).toBe(workspaces[1]);
  });
});

describe('WorkspaceService — openIfNoneOpen', () => {
  const fakeOf = (info: WorkspaceInfo) => ({
    info,
    close: vi.fn(),
    sync: { start: vi.fn() },
    startIndexes: vi.fn(),
  });

  it('opens the workspace it is given while none is open', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const workspace = fakeOf(info);
    vi.mocked(Workspace.open).mockResolvedValue(workspace as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await expect(service.openIfNoneOpen(() => info.id)).resolves.toBe(workspace);
    expect(service.currentWorkspace).toBe(workspace);
  });

  it('returns null, opening nothing, when it is given none', async () => {
    writeRegistry(tmpDir, []);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await expect(service.openIfNoneOpen(() => null)).resolves.toBeNull();
    expect(Workspace.open).not.toHaveBeenCalled();
  });

  it('returns the open workspace without asking for an id or reopening it', async () => {
    const open = fakeOf(makeInfo({ id: 'wsp_open' as WorkspaceId }));
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await setOpenWorkspace(service, open);
    const chooseId = vi.fn(() => 'wsp_other' as WorkspaceId);

    await expect(service.openIfNoneOpen(chooseId)).resolves.toBe(open);
    expect(chooseId).not.toHaveBeenCalled();
    expect(open.close).not.toHaveBeenCalled();
    expect(Workspace.open).toHaveBeenCalledOnce();
  });

  it('opens once when called twice at once: the second finds the first one open', async () => {
    const info = makeInfo({ path: path.join(tmpDir, 'workspaces', 'wsp_test001') });
    writeRegistry(tmpDir, [info]);
    await fs.mkdir(info.path, { recursive: true });
    const opening = deferred<unknown>();
    vi.mocked(Workspace.open).mockReturnValue(opening.promise as never);

    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    const first = service.openIfNoneOpen(() => info.id);
    const second = service.openIfNoneOpen(() => info.id);
    const workspace = fakeOf(info);
    opening.resolve(workspace);

    await expect(Promise.all([first, second])).resolves.toEqual([workspace, workspace]);
    expect(Workspace.open).toHaveBeenCalledOnce();
  });

  it('throws what open throws', async () => {
    writeRegistry(tmpDir, []);
    const service = new WorkspaceService(tmpDir, WORKSPACE_OPTIONS);
    await expect(service.openIfNoneOpen(() => 'wsp_gone' as WorkspaceId)).rejects.toThrow(
      NotFoundError,
    );
  });
});
