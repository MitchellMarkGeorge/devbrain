import {
  archiveNote,
  archiveProject,
  archiveTask,
  listArchived,
  restoreTask,
} from '@main/core/archive';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChangeTracker } from '@main/ipc/changes';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext, openWorkspace } from './helpers';
import { parseDateString } from '@common/dates';
import { createSubtask, createTask, getTask } from '@main/core/tasks';
import { createProject } from '@main/core/projects';
import { createNote } from '@main/core/notes';
import type { AppScope, OpenWorkspace } from '@main/core';
import { currentWorkspace } from '@main/core/workspace';

// tasks.delete, projects.delete and notes.delete end to end, through the transport, over a real
// DevBrain folder. Only an archived (trashed) item can be deleted. Each mutation's `changed` names
// what was removed and what lost a link to it.

let app: AppScope;
let cleanup: () => Promise<void>;

const DUE = parseDateString('2026-11-02');

beforeEach(async () => {
  ({ app, cleanup } = await tempDevBrain());
  await openWorkspace(app, await createWorkspace(app, 'Work'));
  const tracker = new ChangeTracker(vi.fn());
  tracker.watch(app);
  attachRouter(appRouter, { createContext: testContext(app), changeTracker: tracker });
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

function workspace(): OpenWorkspace {
  return currentWorkspace(app)!;
}

const mutate = (path: string, input: unknown) => call(path, input, 'mutation');

const code = (result: { ok: boolean }) =>
  (result as { error?: { data: { code: string } } }).error?.data.code;

describe('tasks.delete', () => {
  it('deletes a task with its subtasks, returning every id, and unlinks its task note', async () => {
    const task = createTask(workspace().scope, { title: 'Ship', dueDate: DUE });
    const sub = createSubtask(workspace().scope, task.id, { title: 'Part' });
    const note = await createNote(workspace().scope, { title: 'Notes', linkedTaskId: task.id });
    archiveTask(workspace().scope, task.id);

    expect(await mutate('tasks.delete', { id: task.id })).toMatchObject({
      ok: true,
      data: { taskIds: [task.id, sub.id], unlinkedNoteIds: [note.id] },
      changed: ['task', 'note'],
    });
    // only the note is left in the trash
    expect(listArchived(workspace().scope.db).items.map((item) => item.id)).toEqual([note.id]);
  });

  it('refuses an active task with not_archived, reporting no change', async () => {
    const task = createTask(workspace().scope, { title: 'Ship', dueDate: DUE });

    const result = await mutate('tasks.delete', { id: task.id });

    expect(code(result)).toBe('not_archived');
    expect(result.changed).toEqual([]);
    expect(getTask(workspace().scope, task.id)).toBeDefined();
  });

  it('fails with not_found and invalid_input', async () => {
    expect(code(await mutate('tasks.delete', { id: 'tsk_missing' }))).toBe('not_found');
    expect(code(await mutate('tasks.delete', { id: 'prj_1' }))).toBe('invalid_input');
  });
});

describe('projects.delete', () => {
  it('deletes a project, keeping its tasks and notes without it', async () => {
    const project = createProject(workspace().scope, { title: 'App', dueDate: DUE });
    const task = createTask(workspace().scope, {
      title: 'In',
      dueDate: DUE,
      projectId: project.id,
    });
    const note = await createNote(workspace().scope, { title: 'Plan', projectId: project.id });
    expect(code(await mutate('projects.delete', { id: project.id }))).toBe('not_archived');
    archiveProject(workspace().scope, project.id);

    const result = await mutate('projects.delete', { id: project.id });

    expect(result).toMatchObject({
      ok: true,
      data: { projectId: project.id, unfiledTaskIds: [task.id], unfiledNoteIds: [note.id] },
    });
    expect([...result.changed].sort()).toEqual(['note', 'project', 'task']);
    expect(restoreTask(workspace().scope, task.id).projectId).toBeNull();
    expect(code(await mutate('projects.delete', { id: project.id }))).toBe('not_found');
  });
});

describe('notes.delete', () => {
  it('deletes a note and its file, unlinking tasks made from it', async () => {
    const note = await createNote(workspace().scope, { title: 'Spec' });
    const task = createTask(workspace().scope, {
      title: 'From spec',
      dueDate: DUE,
      linkedNoteId: note.id,
    });
    expect(code(await mutate('notes.delete', { id: note.id }))).toBe('not_archived');
    archiveNote(workspace().scope, note.id);

    expect(await mutate('notes.delete', { id: note.id })).toMatchObject({
      ok: true,
      data: { noteId: note.id, linkedTaskId: null, unlinkedTaskIds: [task.id], fileRemoved: true },
      changed: ['note', 'task'],
    });
    expect(code(await mutate('notes.delete', { id: note.id }))).toBe('not_found');
  });

  it("names a task note's task, which refetches tasks", async () => {
    const task = createTask(workspace().scope, { title: 'Ship', dueDate: DUE });
    const note = await createNote(workspace().scope, { title: 'Notes', linkedTaskId: task.id });
    archiveNote(workspace().scope, note.id);

    expect(await mutate('notes.delete', { id: note.id })).toMatchObject({
      ok: true,
      data: { noteId: note.id, linkedTaskId: task.id, unlinkedTaskIds: [] },
      changed: ['note', 'task'],
    });
    expect(getTask(workspace().scope, task.id)).toBeDefined();
  });
});
