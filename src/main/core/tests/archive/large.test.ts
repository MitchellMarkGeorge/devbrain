import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { WorkspaceId } from '@common/ids';
import { defaultWorkspaceSettings } from '@common/types';
import { Workspace } from '../../workspace/workspace';
import { WORKSPACE_OPTIONS } from '../utils';

// SQLite refuses a statement with more than 32,766 bound parameters, which a list of ids bound one
// by one reaches: a project that large could not be trashed, and a trash that large never emptied.
// Run on a whole workspace, so the search and mentions listeners take the same lists.

const MANY = 33_000;

let dir: string;
let workspace: Workspace;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-trash-large-'));
  workspace = await Workspace.create(
    {
      id: 'wsp_large' as WorkspaceId,
      name: 'Large',
      color: '#000000',
      path: dir,
      createdAt: Date.now(),
      lastOpenedAt: null,
      lastPage: null,
      settings: defaultWorkspaceSettings(),
    },
    WORKSPACE_OPTIONS,
  );
});

afterEach(async () => {
  await workspace.close();
  await fs.rm(dir, { recursive: true, force: true });
});

// counted on a second connection: the workspace keeps its own to itself
function taskCount(where = '1 = 1'): number {
  const sqlite = new Database(path.join(dir, 'db.sqlite'), { readonly: true });
  try {
    return sqlite.prepare(`SELECT count(*) FROM tasks WHERE ${where}`).pluck().get() as number;
  } finally {
    sqlite.close();
  }
}

describe('the trash, past SQLite’s parameter limit', () => {
  it('trashes, restores and deletes a project’s tasks', async () => {
    const project = workspace.projects.createProject({ title: 'Big' });
    for (let made = 0; made < MANY; made += 5500) {
      workspace.tasks.createTaskTrees(
        Array.from({ length: 5500 }, (_, n) => ({
          title: `Task ${made + n}`,
          projectId: project.id,
        })),
      );
    }
    expect(taskCount()).toBe(MANY);

    workspace.archive.archiveProject(project.id);
    expect(taskCount('archived_at IS NOT NULL')).toBe(MANY);

    workspace.archive.restoreProject(project.id);
    expect(taskCount('archived_at IS NULL')).toBe(MANY);

    workspace.archive.archiveProject(project.id);
    const emptied = await workspace.archive.emptyTrash();
    expect(emptied.taskIds).toHaveLength(MANY);
    expect(taskCount()).toBe(0);
    expect(workspace.search.counts('Task').task).toBe(0);
  }, 240_000);
});
