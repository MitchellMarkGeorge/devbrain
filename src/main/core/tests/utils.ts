import Database from 'better-sqlite3';
import { BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { runMigrations } from '@main/db/migrate';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import { createIntegrationAccess, type IntegrationAccess } from '../integrations';
import type { WorkspaceChange, WorkspaceOptions } from '../workspace';
import type { AppChange, AppScope, Change, OpenWorkspace, WorkspaceScope } from '../scope';
import { openSettingsFile } from '../settings';
import { ChangeListeners } from '../shared/changes';
import { Jobs } from '../shared/jobs';
import { consoleLogger, type Logger } from '../shared/logger';
import { openMemorySettingsStore } from './__mocks__/memory-settings-store';

export const MIGRATIONS_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../db/migrations',
);

export interface TestAppScopeOptions {
  // the DevBrain folder, for what reads or writes the registry and the workspaces: a temporary one of
  // the test's own. One that isn't there when left out.
  rootPath?: string;
  // a fixed clock, or one the test moves, for the app and each workspace it opens; the real one when
  // left out
  now?: () => Date;
  // where failed jobs and listeners are logged; the console when left out
  logger?: Logger;
}

/** An app's scope over default settings in memory, with no workspace open. */
export function testAppScope(options: TestAppScopeOptions = {}): AppScope {
  const rootPath = options.rootPath ?? '/fake/path';
  const logger = options.logger ?? consoleLogger;
  return {
    rootPath,
    settingsFile: openSettingsFile(rootPath, openMemorySettingsStore),
    changes: new ChangeListeners<AppChange>('Test', { logger }),
    logger,
    open: new Map<WorkspaceId, OpenWorkspace>(),
    jobs: new Jobs(logger),
    now: options.now ?? (() => new Date()),
  };
}

// what every test's workspaces are built with: nothing else configured
export const WORKSPACE_OPTIONS: WorkspaceOptions = {
  migrationsPath: MIGRATIONS_PATH,
};

/** Calls `listener` with each workspace change sent on `app` from now on; returns what stops it. */
export function onWorkspaceChange(
  app: Pick<AppScope, 'changes'>,
  listener: (change: WorkspaceChange) => void,
): () => void {
  return app.changes.add(({ area, ...change }) => {
    if (area === 'workspace') listener(change as WorkspaceChange);
  });
}

// A notes folder nothing can be written to: it is under a file (this one), so making it or writing
// in it fails with this path in the error, for root too. An empty path is the folder the tests run
// in, the repository's.
const NO_NOTES_PATH = path.join(fileURLToPath(import.meta.url), 'testScope was given no notesPath');

export interface TestScopeOptions {
  // for what reads or writes note files, and a test of those passes one of its own: left out,
  // writing a note fails
  notesPath?: string;
  // Fake providers, an OAuth client or a cipher. Left out, no provider is registered, no browser
  // opens and nothing can be encrypted.
  integrations?: Partial<IntegrationAccess>;
  // a fixed clock, or one the test moves; the real one when left out
  now?: () => Date;
  // where failed jobs and listeners are logged too; the console when left out
  logger?: Logger;
}

// a workspace's scope as a test builds it: all but the info of a workspace that isn't there
export type TestScope = Omit<WorkspaceScope, 'info'>;

/**
 * A workspace's scope over `db`: `scope.changes.add(…)` hears what the commands send, `scope.jobs`
 * runs what they start, and `scope.app` has settings of its own at their defaults. A command that
 * takes more of the scope gets it spread in beside this.
 */
export function testScope(db: BetterSQLite3Database, options: TestScopeOptions = {}): TestScope {
  const logger = options.logger ?? consoleLogger;
  return {
    app: testAppScope({ now: options.now, logger: options.logger }),
    db,
    notesPath: options.notesPath ?? NO_NOTES_PATH,
    changes: new ChangeListeners<Change>('Test', { logger }),
    jobs: new Jobs(logger),
    logger,
    now: options.now ?? (() => new Date()),
    integrations: { ...createIntegrationAccess({ providers: new Map() }), ...options.integrations },
  };
}

/** Records the integration changes sent on `scope` from now on, in order. */
export function recordIntegrationChanges(scope: Pick<WorkspaceScope, 'changes'>) {
  const changes: Extract<Change, { area: 'integration' }>[] = [];
  scope.changes.add((change) => {
    if (change.area === 'integration') changes.push(change);
  });
  return changes;
}

/** Records the detaches, reattaches and kept copies sent on `scope` from now on, in order. */
export function recordTaskLinkChanges(scope: Pick<WorkspaceScope, 'changes'>) {
  const changes: Extract<Change, { area: 'taskLink' }>[] = [];
  scope.changes.add((change) => {
    if (change.area === 'taskLink') changes.push(change);
  });
  return changes;
}

/** Records the pages sync runs commit on `scope` from now on, in order. */
export function recordSyncProgress(scope: Pick<WorkspaceScope, 'changes'>) {
  const progress: Extract<Change, { area: 'sync'; type: 'progress' }>[] = [];
  scope.changes.add((change) => {
    if (change.area === 'sync' && change.type === 'progress') progress.push(change);
  });
  return progress;
}

export function createDb(): BetterSQLite3Database {
  const sqlite = new Database(':memory:');
  const db = drizzle({ client: sqlite, casing: 'snake_case' });
  runMigrations(sqlite, db, MIGRATIONS_PATH);
  return db;
}

/**
 * A copy of the real migrations folder in `dir` with one more migration, `tag`, applied after the
 * latest one. Statements in `sql` are separated by drizzle's `--> statement-breakpoint`.
 */
export function migrationsWithExtra(dir: string, tag: string, sql: string): string {
  fs.cpSync(MIGRATIONS_PATH, dir, { recursive: true });
  const journalPath = path.join(dir, 'meta/_journal.json');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
    entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
  };
  const last = journal.entries[journal.entries.length - 1];
  journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag });
  fs.writeFileSync(journalPath, JSON.stringify(journal));
  fs.writeFileSync(path.join(dir, `${tag}.sql`), sql);
  return dir;
}

/**
 * Holds every file read from now on until `release`: each reads its file at once and answers only
 * then, so what a test writes meanwhile lands while a rebuild is still waiting on the files.
 */
export function holdNoteReads(): { release: () => void } {
  const gate = deferred<void>();
  const readFile = fsPromises.readFile;
  const spy = vi.spyOn(fsPromises, 'readFile').mockImplementation((async (
    ...args: Parameters<typeof readFile>
  ) => {
    const file = await readFile(...args);
    await gate.promise;
    return file;
  }) as typeof readFile);
  return {
    release: () => {
      spy.mockRestore();
      gate.resolve();
    },
  };
}

export function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
