import Database from 'better-sqlite3';
import { BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { runMigrations } from '@main/db/migrate';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import type { FetchHistory } from '../events';
import type { WorkspaceOptions } from '../workspace/types';
import type { AppChange, AppScope, Change, WorkspaceScope } from '../scope';
import { openSettingsFile } from '../settings';
import { ChangeListeners } from '../shared/changes';
import { Jobs } from '../shared/jobs';
import { consoleLogger } from '../shared/logger';
import { openMemorySettingsStore } from './__mocks__/memory-settings-store';

export const MIGRATIONS_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../db/migrations',
);

/** An app's scope over default settings in memory, for a DevBrain folder that isn't there. */
export function testAppScope(): AppScope {
  const rootPath = '/fake/path';
  return {
    rootPath,
    settingsFile: openSettingsFile(rootPath, openMemorySettingsStore),
    changes: new ChangeListeners<AppChange>('Test'),
    logger: consoleLogger,
  };
}

// the workspace options every test passes, with nothing else configured
export const WORKSPACE_OPTIONS: WorkspaceOptions = {
  app: testAppScope(),
  migrationsPath: MIGRATIONS_PATH,
};

// A notes folder nothing can be written to: it is under a file (this one), so making it or writing
// in it fails with this path in the error, for root too. An empty path is the folder the tests run
// in, the repository's.
const NO_NOTES_PATH = path.join(fileURLToPath(import.meta.url), 'testScope was given no notesPath');

/**
 * The part of a workspace's scope most commands take, over `db`: `scope.changes.add(…)` hears what
 * they send, `scope.jobs` runs what they start, and `scope.app` has settings of its own at their
 * defaults. `notesPath` is for what reads or writes note files, and a test of those passes one of
 * its own: left out, writing a note fails. A command that takes more of the scope gets it spread in
 * beside this.
 */
export function testScope(
  db: BetterSQLite3Database,
  notesPath = NO_NOTES_PATH,
): Pick<WorkspaceScope, 'app' | 'db' | 'changes' | 'jobs' | 'logger' | 'notesPath'> {
  return {
    app: testAppScope(),
    db,
    notesPath,
    changes: new ChangeListeners<Change>('Test'),
    jobs: new Jobs(),
    logger: consoleLogger,
  };
}

// the history fetch of a calendar read that has no provider to ask, for tests of the database alone
export const noHistory: FetchHistory = async () => [];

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
