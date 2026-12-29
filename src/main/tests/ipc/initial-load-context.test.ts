import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DevBrain } from '@main/core';
import { getSetting, setSetting } from '@main/core/settings';
import { attachInitialLoadContext, initialLoadContext } from '@main/ipc/initial-load-context';
import { resetElectronMock, sendSyncToMain } from '../__mocks__/electron';
import { createWorkspace, tempDevBrain } from './helpers';

// What a page renders first, built over a real DevBrain folder.

let devBrain: DevBrain;
let cleanup: () => Promise<void>;

beforeEach(async () => {
  ({ devBrain, cleanup } = await tempDevBrain());
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

describe('initialLoadContext', () => {
  it('says DevBrain is unavailable when it did not load', () => {
    expect(initialLoadContext(null)).toEqual({
      devBrainAvailable: false,
      current: null,
      workspaces: { items: [], nextCursor: null },
      settings: null,
    });
  });

  it('has nothing to open in an empty folder', () => {
    expect(initialLoadContext(devBrain)).toEqual({
      devBrainAvailable: true,
      current: null,
      workspaces: { items: [], nextCursor: null },
      settings: getSetting(devBrain.app, 'settings'),
    });
  });

  it('carries the settings, so the page paints in its theme from the start', () => {
    setSetting(devBrain.app, 'settings.theme', 'dark');
    setSetting(devBrain.app, 'settings.general.openToLastPage', true);
    const { settings } = initialLoadContext(devBrain);
    expect(settings).toEqual(getSetting(devBrain.app, 'settings'));
    expect(settings?.theme).toBe('dark');
    expect(settings?.general.openToLastPage).toBe(true);
  });

  it('lists the workspaces, and has none open until the renderer opens one', async () => {
    const work = await createWorkspace(devBrain, 'Work');
    await createWorkspace(devBrain, 'Home');
    setSetting(devBrain.app, 'state.lastWorkspaceId', work);

    const context = initialLoadContext(devBrain);
    expect(context.current).toBeNull();
    expect(context.workspaces.items.map(({ name }) => name)).toEqual(['Work', 'Home']);
  });

  it('has the open workspace once one is open, as on a reload', async () => {
    const work = await createWorkspace(devBrain, 'Work');
    await devBrain.workspaces.open(work);

    expect(initialLoadContext(devBrain)).toMatchObject({ current: { id: work } });
  });
});

describe('attachInitialLoadContext', () => {
  it('answers the initial load context message with a fresh context each time', () => {
    let n = 0;
    attachInitialLoadContext(() => ({ n: ++n }) as never, vi.fn());

    expect(sendSyncToMain('ipc:initial-load-context')).toEqual({ n: 1 });
    expect(sendSyncToMain('ipc:initial-load-context')).toEqual({ n: 2 });
  });

  it('answers null when building the context throws, reporting the error', () => {
    const onError = vi.fn();
    const error = new Error('unreadable registry');
    attachInitialLoadContext(() => {
      throw error;
    }, onError);

    expect(sendSyncToMain('ipc:initial-load-context')).toBeNull();
    expect(onError).toHaveBeenCalledWith(error);
  });

  it("answers null to a sender that isn't the app, building nothing", () => {
    const build = vi.fn(() => ({}) as never);
    attachInitialLoadContext(build, vi.fn(), (event) => event.senderFrame !== null);

    expect(sendSyncToMain('ipc:initial-load-context', { senderFrame: null })).toBeNull();
    expect(build).not.toHaveBeenCalled();
  });

  it('stops answering once detached', () => {
    const detach = attachInitialLoadContext(() => ({}) as never, vi.fn());
    detach();
    expect(() => sendSyncToMain('ipc:initial-load-context')).toThrow('No listener');
  });
});
