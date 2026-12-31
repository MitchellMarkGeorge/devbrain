import { defaultWorkspaceSettings } from '@common/types';
import {
  archiveNote,
  archiveProject,
  archiveTask,
  emptyTrash,
  listArchived,
  restoreNote,
  restoreProject,
  restoreTask,
} from '../../archive';
import { createGoogleCalendarProvider } from '../../integrations/providers/google-calendar';
import { deferred, holdNoteReads, recordTaskLinkChanges } from '../utils';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WorkspaceId } from '@common/ids';
import {
  AuthType,
  IntegrationStatus,
  LinkState,
  Provider,
  TaskPriority,
  TaskStatus,
  type WorkspaceInfo,
} from '@common/types';
import type { WorkspaceOptions } from '../../workspace/types';
import { connectNewWorkspace, connectWorkspace, startIndexes } from '../../workspace/connection';
import type { OpenWorkspace } from '../../scope';
import {
  AlreadyArchivedError,
  IntegrationAuthError,
  WorkspaceClosedError,
  WorkspaceMigrationError,
} from '../../shared/errors';
import { migrationsWithExtra, testAppScope, WORKSPACE_OPTIONS } from '../utils';
import Database from 'better-sqlite3';
import { FakeCipher } from '../__mocks__/fake-cipher';
import { createFakeProvider, FAKE_API_KEY, fakeRegistry } from '../sync/fake-provider';
import { runSource } from '../../sync/run';
import { scriptedFetch } from '../integrations/linear/fake-fetch';
import viewerFixture from '../integrations/fixtures/linear/viewer.json';
import { parseDateString, toDateString } from '@common/dates';
import { indexNoteFiles, isSearchBuilt, rebuildSearch, search, searchCounts } from '../../search';
import { countMentions, isMentionsBuilt } from '../../mentions';
import { createEvent, deleteEvent, getEvent, updateEvent, updateOccurrence } from '../../events';
import { createSubtask, createTask, deleteTask, getTask, listTasks, updateTask } from '../../tasks';
import { createProject, deleteProject, getProject, updateProject } from '../../projects';
import {
  createNote,
  deleteNote,
  getNote,
  readNoteContent,
  updateNote,
  updateNoteContent,
} from '../../notes';
import {
  connectWithApiKey,
  connectWithOAuth,
  detachTask,
  disconnect,
  listIntegrations,
  reattachTask,
  reconnect,
} from '../../integrations';

const OPTIONS: WorkspaceOptions = WORKSPACE_OPTIONS;
const app = testAppScope();

// a workspace's SQLite connection, which only its module reaches: drizzle keeps it as `$client`
const sqliteOf = ({ scope }: OpenWorkspace) =>
  (scope.db as unknown as { $client: Database.Database }).$client;

const makeInfo = (
  workspacePath: string,
  overrides: Partial<WorkspaceInfo> = {},
): WorkspaceInfo => ({
  id: 'wsp_test001' as WorkspaceId,
  name: 'Test Workspace',
  color: '#000000',
  path: workspacePath,
  createdAt: Date.now(),
  lastOpenedAt: null,
  lastPage: null,
  settings: defaultWorkspaceSettings(),
  ...overrides,
});

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-workspace-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true });
});

describe('connectNewWorkspace', () => {
  it('creates a db.sqlite file in the workspace directory', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    await workspace.close();
    const stat = await fs.stat(path.join(tmpDir, 'db.sqlite'));
    expect(stat.isFile()).toBe(true);
  });

  it('creates a non-empty db.sqlite file (migrations have run)', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    await workspace.close();
    const stat = await fs.stat(path.join(tmpDir, 'db.sqlite'));
    expect(stat.size).toBeGreaterThan(0);
  });

  it('exposes the provided workspace info', async () => {
    const info = makeInfo(tmpDir);
    const workspace = await connectNewWorkspace(app, OPTIONS, info);
    expect(workspace.scope.info).toBe(info);
    await workspace.close();
  });

  it('preserves all info fields on the info property', async () => {
    const info = makeInfo(tmpDir, {
      id: 'wsp_custom1' as WorkspaceId,
      name: 'Custom Name',
      color: '#ff0000',
      lastOpenedAt: 1_700_000_000_000,
    });
    const workspace = await connectNewWorkspace(app, OPTIONS, info);
    expect(workspace.scope.info.id).toBe('wsp_custom1');
    expect(workspace.scope.info.name).toBe('Custom Name');
    expect(workspace.scope.info.color).toBe('#ff0000');
    expect(workspace.scope.info.lastOpenedAt).toBe(1_700_000_000_000);
    await workspace.close();
  });

  it('throws when a database already exists at the workspace path', async () => {
    const info = makeInfo(tmpDir);
    const first = await connectNewWorkspace(app, OPTIONS, info);
    await first.close();
    await expect(connectNewWorkspace(app, OPTIONS, info)).rejects.toThrow(/already exists/);
  });
});

describe('connectWorkspace', () => {
  it('opens an existing workspace', async () => {
    const info = makeInfo(tmpDir);
    const created = await connectNewWorkspace(app, OPTIONS, info);
    await created.close();

    const opened = await connectWorkspace(app, OPTIONS, info);
    expect(opened.scope.info).toMatchObject({ id: info.id, name: info.name });
    await opened.close();
  });

  it('preserves all info fields when opening', async () => {
    const info = makeInfo(tmpDir, {
      id: 'wsp_opentest' as WorkspaceId,
      name: 'Open Test',
      color: '#00ff00',
    });
    const created = await connectNewWorkspace(app, OPTIONS, info);
    await created.close();

    const opened = await connectWorkspace(app, OPTIONS, info);
    expect(opened.scope.info.id).toBe('wsp_opentest');
    expect(opened.scope.info.name).toBe('Open Test');
    expect(opened.scope.info.color).toBe('#00ff00');
    await opened.close();
  });

  it('creates a db.sqlite.backup file on open', async () => {
    const info = makeInfo(tmpDir);
    const created = await connectNewWorkspace(app, OPTIONS, info);
    await created.close();

    const opened = await connectWorkspace(app, OPTIONS, info);
    await opened.close();

    const stat = await fs.stat(path.join(tmpDir, 'db.sqlite.backup'));
    expect(stat.isFile()).toBe(true);
  });

  it('backup file is non-empty', async () => {
    const info = makeInfo(tmpDir);
    const created = await connectNewWorkspace(app, OPTIONS, info);
    await created.close();

    const opened = await connectWorkspace(app, OPTIONS, info);
    await opened.close();

    const stat = await fs.stat(path.join(tmpDir, 'db.sqlite.backup'));
    expect(stat.size).toBeGreaterThan(0);
  });

  it('overwrites an existing backup on repeated opens', async () => {
    const info = makeInfo(tmpDir);
    const first = await connectNewWorkspace(app, OPTIONS, info);
    await first.close();

    // First open creates the backup
    const second = await connectWorkspace(app, OPTIONS, info);
    await second.close();

    const firstBackupStat = await fs.stat(path.join(tmpDir, 'db.sqlite.backup'));
    const firstBackupMtime = firstBackupStat.mtimeMs;

    // Small delay to ensure mtime would differ if re-created
    await new Promise((r) => setTimeout(r, 10));

    // Second open should overwrite the backup without throwing
    const third = await connectWorkspace(app, OPTIONS, info);
    await third.close();

    await expect(fs.stat(path.join(tmpDir, 'db.sqlite.backup'))).resolves.toBeDefined();
    // mtime should be updated (or at worst equal) — just confirm no throw
    const secondBackupStat = await fs.stat(path.join(tmpDir, 'db.sqlite.backup'));
    expect(secondBackupStat.mtimeMs).toBeGreaterThanOrEqual(firstBackupMtime);
  });

  it('throws when no database exists at the workspace path', async () => {
    await expect(connectWorkspace(app, OPTIONS, makeInfo(tmpDir))).rejects.toMatchObject({
      code: 'workspace_data_missing',
      message: expect.stringMatching(/No workspace database found/),
    });
  });

  it('a created-then-closed workspace can be re-opened', async () => {
    const info = makeInfo(tmpDir);
    const created = await connectNewWorkspace(app, OPTIONS, info);
    await created.close();

    const opened = await connectWorkspace(app, OPTIONS, info);
    expect(opened.scope.info.id).toBe(info.id);
    await opened.close();
  });
});

describe('OpenWorkspace.close', () => {
  it('closes the SQLite connection without throwing', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    await expect(workspace.close()).resolves.toBeUndefined();
  });

  it('calling close() a second time does not throw', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    await workspace.close();
    // better-sqlite3 silently no-ops on double-close
    await expect(workspace.close()).resolves.toBeUndefined();
  });

  // a save writes the note's file, then its row: closing between the two left the file ahead of
  // the row and of search, for good
  it('waits for a note content save in flight, so the row and search match the file', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    const note = await createNote(workspace.scope, { title: 'Plan', content: 'old' });

    const saving = updateNoteContent(workspace.scope, note.id, 'written in flight');
    const closing = workspace.close();
    await expect(saving).resolves.toMatchObject({ id: note.id });
    await closing;

    const reopened = await connectWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      expect(await readNoteContent(reopened.scope, note.id)).toBe('written in flight');
      expect(getNote(reopened.scope.db, note.id).preview).toBe('written in flight');
      expect(search(reopened.scope, { query: 'flight', entityType: [] })).toHaveLength(1);
    } finally {
      await reopened.close();
    }
  });
});

describe('Workspace — WAL', () => {
  function journalMode(dbPath: string): string {
    const sqlite = new Database(dbPath, { readonly: true });
    try {
      return sqlite.pragma('journal_mode', { simple: true }) as string;
    } finally {
      sqlite.close();
    }
  }

  it('creates and opens the database in WAL mode', async () => {
    const info = makeInfo(tmpDir);
    const created = await connectNewWorkspace(app, OPTIONS, info);
    await created.close();
    expect(journalMode(path.join(tmpDir, 'db.sqlite'))).toBe('wal');

    const opened = await connectWorkspace(app, OPTIONS, info);
    await opened.close();
    expect(journalMode(path.join(tmpDir, 'db.sqlite'))).toBe('wal');
  });

  it('the backup taken on open includes writes still in the WAL', async () => {
    const info = makeInfo(tmpDir);
    const created = await connectNewWorkspace(app, OPTIONS, info);
    await created.close();

    // another connection writes and stays open, so its write is in the WAL, not the main file
    const dbPath = path.join(tmpDir, 'db.sqlite');
    const writer = new Database(dbPath);
    try {
      writer
        .prepare(
          `INSERT INTO projects (id, title, due_date) VALUES ('prj_inwal', 'In WAL', '2026-12-01')`,
        )
        .run();
      expect((await fs.stat(`${dbPath}-wal`)).size).toBeGreaterThan(0);

      const opened = await connectWorkspace(app, OPTIONS, info);
      await opened.close();
    } finally {
      writer.close();
    }

    const backup = new Database(path.join(tmpDir, 'db.sqlite.backup'), { readonly: true });
    try {
      expect(backup.prepare(`SELECT title FROM projects`).pluck().all()).toEqual(['In WAL']);
      expect(backup.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      backup.close();
    }
  });
});

describe('OpenWorkspace.close — sync', () => {
  it('closing mid-sync waits for the run, writes nothing and does not throw', async () => {
    const info = makeInfo(tmpDir);
    const provider = createFakeProvider();
    const options = { ...OPTIONS, cipher: new FakeCipher(), providers: fakeRegistry(provider) };
    const workspace = await connectNewWorkspace(app, options, info);
    workspace.sync.start();

    // connecting starts the initial sync; the provider answers after the close has begun
    let pullStartedAt = 0;
    provider.tasks.script({
      tasks: [issue()],
      delayMs: 50,
      onPull: () => {
        pullStartedAt = performance.now();
      },
    });
    await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(provider.tasks.pulls).toHaveLength(1);

    await expect(workspace.close()).resolves.toBeUndefined();
    // close waited for the pull to answer before closing SQLite
    expect(performance.now() - pullStartedAt).toBeGreaterThanOrEqual(45);
    // anything still running would have thrown "database is closed" by now
    await new Promise((resolve) => setTimeout(resolve, 100));

    const reopened = await connectWorkspace(app, options, info);
    try {
      expect(listTasks(reopened.scope).items).toEqual([]);
      const [integration] = listIntegrations(reopened.scope.db);
      expect(integration.sources[0]).toMatchObject({ lastSyncedAt: null, lastError: null });
    } finally {
      await reopened.close();
    }
  });

  it('closing while Linear is not answering cancels the request and returns at once', async () => {
    const info = makeInfo(tmpDir);
    // connecting reads the viewer; the sync it starts then waits on a request that never answers
    const fetch = scriptedFetch([{ body: viewerFixture }, { hang: true }]);
    const workspace = await connectNewWorkspace(
      app,
      { ...OPTIONS, cipher: new FakeCipher(), fetch },
      info,
    );
    workspace.sync.start();
    await connectWithApiKey(workspace.scope, Provider.LINEAR, 'lin_api_test');
    await vi.waitFor(() => expect(fetch.requests).toHaveLength(2));

    const startedAt = performance.now();
    await workspace.close();

    // without the run's signal on the request, close would wait out the 30-second timeout
    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(fetch.requests[1].signal?.aborted).toBe(true);
  });

  // the sign-in's signal aborts with the runs', not once they have settled
  it('closing during a run stops a sign-in at once', async () => {
    const provider = createFakeProvider();
    const google = createGoogleCalendarProvider({
      fetch,
      client: { clientId: 'test-client', clientSecret: 'test-secret' },
    });
    const browser = vi.fn(async () => {});
    const workspace = await connectNewWorkspace(
      app,
      {
        ...OPTIONS,
        cipher: new FakeCipher(),
        openExternal: browser,
        providers: new Map([...fakeRegistry(provider), [Provider.GOOGLE_CALENDAR, google]]),
      },
      makeInfo(tmpDir),
    );
    workspace.sync.start();
    const signIn = connectWithOAuth(workspace.scope, Provider.GOOGLE_CALENDAR);
    const rejected = expect(signIn).rejects.toBeInstanceOf(WorkspaceClosedError);
    await vi.waitFor(() => expect(browser).toHaveBeenCalledOnce());
    // the run goes on waiting on a provider that ignores cancellation
    provider.tasks.script({ tasks: [issue()], delayMs: 250 });
    const { sources } = await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
    await vi.waitFor(() => expect(provider.tasks.pulls).toHaveLength(1));

    const closing = workspace.close();
    await rejected;
    expect(workspace.scope.jobs.isRunning(`sync:${sources[0].id}`)).toBe(true);
    expect(sqliteOf(workspace).open).toBe(true);

    await closing;
    expect(sqliteOf(workspace).open).toBe(false);
  });

  it("logs a listener that throws on a page with the page's source", async () => {
    const provider = createFakeProvider();
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const workspace = await connectNewWorkspace(
      app,
      {
        ...OPTIONS,
        cipher: new FakeCipher(),
        providers: fakeRegistry(provider),
        logger,
      },
      makeInfo(tmpDir),
    );
    try {
      const integration = await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
      const [{ id: sourceId }] = integration.sources;
      workspace.scope.changes.add((change) => {
        if (change.area === 'task') throw new TypeError('listener bug with "Secret title"');
        if (change.area === 'sync' && change.type === 'progress') {
          throw new TypeError('listener bug with "Secret title"');
        }
      });
      provider.tasks.script({ tasks: [issue()] });
      await runSource(workspace.scope, sourceId);
      createTask(workspace.scope, { title: 'Local' });

      expect(logger.error.mock.calls).toEqual([
        [`Workspace change listener threw source=${sourceId} error=TypeError`],
        ['Workspace change listener threw error=TypeError'],
      ]);
    } finally {
      await workspace.close();
    }
  });

  it('closing an idle started workspace leaves no timers behind', async () => {
    vi.useFakeTimers();
    try {
      const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
      workspace.sync.start();
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      await workspace.close();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Workspace — disconnect', () => {
  it('drops the items a disconnect deleted from search', async () => {
    const provider = createFakeProvider();
    const workspace = await connectNewWorkspace(
      app,
      {
        ...OPTIONS,
        cipher: new FakeCipher(),
        providers: fakeRegistry(provider),
      },
      makeInfo(tmpDir),
    );
    try {
      workspace.sync.start();
      provider.tasks.script({ tasks: [issue()] });
      const integration = await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
      const found = () => search(workspace.scope, { query: 'Issue', entityType: ['task'] });
      await vi.waitFor(() => expect(found()).toHaveLength(1));

      await disconnect(workspace.scope, integration.id, { keepLocalCopies: false });

      expect(found()).toEqual([]);
    } finally {
      await workspace.close();
    }
  });
});

describe('Workspace — detach', () => {
  it('detaches, renames and reattaches a task, keeping search up to date', async () => {
    const provider = createFakeProvider();
    const workspace = await connectNewWorkspace(
      app,
      {
        ...OPTIONS,
        cipher: new FakeCipher(),
        providers: fakeRegistry(provider),
      },
      makeInfo(tmpDir),
    );
    try {
      workspace.sync.start();
      const item = issue();
      provider.tasks.script({ tasks: [item] });
      await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
      const found = (query: string) =>
        search(workspace.scope, { query, entityType: ['task'] }).map(({ entity }) => entity.id);
      await vi.waitFor(() => expect(found('Issue')).toHaveLength(1));
      const [{ id }] = listTasks(workspace.scope).items;
      const changes = recordTaskLinkChanges(workspace.scope);

      const detached = detachTask(workspace.scope, id);
      updateTask(workspace.scope, id, { title: 'Mine' });

      expect(detached.external?.state).toBe(LinkState.DETACHED);
      expect(found('Mine')).toEqual([id]);
      expect(found('Issue')).toEqual([]);

      provider.tasks.respondToLookup = () => ({ tasks: [{ ...item, title: 'Issue renamed' }] });
      const reattached = await reattachTask(workspace.scope, id);

      // Linear's copy overwrites the local one, in the index too
      expect(reattached).toMatchObject({ title: 'Issue renamed', external: { state: 'synced' } });
      expect(found('renamed')).toEqual([id]);
      expect(found('Mine')).toEqual([]);
      expect(changes.map((change) => change.type)).toEqual(['detached', 'reattached']);
    } finally {
      await workspace.close();
    }
  });

  it('moves the integration to needs_reauth when Linear rejects a reattach, aborting its runs', async () => {
    const provider = createFakeProvider();
    const workspace = await connectNewWorkspace(
      app,
      {
        ...OPTIONS,
        cipher: new FakeCipher(),
        providers: fakeRegistry(provider),
      },
      makeInfo(tmpDir),
    );
    try {
      workspace.sync.start();
      provider.tasks.script({ tasks: [issue()] });
      const integration = await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
      const found = (query: string) =>
        search(workspace.scope, { query, entityType: ['task'] }).map(({ entity }) => entity.id);
      await vi.waitFor(() => expect(found('Issue')).toHaveLength(1));
      const [{ id }] = listTasks(workspace.scope).items;
      detachTask(workspace.scope, id);
      provider.tasks.respondToLookup = () => {
        throw new IntegrationAuthError('Linear rejected the credentials');
      };

      // a run is waiting on Linear when the reattach is rejected
      const pulling = deferred<void>();
      provider.tasks.script({
        tasks: [{ ...issue(), externalId: 'issue-2', key: 'ENG-2', title: 'Late' }],
        delayMs: 50,
        onPull: () => pulling.resolve(),
      });
      const run = workspace.sync.syncNow(integration.sources[0].id);
      await pulling.promise;

      await expect(reattachTask(workspace.scope, id)).rejects.toThrow(IntegrationAuthError);

      const [stored] = listIntegrations(workspace.scope.db);
      expect(stored.status).toBe(IntegrationStatus.NEEDS_REAUTH);
      expect(getTask(workspace.scope, id).external?.state).toBe(LinkState.DETACHED);
      // the run was aborted, so the page it was waiting on is never written
      await run;
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(found('Late')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });
});

describe('Workspace — search', () => {
  it('keeps a note trashed while its content was saving out of the index', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes', content: 'first' });
      const save = updateNoteContent(workspace.scope, note.id, 'zebra crossing');
      archiveNote(workspace.scope, note.id);
      await save.catch(() => undefined);

      expect(searchCounts(workspace.scope.db, 'zebra').note).toBe(0);
      expect(searchCounts(workspace.scope.db, 'Minutes').note).toBe(0);
    } finally {
      await workspace.close();
    }
  });

  it("indexes the user's own tasks, projects and notes as they are written", async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const found = (query: string) =>
        search(workspace.scope, { query, entityType: ['task', 'project', 'note'] }).map(
          ({ entity }) => entity.id,
        );

      const project = createProject(workspace.scope, {
        title: 'Apollo',
        dueDate: toDateString(new Date()),
      });
      const task = createTask(workspace.scope, {
        title: 'Draft',
        dueDate: toDateString(new Date()),
      });
      const note = await createNote(workspace.scope, { title: 'Minutes' });
      expect(found('Minutes')).toEqual([note.id]);
      expect(found('Apollo')).toEqual([project.id]);
      expect(found('Draft')).toEqual([task.id]);

      updateProject(workspace.scope, project.id, { description: 'lunar' });
      updateTask(workspace.scope, task.id, { title: 'Final' });
      await updateNoteContent(workspace.scope, note.id, 'first');
      await updateNoteContent(workspace.scope, note.id, 'second **bold**');
      updateNote(workspace.scope, note.id, { title: 'Agenda' });

      expect(found('lunar')).toEqual([project.id]);
      expect(found('Final')).toEqual([task.id]);
      expect(found('Draft')).toEqual([]);
      // the last content wins, and a rename keeps it
      expect(found('second')).toEqual([note.id]);
      expect(found('first')).toEqual([]);
      expect(found('Agenda')).toEqual([note.id]);
      expect(found('Minutes')).toEqual([]);
      expect(search(workspace.scope, { query: 'bold', entityType: ['note'] })).toMatchObject([
        { body: 'second <b>bold</b>' },
      ]);
    } finally {
      await workspace.close();
    }
  });
});

describe('Workspace — search of a repeating event', () => {
  // a weekly 1:1, Mondays 14:00Z
  const MONDAY = new Date('2026-10-05T14:00:00.000Z');
  const week = (n: number) => new Date(MONDAY.getTime() + n * 7 * 86_400_000);

  it('finds a series once, and an edited meeting only while its text differs', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const found = (query: string) =>
        search(workspace.scope, { query, entityType: ['event'] })
          .map(({ entity }) => entity.id)
          .sort();
      const series = createEvent(workspace.scope, {
        title: 'Mitchell / Jesse 1:1',
        startAt: MONDAY,
        endAt: new Date(MONDAY.getTime() + 30 * 60_000),
        recurrenceRule: 'RRULE:FREQ=WEEKLY',
      });
      // unedited meetings aren't indexed: one result
      expect(found('Jesse')).toEqual([series.id]);

      // moved, with the series' text: no result of its own
      const moved = updateOccurrence(
        workspace.scope,
        { seriesId: series.id, originalStartAt: week(1) },
        'this',
        {
          startAt: new Date(week(1).getTime() + 3_600_000),
          endAt: new Date(week(1).getTime() + 5_400_000),
        },
      );
      expect(moved.seriesId).toBe(series.id);
      expect(found('Jesse')).toEqual([series.id]);

      // renamed: a result of its own
      const review = updateOccurrence(
        workspace.scope,
        { seriesId: series.id, originalStartAt: week(2) },
        'this',
        { title: 'Mitchell / Jesse 1:1 – performance review' },
      );
      expect(found('Jesse')).toEqual([series.id, review.id].sort());
      expect(found('performance')).toEqual([review.id]);

      // the series renamed: every meeting takes the new title, as in Google Calendar, the renamed
      // one too, so none is a result of its own
      updateEvent(workspace.scope, series.id, { title: 'Weekly 1:1' });
      expect(getEvent(workspace.scope.db, moved.id).title).toBe('Weekly 1:1');
      expect(getEvent(workspace.scope.db, review.id).title).toBe('Weekly 1:1');
      expect(found('Weekly')).toEqual([series.id]);
      expect(found('performance')).toEqual([]);

      // a title of its own: a result of its own
      updateEvent(workspace.scope, moved.id, { title: 'Weekly 1:1, moved' });
      expect(found('moved')).toEqual([moved.id]);

      // given the series' title again, it leaves search
      updateEvent(workspace.scope, moved.id, { title: 'Weekly 1:1' });
      expect(found('Weekly')).toEqual([series.id]);

      // a rebuild agrees
      await rebuildSearch(workspace.scope);
      expect(found('Weekly')).toEqual([series.id]);
      expect(found('moved')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });
});

describe('Workspace — concurrent note saves', () => {
  it('indexes the last of many parallel saves to one note', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes' });
      const words = Array.from({ length: 20 }, (_, i) => `word${String(i).padStart(2, '0')}`);

      await Promise.all(words.map((w) => updateNoteContent(workspace.scope, note.id, w)));

      const found = (query: string) =>
        search(workspace.scope, { query, entityType: ['note'] }).map(({ entity }) => entity.id);
      const last = words[words.length - 1];
      expect(found(last)).toEqual([note.id]);
      for (const w of words.slice(0, -1)) expect(found(w)).toEqual([]);
      expect(getNote(workspace.scope.db, note.id).preview).toBe(last);
    } finally {
      await workspace.close();
    }
  });
});

// the ids the search finds for `query`, across every entity type, sorted
function searchIds(workspace: OpenWorkspace, query: string) {
  return search(workspace.scope, { query, entityType: ['task', 'project', 'note', 'event'] })
    .map(({ entity }) => entity.id)
    .sort();
}

describe('Workspace — search of events', () => {
  it('indexes local events as they are created and updated, and drops them when deleted', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const startAt = new Date('2026-06-10T10:00:00.000Z');
      const endAt = new Date('2026-06-10T11:00:00.000Z');
      const event = createEvent(workspace.scope, {
        title: 'Standup',
        description: 'daily sync',
        startAt,
        endAt,
      });
      const other = createEvent(workspace.scope, { title: 'Standup two', startAt, endAt });
      expect(searchIds(workspace, 'Standup')).toEqual([event.id, other.id].sort());
      expect(searchIds(workspace, 'daily')).toEqual([event.id]);

      updateEvent(workspace.scope, event.id, { title: 'Retro', description: 'monthly' });
      expect(searchIds(workspace, 'Retro')).toEqual([event.id]);
      expect(searchIds(workspace, 'monthly')).toEqual([event.id]);
      expect(searchIds(workspace, 'daily')).toEqual([]);
      expect(searchIds(workspace, 'Standup')).toEqual([other.id]);

      deleteEvent(workspace.scope, event.id);
      expect(searchIds(workspace, 'Retro')).toEqual([]);
      expect(searchIds(workspace, 'Standup')).toEqual([other.id]);
    } finally {
      await workspace.close();
    }
  });
});

describe('Workspace — permanent delete', () => {
  it('keeps a deleted task and its subtasks out of search, and unlinks its task note', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const dueDate = parseDateString('2026-12-01');
      const task = createTask(workspace.scope, { title: 'Doomed parent', dueDate });
      const sub = createSubtask(workspace.scope, task.id, { title: 'Doomed child' });
      const kept = createTask(workspace.scope, { title: 'Doomed survivor', dueDate });
      const note = await createNote(workspace.scope, { title: 'Notes', linkedTaskId: task.id });
      expect(searchIds(workspace, 'Doomed')).toEqual([task.id, sub.id, kept.id].sort());
      // deleting is only from the trash
      expect(() => deleteTask(workspace.scope, task.id)).toThrow(/not archived/);
      archiveTask(workspace.scope, task.id);

      deleteTask(workspace.scope, task.id);
      await rebuildSearch(workspace.scope);

      expect(searchIds(workspace, 'Doomed')).toEqual([kept.id]);
      // the workspace's connection enforces foreign keys: the note's link was set null; it went to
      // the trash with the task and comes back on its own
      restoreNote(workspace.scope, note.id);
      expect(getNote(workspace.scope.db, note.id).linkedTaskId).toBeNull();
    } finally {
      await workspace.close();
    }
  });

  it('keeps a deleted project out of search; its tasks come back from the trash without it', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const dueDate = parseDateString('2026-12-01');
      const project = createProject(workspace.scope, { title: 'Doomed project', dueDate });
      const task = createTask(workspace.scope, {
        title: 'Doomed task',
        dueDate,
        projectId: project.id,
      });

      archiveProject(workspace.scope, project.id);

      deleteProject(workspace.scope, project.id);
      restoreTask(workspace.scope, task.id);

      expect(searchIds(workspace, 'Doomed')).toEqual([task.id]);
      expect(getTask(workspace.scope, task.id).projectId).toBeNull();
    } finally {
      await workspace.close();
    }
  });

  it('keeps a deleted note out of search and removes its file', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Doomed note' });
      await updateNoteContent(workspace.scope, note.id, 'secret body');
      expect(searchIds(workspace, 'secret')).toEqual([note.id]);
      archiveNote(workspace.scope, note.id);

      await deleteNote(workspace.scope, note.id);

      expect(searchIds(workspace, 'secret')).toEqual([]);
      expect(searchIds(workspace, 'Doomed')).toEqual([]);
      expect(await fs.readdir(path.join(tmpDir, 'notes'))).toEqual([]);
      // a rebuild finds nothing of them either
      await rebuildSearch(workspace.scope);
      expect(searchIds(workspace, 'Doomed')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });

  it('empties the trash in one transaction, then removes the note files', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const dueDate = parseDateString('2026-12-01');
      const project = createProject(workspace.scope, { title: 'Doomed project', dueDate });
      const task = createTask(workspace.scope, { title: 'Doomed task', dueDate });
      const sub = createSubtask(workspace.scope, task.id, { title: 'Doomed sub' });
      const note = await createNote(workspace.scope, { title: 'Doomed note' });
      const kept = createTask(workspace.scope, {
        title: 'Doomed survivor',
        dueDate,
        projectId: project.id,
      });
      const keptNote = await createNote(workspace.scope, { title: 'Kept', linkedTaskId: task.id });
      archiveProject(workspace.scope, project.id);
      archiveTask(workspace.scope, task.id);
      archiveNote(workspace.scope, note.id);
      // they went to the trash with the project and the task; restored, they stay
      restoreTask(workspace.scope, kept.id);
      restoreNote(workspace.scope, keptNote.id);
      const changes: string[] = [];
      workspace.scope.changes.add((change) => changes.push(`${change.area} ${change.type}`));

      const result = await emptyTrash(workspace.scope);

      expect({ ...result, taskIds: result.taskIds.sort() }).toEqual({
        taskIds: [task.id, sub.id].sort(),
        projectIds: [project.id],
        noteIds: [note.id],
        keptTaskIds: [],
        filesNotRemoved: [],
      });
      // one change, from the archive
      expect(changes).toEqual(['archive emptied']);
      expect(listArchived(workspace.scope.db).items).toEqual([]);
      expect(searchIds(workspace, 'Doomed')).toEqual([kept.id]);
      expect(getTask(workspace.scope, kept.id).projectId).toBeNull();
      expect(getNote(workspace.scope.db, keptNote.id).linkedTaskId).toBeNull();
      expect(await fs.readdir(path.join(tmpDir, 'notes'))).toEqual([`${keptNote.id}.md`]);

      // an empty trash deletes nothing and says nothing
      expect(await emptyTrash(workspace.scope)).toEqual({
        taskIds: [],
        projectIds: [],
        noteIds: [],
        keptTaskIds: [],
        filesNotRemoved: [],
      });
      expect(changes).toHaveLength(1);
    } finally {
      await workspace.close();
    }
  });

  it('keeps going when a note file cannot be removed', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const dueDate = parseDateString('2026-12-01');
      const task = createTask(workspace.scope, { title: 'Doomed task', dueDate });
      const stuck = await createNote(workspace.scope, { title: 'Stuck' });
      const gone = await createNote(workspace.scope, { title: 'Gone' });
      archiveTask(workspace.scope, task.id);
      archiveNote(workspace.scope, stuck.id);
      archiveNote(workspace.scope, gone.id);

      // a non-empty folder where the file was: removing it fails
      const stuckFile = path.join(tmpDir, 'notes', `${stuck.id}.md`);
      await fs.rm(stuckFile);
      await fs.mkdir(stuckFile);
      await fs.writeFile(path.join(stuckFile, 'x'), '');

      expect(await emptyTrash(workspace.scope)).toMatchObject({
        taskIds: [task.id],
        filesNotRemoved: [stuck.id],
      });
      expect(listArchived(workspace.scope.db).items).toEqual([]);
      expect(fsSync.existsSync(path.join(tmpDir, 'notes', `${gone.id}.md`))).toBe(false);
    } finally {
      await workspace.close();
    }
  });

  it("deletes only the user's copy of a detached Linear task; sync brings the issue back as new", async () => {
    const provider = createFakeProvider();
    const workspace = await connectNewWorkspace(
      app,
      {
        ...OPTIONS,
        cipher: new FakeCipher(),
        providers: fakeRegistry(provider),
      },
      makeInfo(tmpDir),
    );
    try {
      workspace.sync.start();
      const item = issue();
      provider.tasks.script({ tasks: [item] });
      const integration = await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
      const sourceId = integration.sources[0].id;
      await vi.waitFor(() => expect(listTasks(workspace.scope).items).toHaveLength(1));
      const [{ id }] = listTasks(workspace.scope).items;

      // a synced task can't be put in the trash; detached, it can
      expect(() => archiveTask(workspace.scope, id)).toThrow(/read-only/);
      detachTask(workspace.scope, id);
      archiveTask(workspace.scope, id);
      deleteTask(workspace.scope, id);

      // still assigned, and edited in Linear since
      const updatedAt = new Date('2026-10-02T12:00:00Z');
      const fresh = { ...item, externalId: 'issue-2', key: 'ENG-2', title: 'Fresh', updatedAt };
      provider.tasks.script({ tasks: [{ ...item, title: 'Edited', updatedAt }, fresh] });
      await workspace.sync.syncNow(sourceId);

      const titles = listTasks(workspace.scope).items.map((task) => task.title);
      expect(titles.sort()).toEqual(['Edited', 'Fresh']);
      const [edited] = listTasks(workspace.scope).items.filter((task) => task.title === 'Edited');
      expect(edited.id).not.toBe(id);
      expect(edited.external?.state).toBe(LinkState.SYNCED);
      expect(searchIds(workspace, 'Edited')).toEqual([edited.id]);
    } finally {
      await workspace.close();
    }
  });
});

describe('Workspace — search of archived and restored rows', () => {
  it('archiving drops a project, its tasks and their notes; restoring brings them back', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const project = createProject(workspace.scope, {
        title: 'Apollo',
        dueDate: toDateString(new Date()),
      });
      const task = createTask(workspace.scope, {
        title: 'Apollo launch',
        dueDate: toDateString(new Date()),
        projectId: project.id,
      });
      const subtask = createSubtask(workspace.scope, task.id, { title: 'Apollo fuel' });
      const projectNote = await createNote(workspace.scope, {
        title: 'Apollo plan',
        projectId: project.id,
      });
      const taskNote = await createNote(workspace.scope, {
        title: 'Log',
        linkedTaskId: subtask.id,
      });
      await updateNoteContent(workspace.scope, taskNote.id, 'Apollo **telemetry**');
      const other = createTask(workspace.scope, {
        title: 'Apollo other',
        dueDate: toDateString(new Date()),
      });
      const all = [project.id, task.id, subtask.id, projectNote.id, taskNote.id, other.id].sort();
      expect(searchIds(workspace, 'Apollo')).toEqual(all);

      archiveProject(workspace.scope, project.id);
      expect(searchIds(workspace, 'Apollo')).toEqual([other.id]);
      expect(searchIds(workspace, 'telemetry')).toEqual([]);

      restoreProject(workspace.scope, project.id);
      // tasks and projects are back at once; notes once their files are read
      expect(searchIds(workspace, 'Apollo')).toEqual(
        [project.id, task.id, subtask.id, other.id].sort(),
      );
      await vi.waitFor(() => expect(searchIds(workspace, 'Apollo')).toEqual(all));
      expect(searchIds(workspace, 'telemetry')).toEqual([taskNote.id]);
    } finally {
      await workspace.close();
    }
  });

  it('archiving drops a task, its subtree and their notes; restoring brings them back', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const task = createTask(workspace.scope, {
        title: 'Draft',
        dueDate: toDateString(new Date()),
      });
      const subtask = createSubtask(workspace.scope, task.id, { title: 'Draft intro' });
      const note = await createNote(workspace.scope, {
        title: 'Draft notes',
        linkedTaskId: subtask.id,
      });
      const other = createTask(workspace.scope, {
        title: 'Draft other',
        dueDate: toDateString(new Date()),
      });
      const all = [task.id, subtask.id, note.id, other.id].sort();
      expect(searchIds(workspace, 'Draft')).toEqual(all);

      archiveTask(workspace.scope, task.id);
      expect(searchIds(workspace, 'Draft')).toEqual([other.id]);

      restoreTask(workspace.scope, task.id);
      expect(searchIds(workspace, 'Draft')).toEqual([task.id, subtask.id, other.id].sort());
      await vi.waitFor(() => expect(searchIds(workspace, 'Draft')).toEqual(all));
    } finally {
      await workspace.close();
    }
  });

  it('archiving and restoring a note re-indexes its content from its file', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes' });
      await updateNoteContent(workspace.scope, note.id, 'quarterly');
      // renamed after the file was written: the restored entry takes the row's title
      updateNote(workspace.scope, note.id, { title: 'Agenda' });
      expect(searchIds(workspace, 'quarterly')).toEqual([note.id]);

      archiveNote(workspace.scope, note.id);
      expect(searchIds(workspace, 'quarterly')).toEqual([]);
      expect(searchIds(workspace, 'Agenda')).toEqual([]);

      restoreNote(workspace.scope, note.id);
      await vi.waitFor(() => expect(searchIds(workspace, 'quarterly')).toEqual([note.id]));
      expect(searchIds(workspace, 'Agenda')).toEqual([note.id]);
      expect(searchIds(workspace, 'Minutes')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });

  it('a write to an archived task or project is refused, and lands in search once restored', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const project = createProject(workspace.scope, {
        title: 'Apollo',
        dueDate: toDateString(new Date()),
      });
      const task = createTask(workspace.scope, {
        title: 'Draft',
        dueDate: toDateString(new Date()),
      });
      archiveProject(workspace.scope, project.id);
      archiveTask(workspace.scope, task.id);

      expect(() => updateProject(workspace.scope, project.id, { description: 'lunar' })).toThrow(
        AlreadyArchivedError,
      );
      expect(() => updateTask(workspace.scope, task.id, { description: 'lunar' })).toThrow(
        AlreadyArchivedError,
      );

      expect(searchIds(workspace, 'lunar')).toEqual([]);
      restoreProject(workspace.scope, project.id);
      restoreTask(workspace.scope, task.id);
      updateProject(workspace.scope, project.id, { description: 'lunar' });
      updateTask(workspace.scope, task.id, { description: 'lunar' });
      expect(searchIds(workspace, 'lunar')).toEqual([project.id, task.id].sort());
    } finally {
      await workspace.close();
    }
  });

  it('a note archived again while its restore is read stays out of search', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes' });
      archiveNote(workspace.scope, note.id);

      restoreNote(workspace.scope, note.id);
      archiveNote(workspace.scope, note.id);
      await workspace.close();

      const reopened = await connectWorkspace(app, OPTIONS, makeInfo(tmpDir));
      try {
        expect(searchIds(reopened, 'Minutes')).toEqual([]);
      } finally {
        await reopened.close();
      }
    } finally {
      await workspace.close();
    }
  });

  it('a content write while a restored note is read keeps its newer content', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes' });
      await updateNoteContent(workspace.scope, note.id, 'older');

      // the file holds "older"; an edit indexed before the read finishes is newer than it
      const files = holdNoteReads();
      const indexing = indexNoteFiles(workspace.scope, [note.id]);
      await updateNoteContent(workspace.scope, note.id, 'newer');
      files.release();
      await indexing;

      expect(searchIds(workspace, 'newer')).toEqual([note.id]);
      expect(searchIds(workspace, 'older')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });

  it('a note renamed while its restore is read is found by its new title and its content', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes', content: 'quarterly' });
      archiveNote(workspace.scope, note.id);

      // the rename finds no entry to change, so the read has to index the note
      const files = holdNoteReads();
      restoreNote(workspace.scope, note.id);
      updateNote(workspace.scope, note.id, { title: 'Agenda' });
      expect(searchIds(workspace, 'quarterly')).toEqual([]);
      files.release();

      await vi.waitFor(() => expect(searchIds(workspace, 'quarterly')).toEqual([note.id]));
      expect(searchIds(workspace, 'Agenda')).toEqual([note.id]);
      expect(searchIds(workspace, 'Minutes')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });

  it('closing waits for restored notes to be indexed', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    const note = await createNote(workspace.scope, { title: 'Minutes' });
    archiveNote(workspace.scope, note.id);
    restoreNote(workspace.scope, note.id);
    await workspace.close();

    const reopened = await connectWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      expect(searchIds(reopened, 'Minutes')).toEqual([note.id]);
    } finally {
      await reopened.close();
    }
  });

  it("writes search in the archive's transaction", async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    // private, but it is the connection the archive's transaction runs on
    const sqlite = sqliteOf(workspace);
    try {
      const task = createTask(workspace.scope, {
        title: 'Draft',
        dueDate: toDateString(new Date()),
      });
      // Heard inside the transaction, after the command has written the index.
      // Recorded rather than asserted there: a listener's error is logged, not thrown
      const calls: [string, boolean, string[]][] = [];
      workspace.scope.changes.add(({ area, type }) => {
        if (area !== 'archive') return;
        calls.push([type, sqlite.inTransaction, searchIds(workspace, 'Draft')]);
      });

      archiveTask(workspace.scope, task.id);
      restoreTask(workspace.scope, task.id);

      expect(calls).toEqual([
        ['archived', true, []],
        ['restored', true, [task.id]],
      ]);
    } finally {
      await workspace.close();
    }
  });
});

describe('Workspace — search rebuild', () => {
  it('rebuilds a drifted index from the current rows and note files', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const project = createProject(workspace.scope, {
        title: 'Apollo',
        dueDate: toDateString(new Date()),
      });
      const task = createTask(workspace.scope, {
        title: 'Apollo launch',
        description: 'countdown',
        dueDate: toDateString(new Date()),
      });
      const note = await createNote(workspace.scope, { title: 'Apollo plan' });
      await updateNoteContent(workspace.scope, note.id, '# Trajectory\n\n**burn** at noon');
      const event = createEvent(workspace.scope, {
        title: 'Apollo review',
        startAt: new Date('2026-06-10T10:00:00.000Z'),
        endAt: new Date('2026-06-10T11:00:00.000Z'),
      });
      const archivedTask = createTask(workspace.scope, {
        title: 'Apollo scrapped',
        dueDate: toDateString(new Date()),
      });
      const archivedNote = await createNote(workspace.scope, { title: 'Apollo old' });
      archiveTask(workspace.scope, archivedTask.id);
      archiveNote(workspace.scope, archivedNote.id);
      const expected = [project.id, task.id, note.id, event.id].sort();
      expect(searchIds(workspace, 'Apollo')).toEqual(expected);

      // drift: entries lost, a stale one left behind, an archived row back in
      const sqlite = sqliteOf(workspace);
      sqlite.prepare('DELETE FROM search_index WHERE entity_id IN (?, ?)').run(note.id, task.id);
      sqlite
        .prepare('UPDATE search_index SET title = ? WHERE entity_id = ?')
        .run('Gemini', project.id);
      sqlite
        .prepare(
          "INSERT INTO search_index (title, body, entity_id, entity_type) VALUES (?, '', ?, 'task')",
        )
        .run('Apollo scrapped', archivedTask.id);
      sqlite
        .prepare(
          "INSERT INTO search_index (title, body, entity_id, entity_type) VALUES ('Apollo ghost', '', 'task_gone', 'task')",
        )
        .run();

      const result = await rebuildSearch(workspace.scope);

      expect(result).toEqual({ indexed: 4, unreadableNoteIds: [] });
      expect(searchIds(workspace, 'Apollo')).toEqual(expected);
      expect(searchIds(workspace, 'Gemini')).toEqual([]);
      expect(searchIds(workspace, 'countdown')).toEqual([task.id]);
      expect(searchIds(workspace, 'burn')).toEqual([note.id]);
      expect(searchIds(workspace, 'Trajectory')).toEqual([note.id]);
    } finally {
      await workspace.close();
    }
  });

  it('reports a note whose file cannot be read and indexes the rest', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const lost = await createNote(workspace.scope, { title: 'Minutes lost' });
      const kept = await createNote(workspace.scope, { title: 'Minutes kept' });
      await fs.rm(path.join(tmpDir, 'notes', `${lost.id}.md`));

      const result = await rebuildSearch(workspace.scope);

      expect(result).toEqual({ indexed: 1, unreadableNoteIds: [lost.id] });
      expect(searchIds(workspace, 'Minutes')).toEqual([kept.id]);
    } finally {
      error.mockRestore();
      await workspace.close();
    }
  });

  it('keeps a note content write made while the files are read', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes' });
      await updateNoteContent(workspace.scope, note.id, 'older');

      const files = holdNoteReads();
      const rebuilding = rebuildSearch(workspace.scope);
      await updateNoteContent(workspace.scope, note.id, 'newer');
      files.release();
      await rebuilding;

      expect(searchIds(workspace, 'newer')).toEqual([note.id]);
      expect(searchIds(workspace, 'older')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });

  it('closing waits for a rebuild still reading note files', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    const note = await createNote(workspace.scope, { title: 'Minutes' });
    await updateNoteContent(workspace.scope, note.id, 'quarterly');
    sqliteOf(workspace).prepare('DELETE FROM search_index').run();

    const rebuilding = rebuildSearch(workspace.scope);
    await workspace.close();

    await expect(rebuilding).resolves.toEqual({ indexed: 1, unreadableNoteIds: [] });
    const reopened = await connectWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      expect(searchIds(reopened, 'quarterly')).toEqual([note.id]);
    } finally {
      await reopened.close();
    }
  });

  it('closing settles when a restored note has no file to index', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes' });
      await fs.rm(path.join(tmpDir, 'notes', `${note.id}.md`));

      const indexing = indexNoteFiles(workspace.scope, [note.id]);

      await expect(workspace.close()).resolves.toBeUndefined();
      await expect(indexing).resolves.toEqual([note.id]);
    } finally {
      error.mockRestore();
      await workspace.close();
    }
  });

  it('indexes a note renamed while the first build reads its file', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes', content: 'quarterly' });
      sqliteOf(workspace).prepare('DELETE FROM search_index').run();

      const files = holdNoteReads();
      const rebuilding = rebuildSearch(workspace.scope);
      updateNote(workspace.scope, note.id, { title: 'Agenda' });
      files.release();
      await rebuilding;

      expect(searchIds(workspace, 'quarterly')).toEqual([note.id]);
      expect(searchIds(workspace, 'Agenda')).toEqual([note.id]);
    } finally {
      await workspace.close();
    }
  });

  it('keeps the entry of a note created while the files are read', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      await createNote(workspace.scope, { title: 'Minutes' });

      const files = holdNoteReads();
      const rebuilding = rebuildSearch(workspace.scope);
      const created = await createNote(workspace.scope, { title: 'Agenda' });
      files.release();

      await expect(rebuilding).resolves.toEqual({ indexed: 2, unreadableNoteIds: [] });
      expect(searchIds(workspace, 'Agenda')).toEqual([created.id]);
    } finally {
      await workspace.close();
    }
  });

  it('leaves out a note archived while the files are read', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const note = await createNote(workspace.scope, { title: 'Minutes' });

      const rebuilding = rebuildSearch(workspace.scope);
      archiveNote(workspace.scope, note.id);
      await rebuilding;

      expect(searchIds(workspace, 'Minutes')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });
});

describe('connectWorkspace — failed migrations', () => {
  // the workspace lives in its own folder so the extra migrations folder sits beside it
  let workspaceDir: string;
  let info: WorkspaceInfo;
  let projectId: string;

  beforeEach(async () => {
    workspaceDir = path.join(tmpDir, 'workspace');
    await fs.mkdir(workspaceDir);
    info = makeInfo(workspaceDir);
    const created = await connectNewWorkspace(app, OPTIONS, info);
    projectId = createProject(created.scope, {
      title: 'Kept',
      dueDate: toDateString(new Date()),
    }).id;
    await created.close();
  });

  // the real migrations plus the extra one openFailure runs
  let extraMigrations: string;

  /** opens Workspace with the real migrations plus one extra, `sql` */
  function useExtraMigration(tag: string, sql: string) {
    extraMigrations = migrationsWithExtra(path.join(tmpDir, tag), tag, sql);
  }

  async function openFailure(): Promise<WorkspaceMigrationError> {
    const error = await connectWorkspace(
      app,
      { ...OPTIONS, migrationsPath: extraMigrations },
      info,
    ).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(WorkspaceMigrationError);
    return error as WorkspaceMigrationError;
  }

  function readDb<T>(query: (sqlite: Database.Database) => T): T {
    const sqlite = new Database(path.join(workspaceDir, 'db.sqlite'), { readonly: true });
    try {
      return query(sqlite);
    } finally {
      sqlite.close();
    }
  }

  it('restores the backup when the migration committed broken references', async () => {
    useExtraMigration(
      '0099_dangling',
      `INSERT INTO tasks (id, title, project_id) VALUES ('tsk_dangling', 'Dangling', 'prj_missing');`,
    );
    const error = await openFailure();

    expect(error.code).toBe('workspace_migration');
    expect(error.committed).toBe(true);
    expect(error.restoredFromBackup).toBe(true);
    expect(error.backupPath).toBe(path.join(workspaceDir, 'db.sqlite.backup'));
    expect(error.message).toMatch(/restored from the backup/);

    // the committed migration and its row are gone; the data from before the open is intact
    readDb((sqlite) => {
      expect(
        sqlite.prepare(`SELECT id FROM tasks WHERE id = 'tsk_dangling'`).get(),
      ).toBeUndefined();
      expect(sqlite.prepare(`SELECT id FROM projects`).pluck().all()).toEqual([projectId]);
      expect(
        sqlite.prepare('SELECT max(created_at) FROM __drizzle_migrations').pluck().get(),
      ).not.toBe(null);
    });

    // with the bad migration gone, the restored workspace opens normally
    const opened = await connectWorkspace(app, OPTIONS, info);
    expect(getProject(opened.scope.db, projectId as never).title).toBe('Kept');
    await opened.close();
  });

  it('leaves the database as it was, without restoring, when the migration rolled back', async () => {
    useExtraMigration(
      '0099_broken',
      `CREATE TABLE rolled_back (id text);--> statement-breakpoint
INSERT INTO no_such_table VALUES (1);`,
    );
    const backupPath = path.join(workspaceDir, 'db.sqlite.backup');
    const error = await openFailure();

    expect(error.committed).toBe(false);
    expect(error.restoredFromBackup).toBe(false);
    expect(error.backupPath).toBe(backupPath);
    expect(error.message).toMatch(/no changes were made/);

    readDb((sqlite) => {
      expect(
        sqlite.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'rolled_back'`).get(),
      ).toBeUndefined();
      expect(sqlite.prepare(`SELECT id FROM projects`).pluck().all()).toEqual([projectId]);
    });

    // the failed open closed its connection, so the workspace opens again straight away
    const opened = await connectWorkspace(app, OPTIONS, info);
    await opened.close();
  });

  it('removes WAL files left beside the database before restoring the backup', async () => {
    useExtraMigration(
      '0099_dangling',
      `INSERT INTO tasks (id, title, project_id) VALUES ('tsk_dangling', 'Dangling', 'prj_missing');`,
    );
    const dbPath = path.join(workspaceDir, 'db.sqlite');
    // the failed open's close leaves a WAL behind, as a connection that could not checkpoint does
    const close = Database.prototype.close;
    const spy = vi.spyOn(Database.prototype, 'close').mockImplementationOnce(function (
      this: Database.Database,
    ) {
      close.call(this);
      fsSync.writeFileSync(`${dbPath}-wal`, 'stale');
      fsSync.writeFileSync(`${dbPath}-shm`, 'stale');
      return this;
    });
    try {
      const error = await openFailure();
      expect(error.restoredFromBackup).toBe(true);
    } finally {
      spy.mockRestore();
    }

    expect(fsSync.existsSync(`${dbPath}-wal`)).toBe(false);
    expect(fsSync.existsSync(`${dbPath}-shm`)).toBe(false);
    readDb((sqlite) => {
      expect(sqlite.prepare(`SELECT id FROM projects`).pluck().all()).toEqual([projectId]);
    });
  });

  it('reports a failed restore without claiming the database was restored', async () => {
    useExtraMigration(
      '0099_dangling',
      `INSERT INTO tasks (id, title, project_id) VALUES ('tsk_dangling', 'Dangling', 'prj_missing');`,
    );
    const copyFile = vi.spyOn(fs, 'copyFile').mockRejectedValueOnce(new Error('disk full'));
    try {
      const error = await openFailure();
      expect(copyFile).toHaveBeenCalledOnce();
      expect(error.committed).toBe(true);
      expect(error.restoredFromBackup).toBe(false);
      expect(error.message).toMatch(/restoring the backup at .* failed/);
      expect((error.cause as Error).message).toBe('disk full');
    } finally {
      copyFile.mockRestore();
    }
  });

  // the next open takes a new backup, of the migrated database this time
  it('keeps the backup a failed restore left, through the opens that follow', async () => {
    useExtraMigration(
      '0099_dangling',
      `INSERT INTO tasks (id, title, project_id) VALUES ('tsk_dangling', 'Dangling', 'prj_missing');`,
    );
    const copyFile = vi.spyOn(fs, 'copyFile').mockRejectedValueOnce(new Error('disk full'));
    let first: WorkspaceMigrationError;
    try {
      first = await openFailure();
    } finally {
      copyFile.mockRestore();
    }
    const kept = first.backupPath!;
    expect(path.basename(kept)).toMatch(/^db\.sqlite\.backup\.unrestored-\d+$/);
    const holdsTheMigration = (file: string) => {
      const sqlite = new Database(file, { readonly: true });
      try {
        return sqlite.prepare(`SELECT 1 FROM tasks WHERE id = 'tsk_dangling'`).get() !== undefined;
      } finally {
        sqlite.close();
      }
    };

    // the user tries again
    await openFailure();

    expect(holdsTheMigration(kept)).toBe(false);
  });
});

function issue() {
  return {
    externalId: 'issue-1',
    key: 'ENG-1',
    url: 'https://linear.app/acme/issue/ENG-1',
    title: 'Issue 1',
    description: null,
    status: TaskStatus.NOT_STARTED,
    priority: TaskPriority.LOW,
    statusLabel: 'Todo',
    priorityLabel: 'Low',
    startDate: null,
    dueDate: null,
    completedAt: null,
    createdAt: new Date('2026-10-01T12:00:00Z'),
    updatedAt: new Date('2026-10-01T12:00:00Z'),
    parentExternalId: null,
    parentKey: null,
    parentTitle: null,
    projectExternalId: null,
    assignedToViewer: true,
    hidden: false,
  };
}

describe('Workspace — integration cancellation', () => {
  it.each(['connect', 'reconnect'] as const)(
    'prevents late writes from a pending %s that ignores cancellation',
    async (operation) => {
      const provider = createFakeProvider();
      const cipher = new FakeCipher();
      const info = makeInfo(tmpDir);
      const options = { ...OPTIONS, cipher, providers: fakeRegistry(provider) };
      const workspace = await connectNewWorkspace(app, options, info);
      const existing =
        operation === 'reconnect'
          ? await connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY)
          : null;
      const account = await provider.getAccount({ authorization: FAKE_API_KEY });
      const answer = deferred<typeof account>();
      const getAccount = vi.spyOn(provider, 'getAccount').mockReturnValueOnce(answer.promise);
      const pending = existing
        ? reconnect(workspace.scope, existing.id, {
            type: AuthType.API_KEY,
            apiKey: FAKE_API_KEY,
          })
        : connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
      const rejected = expect(pending).rejects.toMatchObject({
        name: 'WorkspaceClosedError',
        code: 'workspace_closed',
      });
      expect(getAccount).toHaveBeenCalledOnce();
      // An unrelated operation can finish while the provider call is outstanding.
      expect(
        createProject(workspace.scope, {
          title: 'Concurrent',
          dueDate: toDateString(new Date()),
        }),
      ).toMatchObject({ title: 'Concurrent' });
      const closeSqlite = vi.spyOn(Database.prototype, 'close');
      try {
        const closing = workspace.close();
        expect(workspace.close()).toBe(closing);
        await closing;
        expect(closeSqlite).toHaveBeenCalledOnce();
        expect(getAccount.mock.calls[0][1]?.signal?.aborted).toBe(true);
        // Reconnect must reject before its initial SQLite read as well.
        const late = existing
          ? reconnect(workspace.scope, existing.id, {
              type: AuthType.API_KEY,
              apiKey: FAKE_API_KEY,
            })
          : connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
        await expect(late).rejects.toBeInstanceOf(WorkspaceClosedError);
        answer.resolve(account);
        await Promise.all([closing, rejected]);
        expect(closeSqlite).toHaveBeenCalledOnce();
      } finally {
        closeSqlite.mockRestore();
      }
      const reopened = await connectWorkspace(app, options, info);
      try {
        expect(listIntegrations(reopened.scope.db)).toHaveLength(existing ? 1 : 0);
      } finally {
        await reopened.close();
      }
    },
  );

  it.each(['connect', 'reconnect'] as const)(
    'cancels a hanging Linear account query during %s',
    async (operation) => {
      const fetch = scriptedFetch(
        operation === 'connect' ? [{ hang: true }] : [{ body: viewerFixture }, { hang: true }],
      );
      const workspace = await connectNewWorkspace(
        app,
        {
          ...OPTIONS,
          cipher: new FakeCipher(),
          fetch,
        },
        makeInfo(tmpDir),
      );
      const existing =
        operation === 'reconnect'
          ? await connectWithApiKey(workspace.scope, Provider.LINEAR, 'lin_api_test')
          : null;
      const pending = existing
        ? reconnect(workspace.scope, existing.id, {
            type: AuthType.API_KEY,
            apiKey: 'lin_api_test',
          })
        : connectWithApiKey(workspace.scope, Provider.LINEAR, 'lin_api_test');
      const rejected = expect(pending).rejects.toMatchObject({
        name: 'WorkspaceClosedError',
        code: 'workspace_closed',
      });
      await vi.waitFor(() => expect(fetch.requests).toHaveLength(existing ? 2 : 1));
      await workspace.close();
      await rejected;
      expect(fetch.requests.at(-1)?.signal?.aborted).toBe(true);
    },
  );

  it('cancels OAuth while waiting for the browser callback', async () => {
    const browser = vi.fn(async () => {});
    const workspace = await connectNewWorkspace(
      app,
      {
        ...OPTIONS,
        cipher: new FakeCipher(),
        openExternal: browser,
        providers: new Map([
          [
            Provider.GOOGLE_CALENDAR,
            createGoogleCalendarProvider({
              fetch,
              client: { clientId: 'test-client', clientSecret: 'test-secret' },
            }),
          ],
        ]),
      },
      makeInfo(tmpDir),
    );
    const pending = connectWithOAuth(workspace.scope, Provider.GOOGLE_CALENDAR);
    const rejected = expect(pending).rejects.toMatchObject({
      name: 'WorkspaceClosedError',
      code: 'workspace_closed',
    });
    await vi.waitFor(() => expect(browser).toHaveBeenCalledOnce());
    await workspace.close();
    await rejected;
  });
});

describe('Workspace — failed opening cleanup', () => {
  // options whose cipher throws when it is read
  function failingOnce(options: WorkspaceOptions, failure: Error) {
    Object.defineProperty(options, 'cipher', {
      get: () => {
        throw failure;
      },
    });
  }

  it.each(['backup', 'pragma', 'services'] as const)(
    'closes SQLite when %s fails during open',
    async (stage) => {
      const info = makeInfo(tmpDir);
      const created = await connectNewWorkspace(app, OPTIONS, info);
      await created.close();
      const failure = new Error(`${stage} failed`);
      const options = { ...OPTIONS };
      const fail =
        stage === 'backup'
          ? vi.spyOn(Database.prototype, 'backup').mockRejectedValueOnce(failure)
          : stage === 'pragma'
            ? vi.spyOn(Database.prototype, 'pragma').mockImplementationOnce(() => {
                throw failure;
              })
            : failingOnce(options, failure);
      const close = vi.spyOn(Database.prototype, 'close');
      try {
        await expect(connectWorkspace(app, options, info)).rejects.toBe(failure);
        expect(close).toHaveBeenCalledOnce();
      } finally {
        fail?.mockRestore();
        close.mockRestore();
      }
      const reopened = await connectWorkspace(app, OPTIONS, info);
      await reopened.close();
    },
  );

  it('prevents an insert when encryption finishes after close', async () => {
    const cipher = new FakeCipher();
    const workspace = await connectNewWorkspace(
      app,
      {
        ...OPTIONS,
        cipher,
        providers: fakeRegistry(createFakeProvider()),
      },
      makeInfo(tmpDir),
    );
    const encrypt = cipher.encrypt.bind(cipher);
    const release = deferred<void>();
    const encrypting = vi.spyOn(cipher, 'encrypt').mockImplementationOnce(async (plain) => {
      await release.promise;
      return encrypt(plain);
    });
    const pending = connectWithApiKey(workspace.scope, Provider.LINEAR, FAKE_API_KEY);
    const rejected = expect(pending).rejects.toMatchObject({
      name: 'WorkspaceClosedError',
      code: 'workspace_closed',
    });
    await vi.waitFor(() => expect(encrypting).toHaveBeenCalledOnce());
    await workspace.close();
    release.resolve(undefined);
    await rejected;
    const reopened = await connectWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      expect(listIntegrations(reopened.scope.db)).toEqual([]);
    } finally {
      await reopened.close();
    }
  });
});

describe('Workspace — jobs', () => {
  it('closing waits for the index builds it started, then refuses jobs', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    const task = createTask(workspace.scope, { title: 'Apollo launch' });
    const note = await createNote(workspace.scope, {
      title: 'Apollo plan',
      content: `See [launch](devbrain://task/${task.id})`,
    });
    const sqlite = sqliteOf(workspace);
    sqlite.prepare('DELETE FROM search_index').run();
    sqlite.prepare('DELETE FROM mentions').run();

    startIndexes(workspace.scope);
    await workspace.close();

    await expect(workspace.scope.jobs.run('late', async () => {})).rejects.toBeInstanceOf(
      WorkspaceClosedError,
    );
    const reopened = await connectWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      expect(isSearchBuilt(reopened.scope.db)).toBe(true);
      expect(isMentionsBuilt(reopened.scope.db)).toBe(true);
      expect(searchIds(reopened, 'Apollo')).toEqual([task.id, note.id].sort());
      expect(countMentions(reopened.scope, task.id)).toBe(1);
    } finally {
      await reopened.close();
    }
  });

  it('closes SQLite only once a job that ignores its signal has settled', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    const gate = deferred<void>();
    const job = workspace.scope.jobs.run('slow', async () => {
      await gate.promise;
      return createTask(workspace.scope, { title: 'Written while closing' }).title;
    });

    const closing = workspace.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sqliteOf(workspace).open).toBe(true);
    gate.resolve();

    await closing;
    await expect(job).resolves.toBe('Written while closing');
    expect(sqliteOf(workspace).open).toBe(false);
  });

  it('closing waits for a note save in flight and the one behind it, and refuses later ones', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    const task = createTask(workspace.scope, { title: 'Launch' });
    const note = await createNote(workspace.scope, { title: 'Minutes', content: 'draft' });
    // the first save's file is written, and put in place only once released
    const gate = deferred<void>();
    const rename = fs.rename;
    const renaming = vi.spyOn(fs, 'rename').mockImplementationOnce(async (from, to) => {
      await gate.promise;
      return rename(from, to);
    });
    try {
      const first = updateNoteContent(workspace.scope, note.id, 'quarterly');
      const second = updateNoteContent(
        workspace.scope,
        note.id,
        `yearly [launch](devbrain://task/${task.id})`,
      );
      const closing = workspace.close();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(renaming).toHaveBeenCalledOnce();
      expect(sqliteOf(workspace).open).toBe(true);

      await expect(updateNoteContent(workspace.scope, note.id, 'late')).rejects.toBeInstanceOf(
        WorkspaceClosedError,
      );
      gate.resolve();
      await closing;
      await expect(first).resolves.toMatchObject({ preview: 'quarterly' });
      await expect(second).resolves.toMatchObject({ preview: 'yearly launch' });
    } finally {
      renaming.mockRestore();
    }

    const reopened = await connectWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      expect(await readNoteContent(reopened.scope, note.id)).toContain('yearly');
      expect(getNote(reopened.scope.db, note.id).preview).toBe('yearly launch');
      expect(searchIds(reopened, 'yearly')).toEqual([note.id]);
      expect(searchIds(reopened, 'quarterly')).toEqual([]);
      expect(countMentions(reopened.scope, task.id)).toBe(1);
    } finally {
      await reopened.close();
    }
  });

  it('indexes the notes of a restore made as closing starts, with a note save in flight', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    const trashed = await createNote(workspace.scope, { title: 'Minutes' });
    const other = await createNote(workspace.scope, { title: 'Other' });
    archiveNote(workspace.scope, trashed.id);

    const save = updateNoteContent(workspace.scope, other.id, 'saved');
    const closing = workspace.close();
    restoreNote(workspace.scope, trashed.id);
    await Promise.all([save, closing]);

    const reopened = await connectWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      expect(searchIds(reopened, 'Minutes')).toEqual([trashed.id]);
    } finally {
      await reopened.close();
    }
  });

  it("logs a failed index build to the workspace's logger, by its class only", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const workspace = await connectNewWorkspace(app, { ...OPTIONS, logger }, makeInfo(tmpDir));
    try {
      sqliteOf(workspace).prepare('DROP TABLE search_index').run();
      startIndexes(workspace.scope);
      await vi.waitFor(() =>
        expect(logger.error).toHaveBeenCalledExactlyOnceWith(
          'Job search index build failed error=DrizzleError',
        ),
      );
    } finally {
      await workspace.close();
    }
  });
});

describe('Workspace — building indexes', () => {
  it('builds search and mentions once, on the first start after they never were', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      const task = createTask(workspace.scope, {
        title: 'Apollo launch',
        dueDate: toDateString(new Date()),
      });
      const note = await createNote(workspace.scope, {
        title: 'Apollo plan',
        content: `See [launch](devbrain://task/${task.id})`,
      });
      // a workspace from before index_builds: what it saved isn't indexed, and nothing is built
      const sqlite = sqliteOf(workspace);
      sqlite.prepare('DELETE FROM search_index').run();
      sqlite.prepare('DELETE FROM mentions').run();
      expect(isSearchBuilt(workspace.scope.db)).toBe(false);
      expect(isMentionsBuilt(workspace.scope.db)).toBe(false);

      startIndexes(workspace.scope);
      await vi.waitFor(() => {
        expect(isSearchBuilt(workspace.scope.db)).toBe(true);
        expect(isMentionsBuilt(workspace.scope.db)).toBe(true);
      });
      expect(searchIds(workspace, 'Apollo')).toEqual([task.id, note.id].sort());
      expect(countMentions(workspace.scope, task.id)).toBe(1);

      // built: a later start rebuilds nothing, so entries dropped meanwhile stay dropped
      sqlite.prepare('DELETE FROM search_index').run();
      const job = vi.spyOn(workspace.scope.jobs, 'shared');
      startIndexes(workspace.scope);
      expect(job).not.toHaveBeenCalled();
      expect(searchIds(workspace, 'Apollo')).toEqual([]);
    } finally {
      await workspace.close();
    }
  });

  it('builds again an index whose row a migration deleted', async () => {
    const workspace = await connectNewWorkspace(app, OPTIONS, makeInfo(tmpDir));
    try {
      startIndexes(workspace.scope);
      await vi.waitFor(() => {
        expect(isSearchBuilt(workspace.scope.db)).toBe(true);
        expect(isMentionsBuilt(workspace.scope.db)).toBe(true);
      });
      const task = createTask(workspace.scope, {
        title: 'Apollo launch',
        dueDate: toDateString(new Date()),
      });
      const sqlite = sqliteOf(workspace);
      // what a migration changing search does: drop its entries and its row
      sqlite.prepare('DELETE FROM search_index').run();
      sqlite.prepare("DELETE FROM index_builds WHERE name = 'search'").run();

      startIndexes(workspace.scope);
      await vi.waitFor(() => expect(isSearchBuilt(workspace.scope.db)).toBe(true));
      expect(searchIds(workspace, 'Apollo')).toEqual([task.id]);
      expect(isMentionsBuilt(workspace.scope.db)).toBe(true);
    } finally {
      await workspace.close();
    }
  });
});
