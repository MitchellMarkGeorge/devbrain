import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { WorkspaceService, type WorkspaceChange } from '../../workspace/service';
import { Workspace } from '../../workspace/workspace';
import {
  NotFoundError,
  WorkspaceIsOpenError,
  WorkspaceMigrationError,
  WorkspaceNotOpenError,
  WorkspaceTrashError,
} from '../../shared/errors';
import type { WorkspaceId } from '@common/ids';
import { deferred, migrationsWithExtra, WORKSPACE_OPTIONS } from '../utils';

let root: string;
let service: WorkspaceService;
let ids: WorkspaceId[];
const releases: (() => void)[] = [];

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-lifecycle-'));
  service = new WorkspaceService(root, WORKSPACE_OPTIONS);
  ids = [];
  for (const name of ['A', 'B']) {
    const info = await service.create({ name, color: '#000000' });
    ids.push(info.id);
  }
});

afterEach(async () => {
  for (const release of releases.splice(0)) release();
  await service.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

// Open real SQLite and construct real services, then hold publication to reproduce overlap.
function holdOpen() {
  const reached = deferred<Workspace>();
  const held = deferred<void>();
  const realOpen = Workspace.open.bind(Workspace);
  const release = () => held.resolve(undefined);
  releases.push(release);
  vi.spyOn(Workspace, 'open').mockImplementationOnce(async (...args) => {
    const workspace = await realOpen(...args);
    reached.resolve(workspace);
    await held.promise;
    return workspace;
  });
  return { reached: reached.promise, release };
}

describe('WorkspaceService — real overlapping transitions', () => {
  it('opens in call order and closes the first workspace before publishing the second', async () => {
    const [first, second] = await Promise.all([service.open(ids[0]), service.open(ids[1])]);
    expect(first.info.id).toBe(ids[0]);
    expect(second.info.id).toBe(ids[1]);
    expect(service.currentWorkspace).toBe(second);
    expect(() => first.tasks.listTasks()).toThrow();
    expect(second.tasks.listTasks()).toMatchObject({ items: [] });
  });

  it('switches after a pending open and closes the workspace it opened', async () => {
    const gate = holdOpen();
    const opening = service.open(ids[0]);
    const first = await gate.reached;
    const switching = service.open(ids[1]);
    expect(service.currentWorkspace).toBeNull();
    gate.release();
    await opening;
    const second = await switching;
    expect(service.currentWorkspace).toBe(second);
    expect(() => first.tasks.listTasks()).toThrow();
  });

  it('waits for opening before closing, including repeated close calls', async () => {
    const gate = holdOpen();
    const opening = service.open(ids[0]);
    const workspace = await gate.reached;
    let closed = false;
    const closing = service.close().then(() => {
      closed = true;
    });
    const again = service.close();
    await Promise.resolve();
    expect(closed).toBe(false);
    gate.release();
    await Promise.all([opening, closing, again]);
    expect(service.currentWorkspace).toBeNull();
    expect(() => workspace.tasks.listTasks()).toThrow();
  });

  it('deletes a workspace whose open is still pending', async () => {
    const gate = holdOpen();
    const opening = service.open(ids[0]);
    const workspace = await gate.reached;
    const deleting = service.delete(ids[0]);
    gate.release();
    await Promise.all([opening, deleting]);
    expect(service.currentWorkspace).toBeNull();
    expect(() => service.getById(ids[0])).toThrow(NotFoundError);
    await expect(fs.stat(workspace.info.path)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(() => workspace.tasks.listTasks()).toThrow();
  });

  it('rejects an open queued behind deletion of the same workspace', async () => {
    const workspace = await service.open(ids[0]);
    const deleting = service.delete(ids[0]);
    const reopening = expect(service.open(ids[0])).rejects.toBeInstanceOf(NotFoundError);
    await Promise.all([deleting, reopening]);
    expect(service.currentWorkspace).toBeNull();
    await expect(fs.stat(workspace.info.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('continues the queue after a real migration failure', async () => {
    const broken = migrationsWithExtra(
      path.join(root, 'broken'),
      '0099_broken',
      'SELECT * FROM no_such_table;',
    );
    const realOpen = Workspace.open.bind(Workspace);
    vi.spyOn(Workspace, 'open').mockImplementationOnce((info, options) =>
      realOpen(info, { ...options, migrationsPath: broken }),
    );
    const failed = expect(service.open(ids[0])).rejects.toBeInstanceOf(WorkspaceMigrationError);
    const next = service.open(ids[1]);
    await failed;
    const workspace = await next;
    expect(service.currentWorkspace).toBe(workspace);
    expect(workspace.tasks.listTasks()).toMatchObject({ items: [] });
  });
});

describe('WorkspaceService.remove', () => {
  const registry = async (file = 'workspaces.json') =>
    JSON.parse(await fs.readFile(path.join(root, file), 'utf8')) as Record<string, unknown>;

  // what each case looks like on disk, made from a workspace that was created whole
  const cases: [string, (folder: string) => Promise<void>][] = [
    ['whose folder is gone', (folder) => fs.rm(folder, { recursive: true })],
    [
      'a newer DevBrain migrated',
      async (folder) => {
        const sqlite = new Database(path.join(folder, 'db.sqlite'));
        try {
          sqlite
            .prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
            .run('from-the-future', Date.now() + 365 * 24 * 3600 * 1000);
        } finally {
          sqlite.close();
        }
      },
    ],
    ['whose database is damaged', (folder) => fs.writeFile(path.join(folder, 'db.sqlite'), 'junk')],
    ['that is fine and not open', async () => {}],
  ];

  it.each(cases)(
    'takes a workspace %s off the list and leaves its folder as it was',
    async (_case, make) => {
      const { path: folder } = service.getById(ids[0]);
      await make(folder);
      const before = await snapshot(folder);
      const changes: WorkspaceChange[] = [];
      service.onChange((change) => changes.push(change));

      await service.remove(ids[0]);

      expect(service.listAll().items.map((w) => w.id)).toEqual([ids[1]]);
      expect(await snapshot(folder)).toEqual(before);
      // the registry and its backup both
      expect(Object.keys(await registry())).toEqual([ids[1]]);
      expect(Object.keys(await registry('workspaces.json.bak'))).toEqual([ids[1]]);
      expect(changes).toEqual([{ type: 'removed', workspaceId: ids[0] }]);
    },
  );

  it('refuses the open workspace, which stays open and listed', async () => {
    await service.open(ids[0]);
    const changes: WorkspaceChange[] = [];
    service.onChange((change) => changes.push(change));

    await expect(service.remove(ids[0])).rejects.toBeInstanceOf(WorkspaceIsOpenError);
    expect(service.currentWorkspace?.info.id).toBe(ids[0]);
    expect(service.listAll().items).toHaveLength(2);
    expect(changes).toEqual([]);
  });

  it('refuses an unknown workspace', async () => {
    await expect(service.remove('wsp_unknown' as WorkspaceId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

// every file under `folder` with its content, or null when the folder is gone
async function snapshot(folder: string): Promise<Record<string, string> | null> {
  try {
    const names = await fs.readdir(folder, { recursive: true });
    const files: Record<string, string> = {};
    for (const name of names.sort()) {
      const file = path.join(folder, name);
      if ((await fs.stat(file)).isFile()) files[name] = (await fs.readFile(file)).toString('hex');
    }
    return files;
  } catch {
    return null;
  }
}

describe('WorkspaceService.delete — a workspace that can’t be opened', () => {
  it.each([
    ['a newer DevBrain migrated', 'too-new'],
    ['whose database is damaged', 'damaged'],
  ] as const)(
    'moves one %s to the trash as it is, without opening it, then drops its entry',
    async (_case, kind) => {
      const trashedDir = path.join(root, 'trash');
      const seen: { listed: boolean; name: string }[] = [];
      const trashing = new WorkspaceService(root, {
        ...WORKSPACE_OPTIONS,
        trash: async (folder) => {
          // the entry is still there while the folder goes
          seen.push({
            listed: trashing.listAll().items.some((w) => w.id === ids[0]),
            name: path.basename(folder),
          });
          await fs.mkdir(trashedDir, { recursive: true });
          await fs.rename(folder, path.join(trashedDir, path.basename(folder)));
        },
      });
      const { path: folder } = trashing.getById(ids[0]);
      if (kind === 'too-new') {
        const sqlite = new Database(path.join(folder, 'db.sqlite'));
        try {
          sqlite
            .prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
            .run('from-the-future', Date.now() + 365 * 24 * 3600 * 1000);
        } finally {
          sqlite.close();
        }
      } else {
        await fs.writeFile(path.join(folder, 'db.sqlite'), 'junk');
      }
      const before = await snapshot(folder);
      const open = vi.spyOn(Workspace, 'open');
      const changes: WorkspaceChange[] = [];
      trashing.onChange((change) => changes.push(change));

      // without saying it can't be opened, it is refused as before
      await expect(trashing.delete(ids[0])).rejects.toBeInstanceOf(WorkspaceNotOpenError);
      await trashing.delete(ids[0], { unopenable: true });

      // nothing tried on its database: no open, so no revoke
      expect(open).not.toHaveBeenCalled();
      expect(seen).toEqual([{ listed: true, name: 'A (DevBrain workspace)' }]);
      expect(await snapshot(path.join(trashedDir, 'A (DevBrain workspace)'))).toEqual(before);
      expect(trashing.listAll().items.map((w) => w.id)).toEqual([ids[1]]);
      expect(changes).toEqual([{ type: 'removed', workspaceId: ids[0] }]);
    },
  );

  it('leaves it listed and whole when the trash fails', async () => {
    const failing = new WorkspaceService(root, {
      ...WORKSPACE_OPTIONS,
      trash: async () => {
        throw new Error('Failed to move item to trash');
      },
    });
    const { path: folder } = failing.getById(ids[0]);
    await fs.writeFile(path.join(folder, 'db.sqlite'), 'junk');
    const before = await snapshot(folder);

    await expect(failing.delete(ids[0], { unopenable: true })).rejects.toBeInstanceOf(
      WorkspaceTrashError,
    );
    expect(await snapshot(folder)).toEqual(before);
    expect(failing.listAll().items).toHaveLength(2);
  });
});
