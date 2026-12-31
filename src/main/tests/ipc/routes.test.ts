import fs from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import type { WorkspaceInfo } from '@common/types';

import { getSetting } from '@main/core/settings';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ChangeTracker } from '@main/ipc/changes';
import { createElectronDesktop } from '@main/runtime/desktop';
import { resetElectronMock } from '../__mocks__/electron';
import type { Desktop } from '@main/ipc/desktop';
import { call, createWorkspace, tempDevBrain, testContext, openWorkspace } from './helpers';
import type { AppScope } from '@main/core';
import { currentWorkspace, getWorkspace, listWorkspaces } from '@main/core/workspace';

// The first routes end to end, through the transport, over a real DevBrain folder.

let app: AppScope;
let cleanup: () => Promise<void>;

beforeEach(async () => {
  ({ app, cleanup } = await tempDevBrain());
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

function attach(router: Parameters<typeof attachRouter>[0] = appRouter) {
  attachRouter(router, { createContext: testContext(app) });
}

const code = (result: { ok: boolean }) =>
  (result as { error?: { data: { code: string } } }).error?.data.code;

describe('the base procedures', () => {
  it('fail with devbrain_unavailable when core did not start', async () => {
    attachRouter(appRouter, { createContext: testContext(null) });

    expect(code(await call('workspaces.list'))).toBe('devbrain_unavailable');
    expect(code(await call('settings.get'))).toBe('devbrain_unavailable');
    expect(code(await call('workspace.openUrl', { url: 'https://a.example' }, 'mutation'))).toBe(
      'devbrain_unavailable',
    );
    // and the public ones still run
    expect(await call('app.ping')).toMatchObject({ ok: true });
  });

  it('fail with workspace_not_open while none is open', async () => {
    attach();

    expect(code(await call('workspace.openUrl', { url: 'https://a.example' }, 'mutation'))).toBe(
      'workspace_not_open',
    );
  });
});

describe('app.showMenu', () => {
  it('pops up the app menu at the point given, changing nothing', async () => {
    const desktop = { showAppMenu: vi.fn(async () => {}) };
    attachRouter(appRouter, { createContext: testContext(null, desktop as unknown as Desktop) });

    expect(await call('app.showMenu', { x: 16, y: 44 }, 'mutation')).toEqual({
      ok: true,
      data: undefined,
      changed: [],
    });
    expect(desktop.showAppMenu).toHaveBeenCalledWith({ x: 16, y: 44 });
  });

  it('refuses a point outside the window', async () => {
    attachRouter(appRouter, { createContext: testContext(null) });
    expect(code(await call('app.showMenu', { x: -1, y: 0 }, 'mutation'))).toBe('invalid_input');
  });
});

describe('app.showLogFile', () => {
  it('shows the log file without DevBrain, changing nothing', async () => {
    const desktop = { showLogFile: vi.fn(async () => {}) };
    attachRouter(appRouter, { createContext: testContext(null, desktop as unknown as Desktop) });

    expect(await call('app.showLogFile', undefined, 'mutation')).toEqual({
      ok: true,
      data: undefined,
      changed: [],
    });
    expect(desktop.showLogFile).toHaveBeenCalledOnce();
  });
});

describe('notifications', () => {
  it('sends a test, without DevBrain, and returns what the system said', async () => {
    const desktop = { sendTestNotification: vi.fn(async () => 'failed') };
    attachRouter(appRouter, { createContext: testContext(null, desktop as unknown as Desktop) });
    expect(await call('notifications.sendTest', undefined, 'mutation')).toEqual({
      ok: true,
      data: 'failed',
      changed: [],
    });
  });

  it("opens the system's notification settings, taking nothing from the page", async () => {
    const desktop = { openNotificationSettings: vi.fn(async () => {}) };
    attachRouter(appRouter, { createContext: testContext(null, desktop as unknown as Desktop) });
    expect(
      await call('notifications.openSettings', { url: 'https://evil.example' }, 'mutation'),
    ).toMatchObject({ ok: true });
    expect(desktop.openNotificationSettings).toHaveBeenCalledWith();
  });

  it('remembers that the check was done, in the app state', async () => {
    attachRouter(appRouter, { createContext: testContext(app) });
    expect(await call('notifications.checked', undefined)).toMatchObject({ ok: true, data: false });
    await call('notifications.markChecked', undefined, 'mutation');
    expect(await call('notifications.checked', undefined)).toMatchObject({ ok: true, data: true });
    expect(getSetting(app, 'state.notificationsChecked')).toBe(true);
  });
});

describe('app.showFile', () => {
  it('shows the file at the path given, without DevBrain, changing nothing', async () => {
    const desktop = { showItem: vi.fn(async () => {}) };
    attachRouter(appRouter, { createContext: testContext(null, desktop as unknown as Desktop) });

    expect(await call('app.showFile', { path: '/Users/me/tasks.csv' }, 'mutation')).toEqual({
      ok: true,
      data: undefined,
      changed: [],
    });
    expect(desktop.showItem).toHaveBeenCalledWith('/Users/me/tasks.csv');
  });

  it('refuses a missing or relative path', async () => {
    const desktop = { showItem: vi.fn(async () => {}) };
    attachRouter(appRouter, { createContext: testContext(null, desktop as unknown as Desktop) });
    expect(code(await call('app.showFile', undefined, 'mutation'))).toBe('invalid_input');
    expect(code(await call('app.showFile', { path: 'tasks.csv' }, 'mutation'))).toBe(
      'invalid_input',
    );
    expect(desktop.showItem).not.toHaveBeenCalled();
  });
});

describe('workspaces', () => {
  beforeEach(() => attach());

  it('creates, lists, opens one then another, and deletes, returning WorkspaceInfo', async () => {
    const created = await call<WorkspaceInfo>(
      'workspaces.create',
      { name: ' Work ', color: '#112233' },
      'mutation',
    );
    expect(created).toMatchObject({
      ok: true,
      data: { name: 'Work', color: '#112233', lastOpenedAt: null },
    });
    const work = (created as { data: WorkspaceInfo }).data.id;
    const home = await createWorkspace(app, 'Home');

    const list = await call<{ items: WorkspaceInfo[] }>('workspaces.list', {});
    expect(list.ok && list.data.items.map(({ name }) => name)).toEqual(['Work', 'Home']);
    expect(await call('workspaces.current')).toMatchObject({ ok: true, data: null });
    // any workspace by its id, open or not
    expect(await call('workspaces.get', { id: home })).toMatchObject({
      ok: true,
      data: { id: home, name: 'Home' },
    });
    expect(code(await call('workspaces.get', { id: 'wsp_missing' as WorkspaceId }))).toBe(
      'not_found',
    );

    expect(await call('workspaces.open', { id: work }, 'mutation')).toMatchObject({
      ok: true,
      data: { id: work },
    });
    expect(await call('workspaces.current')).toMatchObject({ data: { id: work } });
    expect(getSetting(app, 'state.lastWorkspaceId')).toBe(work);

    expect(await call('workspaces.open', { id: home }, 'mutation')).toMatchObject({
      ok: true,
      data: { id: home },
    });
    expect(getSetting(app, 'state.lastWorkspaceId')).toBe(home);

    expect(await call('workspaces.delete', { id: home }, 'mutation')).toEqual({
      ok: true,
      data: undefined,
      changed: [],
    });
    expect(getSetting(app, 'state.lastWorkspaceId')).toBeNull();
    expect(await call('workspaces.current')).toMatchObject({ data: null });
  });

  it("passes core's errors through", async () => {
    const closed = await createWorkspace(app, 'Closed');

    expect(await call('workspaces.delete', { id: closed }, 'mutation')).toMatchObject({
      ok: false,
      error: { data: { code: 'workspace_not_open' } },
    });
    expect(
      code(await call('workspaces.open', { id: 'wsp_missing' as WorkspaceId }, 'mutation')),
    ).toBe('not_found');
  });

  it('renames and recolours a workspace, open or not', async () => {
    const work = await createWorkspace(app, 'Work');
    const home = await createWorkspace(app, 'Home');
    await openWorkspace(app, work);

    expect(
      await call(
        'workspaces.update',
        { id: work, name: ' Day job ', color: '#2b7fff' },
        'mutation',
      ),
    ).toMatchObject({
      ok: true,
      data: { id: work, name: 'Day job', color: '#2b7fff' },
    });
    expect(await call('workspaces.current')).toMatchObject({
      data: { id: work, name: 'Day job', color: '#2b7fff' },
    });

    expect(
      await call('workspaces.update', { id: home, color: '#f6339a' }, 'mutation'),
    ).toMatchObject({
      ok: true,
      data: { id: home, name: 'Home', color: '#f6339a' },
    });
    const list = await call<{ items: WorkspaceInfo[] }>('workspaces.list', {});
    expect(list.ok && list.data.items.map(({ name, color }) => [name, color])).toEqual([
      ['Day job', '#2b7fff'],
      ['Home', '#f6339a'],
    ]);
  });

  it('refuses to update an unknown workspace, a blank name and a colour that is not #rrggbb', async () => {
    const work = await createWorkspace(app, 'Work');
    expect(
      code(await call('workspaces.update', { id: 'wsp_missing', name: 'X' }, 'mutation')),
    ).toBe('not_found');
    expect(code(await call('workspaces.update', { id: work, name: '  ' }, 'mutation'))).toBe(
      'invalid_input',
    );
    expect(code(await call('workspaces.update', { id: work, color: 'blue' }, 'mutation'))).toBe(
      'invalid_input',
    );
    expect(getWorkspace(app, work).name).toBe('Work');
  });

  it('refuses an id of another entity, a blank name and a colour that is not #rrggbb', async () => {
    expect(code(await call('workspaces.open', { id: 'tsk_1' }, 'mutation'))).toBe('invalid_input');
    expect(
      code(await call('workspaces.create', { name: '  ', color: '#000000' }, 'mutation')),
    ).toBe('invalid_input');
    expect(code(await call('workspaces.create', { name: 'X', color: 'red' }, 'mutation'))).toBe(
      'invalid_input',
    );
  });
});

describe('workspaces.importFolder', () => {
  // A workspace folder from "another computer": made in a second DevBrain folder, then copied out
  let other: Awaited<ReturnType<typeof tempDevBrain>>;
  let folder: string;
  let otherId: WorkspaceId;
  // the folder dialog: cancelled unless a test says what was picked
  const chooseFolder = vi.fn<Desktop['chooseFolder']>();
  // what the tracker sends to the app's windows
  const sendToWindows = vi.fn();

  beforeEach(async () => {
    chooseFolder.mockReset();
    chooseFolder.mockResolvedValue(null);
    sendToWindows.mockReset();
    const desktop = { chooseFolder } as Partial<Desktop> as Desktop;
    const tracker = new ChangeTracker(sendToWindows);
    tracker.watch(app);
    attachRouter(appRouter, {
      createContext: testContext(app, desktop),
      changeTracker: tracker,
    });
    other = await tempDevBrain();
    otherId = await createWorkspace(other.app, 'Laptop');
    const otherPath = getWorkspace(other.app, otherId).path;
    // beside the other DevBrain folder, so its cleanup removes it
    folder = path.join(otherPath, '..', '..', '..', 'carried');
    await fs.cp(otherPath, folder, { recursive: true });
  });

  afterEach(async () => {
    await other.cleanup();
  });

  const pick = (folderPath: string) => chooseFolder.mockResolvedValueOnce(folderPath);

  it('adds the folder picked in the dialog without opening it, and reports the list changed', async () => {
    pick(folder);

    const result = await call<WorkspaceInfo>('workspaces.importFolder', undefined, 'mutation');

    expect(result).toMatchObject({
      ok: true,
      data: { id: otherId, name: 'Laptop', lastOpenedAt: null },
      changed: ['workspace'],
    });
    expect(chooseFolder).toHaveBeenCalledWith({
      title: 'Open Workspace Folder',
      buttonLabel: 'Open',
    });
    expect(currentWorkspace(app)).toBeNull();
    expect(listWorkspaces(app).items.map((w) => w.id)).toEqual([otherId]);
  });

  it('leaves the open workspace open and tells the windows nothing about the copy it checks', async () => {
    // an integration whose credentials this computer can't read: the import moves it to
    // needs_reauth while it has the copy open on the side
    const sqlite = new Database(path.join(folder, 'db.sqlite'));
    try {
      sqlite
        .prepare(
          `INSERT INTO integrations (id, provider, auth_type, account_id, account_label, status, credentials, created_at, updated_at)
           VALUES ('int_1', 'linear', 'api_key', 'org:ada', 'Ada', 'connected', x'00', 0, 0)`,
        )
        .run();
    } finally {
      sqlite.close();
    }
    const open = await createWorkspace(app, 'Open now');
    await openWorkspace(app, open);
    sendToWindows.mockClear();
    pick(folder);

    const result = await call<WorkspaceInfo>('workspaces.importFolder', undefined, 'mutation');

    expect(result).toMatchObject({ ok: true, changed: ['workspace'] });
    expect(currentWorkspace(app)?.scope.info.id).toBe(open);
    const sent = sendToWindows.mock.calls.map(([name]) => name);
    expect(sent).not.toContain('workspace.changed');
    expect(sent).not.toContain('integrations.changed');
    // the change did happen, in the copy
    const copy = new Database(path.join(getWorkspace(app, otherId).path, 'db.sqlite'));
    try {
      expect(copy.prepare("SELECT status FROM integrations WHERE id = 'int_1'").get()).toEqual({
        status: 'needs_reauth',
      });
    } finally {
      copy.close();
    }
  });

  it('returns null and adds nothing when the dialog is cancelled', async () => {
    expect(await call('workspaces.importFolder', undefined, 'mutation')).toEqual({
      ok: true,
      data: null,
      changed: [],
    });
    expect(listWorkspaces(app).items).toEqual([]);
  });

  it("passes core's workspace_import error with its reason", async () => {
    pick(folder);
    await call('workspaces.importFolder', undefined, 'mutation');
    pick(folder);

    expect(await call('workspaces.importFolder', undefined, 'mutation')).toMatchObject({
      ok: false,
      error: { data: { code: 'workspace_import', data: { reason: 'already_added' } } },
    });

    pick(path.dirname(folder));
    expect(await call('workspaces.importFolder', undefined, 'mutation')).toMatchObject({
      error: { data: { code: 'workspace_import', data: { reason: 'not_a_workspace' } } },
    });
  });
});

describe('settings', () => {
  beforeEach(() => attach());

  it('gets the settings', async () => {
    expect(await call('settings.get')).toMatchObject({
      ok: true,
      data: { theme: 'system', general: { timeFormat: expect.any(String) } },
      changed: [],
    });
  });

  it('replaces the settings and returns them', async () => {
    const settings = getSetting(app, 'settings');
    const changed = { ...settings, general: { ...settings.general, timeFormat: '24' as const } };

    expect(await call('settings.update', changed, 'mutation')).toEqual({
      ok: true,
      data: changed,
      changed: [],
    });
    expect(getSetting(app, 'settings.general.timeFormat')).toBe('24');
  });

  it("refuses settings core's schema refuses, writing nothing", async () => {
    const settings = getSetting(app, 'settings');
    const refused = [
      { ...settings, general: { ...settings.general, timeFormat: '13' } },
      { ...settings, general: undefined },
    ];
    for (const input of refused) {
      expect(await call('settings.update', input, 'mutation')).toMatchObject({
        ok: false,
        error: { data: { code: 'invalid_input' } },
      });
    }
    expect(getSetting(app, 'settings')).toEqual(settings);
  });
});

describe('workspace.openUrl', () => {
  // the desktop the app builds, over a fake shell
  const openExternal = vi.fn(async () => {});

  beforeEach(async () => {
    openExternal.mockClear();
    const desktop = createElectronDesktop({ shell: { openExternal } } as never, null);
    attachRouter(appRouter, { createContext: testContext(app, desktop) });
    await openWorkspace(app, await createWorkspace(app, 'A'));
  });

  it('opens a web link in the browser', async () => {
    expect(await call('workspace.openUrl', { url: 'https://linear.app/x' }, 'mutation')).toEqual({
      ok: true,
      data: undefined,
      changed: [],
    });
    expect(openExternal).toHaveBeenCalledWith('https://linear.app/x');
  });

  it("refuses anything else with core's unsafe_url, having opened nothing", async () => {
    expect(code(await call('workspace.openUrl', { url: 'javascript:alert(1)' }, 'mutation'))).toBe(
      'unsafe_url',
    );
    expect(openExternal).not.toHaveBeenCalled();
  });
});
