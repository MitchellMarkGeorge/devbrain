import Database from 'better-sqlite3';
import { BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { runMigrations } from '@main/db/migrate';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorkspaceOptions } from '../workspace/types';
import type { Change, WorkspaceScope } from '../scope';
import { ChangeListeners } from '../shared/changes';
import { Jobs } from '../shared/jobs';

export const MIGRATIONS_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../db/migrations',
);

// the workspace options every test passes, with nothing else configured
export const WORKSPACE_OPTIONS: WorkspaceOptions = { migrationsPath: MIGRATIONS_PATH };

/**
 * The part of a workspace's scope most commands take, over `db`: `scope.changes.add(…)` hears what
 * they send, and `scope.jobs` runs what they start. A command that takes more of the scope gets it
 * spread in beside this.
 */
export function testScope(
  db: BetterSQLite3Database,
): Pick<WorkspaceScope, 'db' | 'changes' | 'jobs'> {
  return { db, changes: new ChangeListeners<Change>('Test'), jobs: new Jobs() };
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

export function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
