import {
  archiveNote,
  archiveProject,
  archiveTask,
  listArchived,
  restoreTask,
} from '@main/core/archive';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DevBrain, Workspace } from '@main/core';
import { ChangeTracker } from '@main/ipc/changes';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext } from './helpers';
import { parseDateString } from '@common/dates';
import { createSubtask, createTask, getTask } from '@main/core/tasks';
import { createProject } from '@main/core/projects';
import { createNote } from '@main/core/notes';

// archive.emptyTrash end to end, through the transport and a real ChangeTracker, over a real
// DevBrain folder: every archived task, project and note goes for good, and `changed` names each
// kind removed and each kind that lost a link.

let devBrain: DevBrain;
let cleanup: () => Promise<void>;

const DUE = parseDateString('2026-11-02');

beforeEach(async () => {
  ({ devBrain, cleanup } = await tempDevBrain());
  const tracker = new ChangeTracker(vi.fn());
  tracker.watch(devBrain);
  attachRouter(appRouter, { createContext: testContext(devBrain), changeTracker: tracker });
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

const open = async (): Promise<Workspace> =>
  devBrain.workspaces.open(await createWorkspace(devBrain, 'Work'));

const emptyTrash = () => call('archive.emptyTrash', undefined, 'mutation');

const code = (result: { ok: boolean }) =>
  (result as { error?: { data: { code: string } } }).error?.data.code;

describe('archive.emptyTrash', () => {
  it('deletes every archived item and its files, returning the ids removed', async () => {
    const workspace = await open();
    const project = createProject(workspace.scope, { title: 'Old', dueDate: DUE });
    const task = createTask(workspace.scope, { title: 'Old', dueDate: DUE });
    const sub = createSubtask(workspace.scope, task.id, { title: 'Part' });
    const note = await createNote(workspace.scope, { title: 'Old' });
    const filed = createTask(workspace.scope, {
      title: 'Filed',
      dueDate: DUE,
      projectId: project.id,
    });
    archiveProject(workspace.scope, project.id);
    restoreTask(workspace.scope, filed.id);
    archiveTask(workspace.scope, task.id);
    archiveNote(workspace.scope, note.id);

    const result = await emptyTrash();

    expect(result).toMatchObject({
      ok: true,
      data: {
        taskIds: expect.arrayContaining([task.id, sub.id]),
        projectIds: [project.id],
        noteIds: [note.id],
        keptTaskIds: [],
        filesNotRemoved: [],
      },
    });
    // the project's task lost its project: `task` is named by the tasks' and the project's changes
    expect([...result.changed].sort()).toEqual(['note', 'project', 'task']);
    expect(listArchived(workspace.scope.db).items).toEqual([]);
    expect(getTask(workspace.scope.db, filed.id).projectId).toBeNull();
    expect(await fs.readdir(path.join(workspace.info.path, 'notes'))).toEqual([]);
  });

  it('names only the kinds it removed, and nothing for an empty trash', async () => {
    const workspace = await open();
    const note = await createNote(workspace.scope, { title: 'Old' });
    archiveNote(workspace.scope, note.id);

    expect(await emptyTrash()).toMatchObject({ ok: true, changed: ['note'] });
    expect(await emptyTrash()).toEqual({
      ok: true,
      data: { taskIds: [], projectIds: [], noteIds: [], keptTaskIds: [], filesNotRemoved: [] },
      changed: [],
    });
  });

  it('needs an open workspace', async () => {
    expect(code(await emptyTrash())).toBe('workspace_not_open');
  });
});
