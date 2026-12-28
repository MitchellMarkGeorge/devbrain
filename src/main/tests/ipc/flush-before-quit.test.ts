import fs from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DevBrain } from '@main/core';
import type { NoteId } from '@common/ids';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { noDesktop } from '@main/ipc/desktop';
import { closeBeforeQuit } from '@main/runtime/lifecycle';
import { createWindowFlusher } from '@main/runtime/flush';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext } from './helpers';

// Text typed just before a quit is saved a moment after the last key, by the window's own timer.
// The quit closed the workspace under that timer, and the save that followed found none open. Main
// now asks the window to save first (`app.flush`), and closes once it has answered (`app.flushed`).

let devBrain: DevBrain;
let cleanup: () => Promise<void>;

beforeEach(async () => {
  ({ devBrain, cleanup } = await tempDevBrain());
  await devBrain.workspaces.open(await createWorkspace(devBrain, 'Work'));
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

it('saves what a window holds unsaved before the workspace closes for a quit', async () => {
  // the window, as far as main sees it: asked to flush, it sends its save, then its answer
  const win = {
    isDestroyed: () => false,
    webContents: {
      isLoading: () => false,
      isCrashed: () => false,
      send: () => {
        void (async () => {
          if (unsaved) await call('notes.updateContent', unsaved, 'mutation');
          await call('app.flushed', undefined, 'mutation');
        })();
      },
    },
  };
  let unsaved: { id: NoteId; content: string } | null = null;
  const flusher = createWindowFlusher({ window: () => win });
  attachRouter(appRouter, {
    createContext: testContext(devBrain, { ...noDesktop, flushed: () => flusher.flushed() }),
  });
  const created = await call<{ id: NoteId }>(
    'notes.create',
    { title: 'Plan', content: 'old' },
    'mutation',
  );
  if (!created.ok) throw new Error('The note was not created');
  const { id } = created.data;
  const file = devBrain.currentWorkspace!.notes.filePathOf(id);
  unsaved = { id, content: 'typed just before quitting' };

  const listeners: ((event: { preventDefault(): void }) => void)[] = [];
  const quit = vi.fn();
  closeBeforeQuit(
    { on: (_name, listener) => listeners.push(listener), quit },
    async () => {
      await flusher.flush();
      await devBrain.close();
    },
    { warn: vi.fn() },
  );
  // Cmd+Q
  listeners[0]({ preventDefault: vi.fn() });
  await vi.waitFor(() => expect(quit).toHaveBeenCalled());

  expect(await fs.readFile(file, 'utf8')).toContain('typed just before quitting');
  // and the row with it, as the next launch reads it
  await devBrain.workspaces.open(devBrain.workspaces.listAll().items[0].id);
  expect(devBrain.currentWorkspace!.notes.getById(id).preview).toBe('typed just before quitting');
});
