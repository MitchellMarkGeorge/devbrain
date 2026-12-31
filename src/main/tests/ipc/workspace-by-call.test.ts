import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IpcMainInvokeEvent } from 'electron';
import type { WorkspaceId } from '@common/ids';
import type { Task } from '@common/types';

import { listTasks } from '@main/core/tasks';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { invokeHandler, resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext, openWorkspace } from './helpers';
import type { AppScope } from '@main/core';
import { currentWorkspace } from '@main/core/workspace';
import { onWorkspaceChange } from '@main/core/tests/utils';

// A call runs against the workspace it names, or not at all (docs/ipc/design.md, "The workspace a
// call is for"), over a real DevBrain folder.

let app: AppScope;
let cleanup: () => Promise<void>;
let work: WorkspaceId;
let home: WorkspaceId;

beforeEach(async () => {
  ({ app, cleanup } = await tempDevBrain());
  work = await createWorkspace(app, 'Work');
  home = await createWorkspace(app, 'Home');
  attachRouter(appRouter, { createContext: testContext(app) });
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

const createTask = (title: string, workspaceId: WorkspaceId | null) =>
  call<Task>('tasks.create', { title }, 'mutation', workspaceId);
const refused = { ok: false, error: { data: { code: 'workspace_not_open' } }, changed: [] };
const titles = () => listTasks(currentWorkspace(app)!.scope).items.map((task) => task.title);

describe('a call on a workspace', () => {
  it('runs against the open workspace it names', async () => {
    await openWorkspace(app, work);
    expect(await createTask('Mine', work)).toMatchObject({ ok: true, data: { title: 'Mine' } });
    expect(titles()).toEqual(['Mine']);
  });

  it('carrying the old id after a switch is refused, and nothing reaches the new one', async () => {
    await openWorkspace(app, work);
    await openWorkspace(app, home);
    expect(await createTask("Work's", work)).toMatchObject(refused);
    expect(await call('tasks.list', {}, 'query', work)).toMatchObject(refused);
    expect(titles()).toEqual([]);
  });

  it('carrying the new id before it is open is refused, and never opens it', async () => {
    await openWorkspace(app, work);
    expect(await createTask("Home's", home)).toMatchObject(refused);
    expect(currentWorkspace(app)?.scope.info.id).toBe(work);
    expect(titles()).toEqual([]);
  });

  it('is refused for either workspace while one closes and the other opens', async () => {
    await openWorkspace(app, work);
    const during: unknown[] = [];
    const stop = onWorkspaceChange(app, (change) => {
      if (change.type === 'closed') {
        during.push(createTask("Work's", work), createTask("Home's", home));
      }
    });
    await openWorkspace(app, home);
    stop();
    expect(during).toHaveLength(2);
    for (const result of await Promise.all(during)) expect(result).toMatchObject(refused);
    expect(titles()).toEqual([]);
  });

  it('that names none is refused though one is open, as is a request without the field', async () => {
    await openWorkspace(app, work);
    expect(await createTask('Nowhere', null)).toMatchObject(refused);
    const bare = { path: 'tasks.list', type: 'query', input: {} };
    expect(await invokeHandler('ipc:call', {} as IpcMainInvokeEvent, bare)).toMatchObject(refused);
  });
});

describe('a call about the workspaces themselves', () => {
  it('needs no open workspace, and names the one it is about in its input', async () => {
    await openWorkspace(app, work);
    // from a page of a workspace that is no longer open
    expect(await call('workspaces.current', undefined, 'query', home)).toMatchObject({
      ok: true,
      data: { id: work },
    });
    expect(await call('workspaces.open', { id: home }, 'mutation', work)).toMatchObject({
      ok: true,
      data: { id: home },
    });
  });
});
