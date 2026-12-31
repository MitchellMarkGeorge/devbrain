import { archiveNote } from '@main/core/archive';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type TaskImportSummary, TaskPriority } from '@common/types';
import { ChangeTracker } from '@main/ipc/changes';
import type { Desktop } from '@main/ipc/desktop';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { createTask, listTasks, type TaskRead } from '@main/core/tasks';
import type { Db } from '@main/core/shared/db';
import { collectPages } from '@main/core/shared/pagination';
import { setSetting } from '@main/core/settings';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext, openWorkspace } from './helpers';
import { parseDateString } from '@common/dates';
import { search } from '@main/core/search';
import { createNote, listNotes } from '@main/core/notes';
import type { AppScope, OpenWorkspace } from '@main/core';
import { closeWorkspace, currentWorkspace } from '@main/core/workspace';

// Show in Finder and the import and export routes, end to end through the transport, over a real
// DevBrain folder, with a fake desktop standing in for Electron's shell and dialogs.

const oldestFirst = { sortBy: 'createdAt', direction: 'asc' } as const;
const allTasks = (ws: TaskRead) => collectPages((page) => listTasks(ws, {}, oldestFirst, page));
const allNotes = (db: Db) => collectPages((page) => listNotes(db, {}, oldestFirst, page));

let app: AppScope;
let cleanup: () => Promise<void>;
let desktop: { [K in keyof Desktop]: ReturnType<typeof vi.fn> };
let files: string;

beforeEach(async () => {
  ({ app, cleanup } = await tempDevBrain());
  files = path.join(app.rootPath, '..', 'files');
  await fs.mkdir(files);
  desktop = {
    openUrl: vi.fn(async () => {}),
    openFolder: vi.fn(async () => {}),
    showItem: vi.fn(async () => {}),
    chooseFiles: vi.fn(async () => null),
    chooseFolder: vi.fn(async () => null),
    chooseSaveFile: vi.fn(async () => null),
    showAppMenu: vi.fn(async () => {}),
    showLogFile: vi.fn(async () => {}),
    sendTestNotification: vi.fn(async () => 'shown' as const),
    openNotificationSettings: vi.fn(async () => {}),
  };
  const tracker = new ChangeTracker(vi.fn());
  tracker.watch(app);
  attachRouter(appRouter, {
    createContext: testContext(app, desktop as unknown as Desktop),
    changeTracker: tracker,
  });
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

async function openNew(): Promise<OpenWorkspace> {
  return openWorkspace(app, await createWorkspace(app, 'Work'));
}

const code = (result: { ok: boolean }) =>
  (result as { error?: { data: { code: string } } }).error?.data.code;

describe('Show in Finder', () => {
  it('opens the data folder DevBrain opened, whatever the devBrainPath setting says', async () => {
    setSetting(app, 'settings.devBrainPath', '/somewhere/else');
    expect(await call('settings.showDataFolder', undefined, 'mutation')).toMatchObject({
      ok: true,
      changed: [],
    });
    expect(desktop.openFolder).toHaveBeenCalledWith(app.rootPath);
  });

  it("opens the open workspace's folder, and needs one open", async () => {
    expect(code(await call('workspace.showInFolder', undefined, 'mutation'))).toBe(
      'workspace_not_open',
    );
    const workspace = await openNew();
    expect(await call('workspace.showInFolder', undefined, 'mutation')).toMatchObject({ ok: true });
    expect(desktop.openFolder).toHaveBeenCalledWith(workspace.scope.info.path);
  });

  it("writes one of the open workspace's own settings, checked against its schema", async () => {
    expect(
      code(
        await call(
          'workspace.setSetting',
          { path: 'calendar.showTasks', value: false },
          'mutation',
        ),
      ),
    ).toBe('workspace_not_open');
    const workspace = await openNew();
    expect(
      await call('workspace.setSetting', { path: 'calendar.showTasks', value: false }, 'mutation'),
    ).toMatchObject({
      ok: true,
      data: { id: workspace.scope.info.id, settings: { calendar: { showTasks: false } } },
      changed: ['workspace'],
    });
    expect(currentWorkspace(app)?.scope.info.settings.calendar.showTasks).toBe(false);
    // a wrong value and a path outside its settings are refused before core
    for (const input of [
      { path: 'calendar.showTasks', value: 'yes' },
      { path: 'name', value: 'Renamed' },
    ]) {
      expect((await call('workspace.setSetting', input, 'mutation')).ok).toBe(false);
    }
  });

  it("shows a note's file, from core's path, and refuses a trashed or unknown note", async () => {
    const workspace = await openNew();
    const note = await createNote(workspace.scope, { title: 'Plan' });

    expect(await call('notes.showInFolder', { id: note.id }, 'mutation')).toEqual({
      ok: true,
      data: undefined,
      changed: [],
    });
    expect(desktop.showItem).toHaveBeenCalledWith(
      path.join(workspace.scope.info.path, 'notes', `${note.id}.md`),
    );

    archiveNote(workspace.scope, note.id);
    expect(code(await call('notes.showInFolder', { id: note.id }, 'mutation'))).toBe('not_found');
    expect(code(await call('notes.showInFolder', { id: 'tsk_1' }, 'mutation'))).toBe(
      'invalid_input',
    );
    expect(desktop.showItem).toHaveBeenCalledTimes(1);
  });

  it('takes no path from the renderer', async () => {
    const workspace = await openNew();
    const note = await createNote(workspace.scope, { title: 'Plan' });
    await call('workspace.showInFolder', { path: '/etc' }, 'mutation');
    await call('settings.showDataFolder', { path: '/etc' }, 'mutation');
    await call('notes.showInFolder', { id: note.id, path: '/etc' }, 'mutation');
    expect(desktop.openFolder).not.toHaveBeenCalledWith('/etc');
    expect(desktop.showItem).not.toHaveBeenCalledWith('/etc');
  });
});

describe('importing tasks', () => {
  it('returns null and changes nothing when the dialog is cancelled', async () => {
    await openNew();
    expect(await call('transfer.importTasks', undefined, 'mutation')).toEqual({
      ok: true,
      data: null,
      changed: [],
    });
  });

  it('imports the file chosen through the task commands, so search and changed follow', async () => {
    const workspace = await openNew();
    const file = path.join(files, 'tasks.csv');
    await fs.writeFile(file, 'title,priority\nWrite the launch post,\nBad,urgent\n');
    desktop.chooseFiles.mockResolvedValueOnce([file]);
    setSetting(app, 'settings.tasks.defaultPriority', TaskPriority.HIGH);

    const result = await call<TaskImportSummary>('transfer.importTasks', undefined, 'mutation');
    expect(result).toMatchObject({
      ok: true,
      data: { created: 1, errors: [{ row: 3, title: 'Bad' }] },
      changed: ['task'],
    });
    expect(desktop.chooseFiles).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [expect.objectContaining({ extensions: ['csv', 'json'] })],
      }),
    );
    // the default priority comes from the settings
    expect(allTasks(workspace.scope)).toEqual([
      expect.objectContaining({ title: 'Write the launch post', priority: TaskPriority.HIGH }),
    ]);
    expect(
      search(workspace.scope, { query: 'launch', entityType: ['task'] }).map(({ title }) => title),
    ).toEqual(['Write the <b>launch</b> post']);
  });

  it("fails with core's import_file for a file it can't read", async () => {
    await openNew();
    const file = path.join(files, 'tasks.json');
    await fs.writeFile(file, '{oops');
    desktop.chooseFiles.mockResolvedValueOnce([file]);
    const result = await call('transfer.importTasks', undefined, 'mutation');
    expect(result).toMatchObject({
      ok: false,
      error: {
        data: { code: 'import_file', data: { reason: 'malformed', fileName: 'tasks.json' } },
      },
    });
  });

  it('writes nothing to a workspace closed while the dialog was open', async () => {
    const workspace = await openNew();
    const file = path.join(files, 'tasks.csv');
    await fs.writeFile(file, 'title\nLate\n');
    desktop.chooseFiles.mockImplementationOnce(async () => {
      await closeWorkspace(app);
      return [file];
    });
    expect(code(await call('transfer.importTasks', undefined, 'mutation'))).toBe(
      'workspace_closed',
    );
    await openWorkspace(app, workspace.scope.info.id);
    expect(allTasks(currentWorkspace(app)!.scope)).toEqual([]);
  });
});

describe('importing notes', () => {
  it('imports the Markdown files chosen', async () => {
    const workspace = await openNew();
    const a = path.join(files, 'a.md');
    const b = path.join(files, 'b.md');
    await fs.writeFile(a, '---\ntitle: Standup\n---\nNotes');
    await fs.writeFile(b, 'More');
    desktop.chooseFiles.mockResolvedValueOnce([a, b]);
    expect(await call('transfer.importNotes', undefined, 'mutation')).toMatchObject({
      ok: true,
      data: { created: 2 },
      changed: ['note'],
    });
    expect(desktop.chooseFiles).toHaveBeenCalledWith(expect.objectContaining({ multiple: true }));
    expect(allNotes(workspace.scope.db).map(({ title }) => title)).toEqual(['Standup', 'b']);
  });
});

describe('exporting', () => {
  it('writes tasks to the file the save dialog returns, named for the format', async () => {
    const workspace = await openNew();
    createTask(workspace.scope, { title: 'Exported', dueDate: parseDateString('2026-11-02') });
    const target = path.join(files, 'tasks.json');
    desktop.chooseSaveFile.mockResolvedValueOnce(target);

    expect(await call('transfer.exportTasks', { format: 'json' }, 'mutation')).toEqual({
      ok: true,
      data: { path: target, format: 'json', count: 1 },
      changed: [],
    });
    expect(desktop.chooseSaveFile).toHaveBeenCalledWith(
      expect.objectContaining({ defaultName: expect.stringMatching(/^DevBrain tasks .*\.json$/) }),
    );
    expect(JSON.parse(await fs.readFile(target, 'utf8')).tasks[0].title).toBe('Exported');
    expect(code(await call('transfer.exportTasks', { format: 'xlsx' }, 'mutation'))).toBe(
      'invalid_input',
    );
  });

  it('writes notes into a new folder inside the one chosen', async () => {
    const workspace = await openNew();
    await createNote(workspace.scope, { title: 'Plan', content: 'Steps' });
    desktop.chooseFolder.mockResolvedValueOnce(files);

    const result = await call<{ path: string; count: number }>(
      'transfer.exportNotes',
      undefined,
      'mutation',
    );
    expect(result).toMatchObject({ ok: true, data: { count: 1 } });
    const folder = (result as { data: { path: string } }).data.path;
    expect(path.dirname(folder)).toBe(files);
    expect(await fs.readdir(folder)).toEqual(['Plan.md']);
  });

  it('returns null when a dialog is cancelled', async () => {
    await openNew();
    expect(await call('transfer.exportTasks', { format: 'csv' }, 'mutation')).toMatchObject({
      data: null,
    });
    expect(await call('transfer.exportNotes', undefined, 'mutation')).toMatchObject({
      data: null,
    });
  });
});
