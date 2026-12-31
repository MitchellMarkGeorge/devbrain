import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { connectWorkspace } from '../../workspace/connection';
import {
  closeWorkspace,
  createWorkspace,
  currentWorkspace,
  deleteWorkspace,
  getWorkspace,
  openWorkspace,
} from '../../workspace';
import type { AppScope, OpenWorkspace } from '../../scope';
import { NotFoundError, WorkspaceMigrationError } from '../../shared/errors';
import type { WorkspaceId } from '@common/ids';
import { deferred, migrationsWithExtra, testAppScope, WORKSPACE_OPTIONS } from '../utils';
import { listTasks } from '../../tasks';

// the real one, which a test can hold or fail once
vi.mock('../../workspace/connection', { spy: true });

let root: string;
let app: AppScope;
let ids: WorkspaceId[];
let realOpen: typeof connectWorkspace;
const releases: (() => void)[] = [];

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-lifecycle-'));
  app = testAppScope({ rootPath: root });
  ({ connectWorkspace: realOpen } = await vi.importActual<
    typeof import('../../workspace/connection')
  >('../../workspace/connection'));
  ids = [];
  for (const name of ['A', 'B']) {
    const info = await createWorkspace(app, WORKSPACE_OPTIONS, { name, color: '#000000' });
    ids.push(info.id);
  }
});

afterEach(async () => {
  for (const release of releases.splice(0)) release();
  await closeWorkspace(app);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

// Open real SQLite, then hold publication to reproduce overlap.
function holdOpen() {
  const reached = deferred<OpenWorkspace>();
  const held = deferred<void>();
  const release = () => held.resolve(undefined);
  releases.push(release);
  vi.mocked(connectWorkspace).mockImplementationOnce(async (...args) => {
    const workspace = await realOpen(...args);
    reached.resolve(workspace);
    await held.promise;
    return workspace;
  });
  return { reached: reached.promise, release };
}

describe('Workspaces — real overlapping transitions', () => {
  it('opens in call order and closes the first workspace before publishing the second', async () => {
    const [first, second] = await Promise.all([
      openWorkspace(app, WORKSPACE_OPTIONS, ids[0]),
      openWorkspace(app, WORKSPACE_OPTIONS, ids[1]),
    ]);
    expect(first.scope.info.id).toBe(ids[0]);
    expect(second.scope.info.id).toBe(ids[1]);
    expect(currentWorkspace(app)).toBe(second);
    expect(() => listTasks(first.scope)).toThrow();
    expect(listTasks(second.scope)).toMatchObject({ items: [] });
  });

  it('switches after a pending open and closes the workspace it opened', async () => {
    const gate = holdOpen();
    const opening = openWorkspace(app, WORKSPACE_OPTIONS, ids[0]);
    const first = await gate.reached;
    const switching = openWorkspace(app, WORKSPACE_OPTIONS, ids[1]);
    expect(currentWorkspace(app)).toBeNull();
    expect(app.open.get(ids[0])).toBeUndefined();
    gate.release();
    await opening;
    const second = await switching;
    // only the open one is found by its id, and looking opens nothing
    expect(app.open.get(ids[1])).toBe(second);
    expect(app.open.get(ids[0])).toBeUndefined();
    expect(currentWorkspace(app)).toBe(second);
    expect(() => listTasks(first.scope)).toThrow();
  });

  it('waits for opening before closing, including repeated close calls', async () => {
    const gate = holdOpen();
    const opening = openWorkspace(app, WORKSPACE_OPTIONS, ids[0]);
    const workspace = await gate.reached;
    let closed = false;
    const closing = closeWorkspace(app).then(() => {
      closed = true;
    });
    const again = closeWorkspace(app);
    await Promise.resolve();
    expect(closed).toBe(false);
    gate.release();
    await Promise.all([opening, closing, again]);
    expect(currentWorkspace(app)).toBeNull();
    expect(() => listTasks(workspace.scope)).toThrow();
  });

  it('deletes a workspace whose open is still pending', async () => {
    const gate = holdOpen();
    const opening = openWorkspace(app, WORKSPACE_OPTIONS, ids[0]);
    const workspace = await gate.reached;
    const deleting = deleteWorkspace(app, ids[0]);
    gate.release();
    await Promise.all([opening, deleting]);
    expect(currentWorkspace(app)).toBeNull();
    expect(() => getWorkspace(app, ids[0])).toThrow(NotFoundError);
    await expect(fs.stat(workspace.scope.info.path)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(() => listTasks(workspace.scope)).toThrow();
  });

  it('rejects an open queued behind deletion of the same workspace', async () => {
    const workspace = await openWorkspace(app, WORKSPACE_OPTIONS, ids[0]);
    const deleting = deleteWorkspace(app, ids[0]);
    const reopening = expect(openWorkspace(app, WORKSPACE_OPTIONS, ids[0])).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await Promise.all([deleting, reopening]);
    expect(currentWorkspace(app)).toBeNull();
    await expect(fs.stat(workspace.scope.info.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('continues the queue after a real migration failure', async () => {
    const broken = migrationsWithExtra(
      path.join(root, 'broken'),
      '0099_broken',
      'SELECT * FROM no_such_table;',
    );
    vi.mocked(connectWorkspace).mockImplementationOnce((app, options, info) =>
      realOpen(app, { ...options, migrationsPath: broken }, info),
    );
    const failed = expect(openWorkspace(app, WORKSPACE_OPTIONS, ids[0])).rejects.toBeInstanceOf(
      WorkspaceMigrationError,
    );
    const next = openWorkspace(app, WORKSPACE_OPTIONS, ids[1]);
    await failed;
    const workspace = await next;
    expect(currentWorkspace(app)).toBe(workspace);
    expect(listTasks(workspace.scope)).toMatchObject({ items: [] });
  });
});
