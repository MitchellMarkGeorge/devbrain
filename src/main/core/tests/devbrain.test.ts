import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { WorkspaceId } from '@common/ids';
import { recordSyncProgress, WORKSPACE_OPTIONS } from './utils';
import { FakeCipher } from './__mocks__/fake-cipher';
import { createFakeProvider, FAKE_API_KEY, fakeRegistry, FakeProvider } from './sync/fake-provider';
import { scriptedFetch } from './integrations/linear/fake-fetch';
import viewerFixture from './integrations/fixtures/linear/viewer.json';
import page1Fixture from './integrations/fixtures/linear/assigned-issues-page-1.json';
import page2Fixture from './integrations/fixtures/linear/assigned-issues-page-2.json';
import { LinkState, Provider, TaskPriority, TaskStatus } from '@common/types';
import { ExternalTask } from '../integrations/types';

import { openMemorySettingsStore } from './__mocks__/memory-settings-store';

import { closeApp, openApp, type AppScope, type WorkspaceOptions } from '../index';
import { createWorkspace, currentWorkspace, getWorkspace, openWorkspace } from '../workspace';
import { listTasks } from '../tasks';
import { connectWithApiKey, disconnect, listIntegrations } from '../integrations';

// DevBrain as the main process runs it: one app scope over a folder, with the cipher, fetch and
// providers passed in, opening a workspace that syncs. Everything Electron is a fake here, and
// nothing under src/main/core imports it (see boundary.test.ts).

let tmpDir: string;
let app: AppScope;
let options: WorkspaceOptions;
let itemCount = 0;

function issue(overrides: Partial<ExternalTask> = {}): ExternalTask {
  itemCount += 1;
  return {
    externalId: `issue-${itemCount}`,
    key: `ENG-${itemCount}`,
    url: `https://linear.app/acme/issue/ENG-${itemCount}`,
    title: `Issue ${itemCount}`,
    description: null,
    status: TaskStatus.NOT_STARTED,
    priority: TaskPriority.LOW,
    statusLabel: 'Todo',
    priorityLabel: 'Low',
    startDate: null,
    dueDate: null,
    completedAt: null,
    createdAt: new Date('2026-01-15T09:00:00Z'),
    updatedAt: new Date('2026-10-01T12:00:00Z'),
    parentExternalId: null,
    parentKey: null,
    parentTitle: null,
    projectExternalId: null,
    assignedToViewer: true,
    hidden: false,
    ...overrides,
  };
}

// a DevBrain over a fresh folder whose workspaces sync through `provider`
async function devBrainWith(provider: FakeProvider): Promise<AppScope> {
  options = {
    ...WORKSPACE_OPTIONS,
    cipher: new FakeCipher(),
    providers: fakeRegistry(provider),
  };
  return openApp({
    settingsStore: openMemorySettingsStore,
    path: path.join(tmpDir, 'brain'),
    createIfMissing: true,
  });
}

// registers a workspace, which create leaves closed; returns its info
function register(name: string) {
  return createWorkspace(app, options, { name, color: '#000000' });
}

// Opens a workspace and lets its open pass run, which it defers to the next turn of the event loop.
// A connect after it starts exactly one run; one before it could be joined by the pass's own.
async function openAndSettle(id: WorkspaceId) {
  const workspace = await openWorkspace(app, options, id);
  await new Promise((resolve) => setImmediate(resolve));
  return workspace;
}

// rows in the workspace's database, read through a second connection
function countRows(dbPath: string, table: string): number {
  const sqlite = new Database(dbPath, { readonly: true });
  try {
    return (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  } finally {
    sqlite.close();
  }
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-app-'));
});

afterEach(async () => {
  if (app) await closeApp(app);
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('DevBrain — connect, sync and close', () => {
  it('opens a workspace, connects Linear through fetch, syncs it and closes', async () => {
    const fetch = scriptedFetch([
      { body: viewerFixture },
      { body: page1Fixture },
      { body: page2Fixture },
    ]);
    options = { ...WORKSPACE_OPTIONS, cipher: new FakeCipher(), fetch };
    app = await openApp({
      settingsStore: openMemorySettingsStore,
      path: path.join(tmpDir, 'brain'),
      createIfMissing: true,
    });
    const { id } = await register('Work');
    const workspace = await openAndSettle(id);
    const progress = recordSyncProgress(workspace.scope);

    // connecting starts the first sync of its tasks source
    const integration = await connectWithApiKey(workspace.scope, Provider.LINEAR, 'lin_api_test');
    await vi.waitFor(async () => {
      const [status] = workspace.sync.getStatus();
      expect(status).toMatchObject({ running: false, lastError: null });
      expect(status.lastSyncedAt).not.toBeNull();
    });

    // both pages went through the fetch it was given, with the key from the cipher
    expect(fetch.requests).toHaveLength(3);
    expect(fetch.requests[1].headers.authorization).toBe('lin_api_test');
    expect(progress.map((event) => event.pages)).toEqual([1, 2]);
    const { items } = listTasks(workspace.scope);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((task) => task.external?.provider === Provider.LINEAR)).toBe(true);
    expect(items.every((task) => task.external?.state === LinkState.SYNCED)).toBe(true);

    await closeApp(app);
    expect(currentWorkspace(app)).toBeNull();

    // the synced rows and the connection outlive the close
    const reopened = await openWorkspace(app, options, id);
    expect(listTasks(reopened.scope).items).toHaveLength(items.length);
    expect(listIntegrations(reopened.scope.db).map((i) => i.id)).toEqual([integration.id]);
  });

  it('closing mid-sync waits for the run, and nothing is written after it resolves', async () => {
    const provider = createFakeProvider();
    app = await devBrainWith(provider);
    const { id, path: workspacePath } = await register('Work');
    const workspace = await openAndSettle(id);
    let pullStartedAt = 0;
    const pulled = new Promise<void>((resolve) =>
      provider.tasks.script({
        tasks: [issue()],
        delayMs: 200,
        onPull: () => {
          pullStartedAt = performance.now();
          resolve();
        },
      }),
    );
    await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
    await pulled;

    await closeApp(app);
    // close waited for the pull to answer; the page was discarded, and no run is left to write it
    expect(performance.now() - pullStartedAt).toBeGreaterThanOrEqual(195);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(countRows(path.join(workspacePath, 'db.sqlite'), 'tasks')).toBe(0);
  });
});

describe('DevBrain — switching workspaces', () => {
  it("waits for the old workspace's runs to settle before the next one starts syncing", async () => {
    const provider = createFakeProvider();
    app = await devBrainWith(provider);
    const first = await register('First');
    const second = await register('Second');

    const workspace = await openAndSettle(first.id);
    let pullStartedAt = 0;
    const pulled = new Promise<void>((resolve) =>
      provider.tasks.script({
        tasks: [issue()],
        delayMs: 200,
        onPull: () => {
          pullStartedAt = performance.now();
          resolve();
        },
      }),
    );
    await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
    await pulled;

    const opened = await openWorkspace(app, options, second.id);

    // the switch resolved only once the first workspace's pull had answered and its run settled,
    // discarding the page
    expect(performance.now() - pullStartedAt).toBeGreaterThanOrEqual(195);
    expect(currentWorkspace(app)).toBe(opened);
    expect(countRows(path.join(first.path, 'db.sqlite'), 'tasks')).toBe(0);
    // the second workspace has no integration, so nothing else asked the provider for a page
    expect(provider.tasks.pulls).toHaveLength(1);
  });
});

describe('DevBrain — disconnect during a sync', () => {
  it('leaves no rows written by the run after disconnect resolves', async () => {
    const provider = createFakeProvider();
    app = await devBrainWith(provider);
    const { id, path: workspacePath } = await register('Work');
    const workspace = await openAndSettle(id);
    // the first page commits; the second answers after the disconnect has resolved
    const secondPull = new Promise<void>((resolve) =>
      provider.tasks.script(
        { tasks: [issue()], done: false },
        { tasks: [issue()], delayMs: 200, onPull: resolve },
      ),
    );
    const integration = await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
    await secondPull;
    expect(listTasks(workspace.scope).items).toHaveLength(1);

    await disconnect(workspace.scope, integration.id, { keepLocalCopies: false });
    const dbPath = path.join(workspacePath, 'db.sqlite');
    const afterDisconnect = ['tasks', 'external_links', 'external_sources', 'integrations'].map(
      (table) => countRows(dbPath, table),
    );
    expect(afterDisconnect).toEqual([0, 0, 0, 0]);

    // the second page arrives; the aborted run discards it and records nothing
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(workspace.sync.getStatus()).toEqual([]);
    expect(
      ['tasks', 'external_links', 'external_sources', 'integrations'].map((table) =>
        countRows(dbPath, table),
      ),
    ).toEqual([0, 0, 0, 0]);
    expect(provider.tasks.pending).toBe(0);
  });
});

describe('DevBrain — closing', () => {
  it('can be closed twice, and opens a workspace again after', async () => {
    app = await devBrainWith(createFakeProvider());
    const { id } = await register('Work');
    await openAndSettle(id);

    await Promise.all([closeApp(app), closeApp(app)]);
    await closeApp(app);
    expect(currentWorkspace(app)).toBeNull();

    const reopened = await openWorkspace(app, options, id);
    expect(currentWorkspace(app)).toBe(reopened);
    expect(listTasks(reopened.scope).items).toEqual([]);
  });
});

describe('DevBrain — the clock', () => {
  it("stamps the registry and the manifest with the app's, which is each workspace's too", async () => {
    app = await devBrainWith(createFakeProvider());
    let time = new Date('2026-05-04T09:00:00Z');
    app.now = () => time;
    const created = await register('Work');
    expect(getWorkspace(app, created.id).createdAt).toBe(time.getTime());

    time = new Date('2026-05-05T10:00:00Z');
    const workspace = await openAndSettle(created.id);
    expect(getWorkspace(app, created.id)).toMatchObject({
      createdAt: created.createdAt,
      lastOpenedAt: time.getTime(),
    });
    expect(workspace.scope.now()).toBe(time);

    time = new Date('2026-05-06T11:00:00Z');
    expect(workspace.scope.now()).toBe(time);
  });
});
