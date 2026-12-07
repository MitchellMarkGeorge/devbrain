import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import type { Note } from '@common/types';
import type { DevBrain, Workspace } from '@main/core';
import { ChangeTracker } from '@main/ipc/changes';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext } from './helpers';

// A note's file changed or removed outside DevBrain, end to end: what readContent reports, and
// Recreate.

let devBrain: DevBrain;
let cleanup: () => Promise<void>;

beforeEach(async () => {
  ({ devBrain, cleanup } = await tempDevBrain());
  await devBrain.workspaces.open(await createWorkspace(devBrain, 'Work'));
  const tracker = new ChangeTracker(vi.fn());
  tracker.watch(devBrain);
  attachRouter(appRouter, { createContext: testContext(devBrain), changeTracker: tracker });
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

function workspace(): Workspace {
  return devBrain.currentWorkspace!;
}

const mutate = <T>(path: string, input: unknown) => call<T>(path, input, 'mutation');

const code = (result: { ok: boolean }) =>
  (result as { error?: { data: { code: string } } }).error?.data.code;

describe('notes.readContent', () => {
  it('reads a file without front matter as its body', async () => {
    const note = await workspace().notes.createNote({ title: 'Plan', content: 'Old' });
    await fs.writeFile(workspace().notes.filePathOf(note.id), 'Edited elsewhere\n');

    expect(await call('notes.readContent', { id: note.id })).toMatchObject({
      ok: true,
      data: 'Edited elsewhere\n',
    });
  });

  it('fails with malformed_note_file for front matter that is not valid YAML', async () => {
    const note = await workspace().notes.createNote({ title: 'Plan' });
    await fs.writeFile(workspace().notes.filePathOf(note.id), '---\ntitle: [\n---\nBody');

    expect(code(await call('notes.readContent', { id: note.id }))).toBe('malformed_note_file');
  });

  it('fails with note_file_missing for a missing file', async () => {
    const note = await workspace().notes.createNote({ title: 'Plan' });
    await fs.rm(workspace().notes.filePathOf(note.id));

    expect(code(await call('notes.readContent', { id: note.id }))).toBe('note_file_missing');
  });
});

describe('notes.recreateFile', () => {
  it('writes an empty file for a missing one, with note in changed', async () => {
    const note = await workspace().notes.createNote({ title: 'Plan', content: 'Lost' });
    await fs.rm(workspace().notes.filePathOf(note.id));

    expect(await mutate<Note>('notes.recreateFile', { id: note.id })).toMatchObject({
      ok: true,
      data: { id: note.id, preview: null },
      changed: ['note'],
    });
    expect(await call('notes.readContent', { id: note.id })).toMatchObject({ ok: true, data: '' });
  });

  it('fails with not_found for an unknown note', async () => {
    expect(code(await mutate('notes.recreateFile', { id: 'nte_missing' }))).toBe('not_found');
  });
});
