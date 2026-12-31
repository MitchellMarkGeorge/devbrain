import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import { isMentionsBuilt, rebuildMentions } from '../mentions';
import { isSearchBuilt, rebuildSearch } from '../search';
import { createIntegrationAccess } from '../integrations';
import { SyncScheduler } from '../sync';
import { ReminderService } from '../reminders/service';
import { meetingReminderSource, scheduledTimeReminderSource } from '../reminders/sources';
import { getSetting } from '../settings';
import { reminderLeadMinutes } from '@common/types';
import type { WorkspaceInfo } from '@common/types';
import type { WorkspaceOptions } from './types';
import path from 'node:path';
import fs from 'node:fs/promises';
import { isDevBrainDatabase, runMigrations } from '@main/db/migrate';
import { fileExists } from '../local/utils';
import { WorkspaceDataMissingError, WorkspaceMigrationError } from '../shared/errors';
import { ChangeListeners } from '../shared/changes';
import { Jobs } from '../shared/jobs';
import { consoleLogger, errorClass } from '../shared/logger';
import type { AppScope, Change, OpenWorkspace, WorkspaceScope } from '../scope';
import { WORKSPACE_DB_FILE } from './registry';

// A workspace's database, from the file to an OpenWorkspace and back. Only this module holds the
// SQLite connection: what it hands out has `close` over it, and the scope's `db` to query with. The
// area's commands call it, and nothing outside the area: opening one here makes it nobody's open
// workspace (commands.ts, openWorkspace).

type SqliteDatabaseClient = Database.Database;

// SQLite's answer for a file that is not a database, or one too damaged to read
function isNotADatabase(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'SQLITE_NOTADB' || code === 'SQLITE_CORRUPT';
}

/**
 * Creates the database in a new workspace's folder, running migrations, and opens it. Throws when
 * there is one already.
 */
export async function connectNewWorkspace(
  app: AppScope,
  options: WorkspaceOptions,
  info: WorkspaceInfo,
): Promise<OpenWorkspace> {
  const dbPath = path.join(info.path, WORKSPACE_DB_FILE);
  if (await fileExists(dbPath)) {
    throw new Error(`Workspace database already exists at ${dbPath}`);
  }
  const sqlite = new Database(dbPath);
  // a new database has nothing to restore if migrating fails
  return initDb(app, options, info, sqlite, { dbPath, backupPath: null });
}

/**
 * Opens the database in a workspace's folder, once it has been backed up, and migrates it. Starts
 * neither its sync nor its index builds: openWorkspace does.
 */
export async function connectWorkspace(
  app: AppScope,
  options: WorkspaceOptions,
  info: WorkspaceInfo,
): Promise<OpenWorkspace> {
  const dbPath = path.join(info.path, WORKSPACE_DB_FILE);
  if (!(await fileExists(dbPath))) {
    throw new WorkspaceDataMissingError(info.id, `No workspace database found at ${dbPath}`);
  }
  const sqlite = new Database(dbPath);
  // use native backup method
  const backupPath = `${dbPath}.backup`;
  try {
    await sqlite.backup(backupPath);
  } catch (error) {
    sqlite.close();
    throw error;
  }
  return initDb(app, options, info, sqlite, { dbPath, backupPath });
}

/**
 * Whether the file at `dbPath` is a DevBrain workspace database: SQLite, starting with this app's
 * first migration (isDevBrainDatabase), which another app's database, drizzle or not, doesn't.
 * Opens it only to read that, and closes it again. Throws what opening throws otherwise (a file
 * that can't be read).
 */
export function isWorkspaceDatabase(dbPath: string, migrationsFolder: string): boolean {
  let sqlite: SqliteDatabaseClient;
  try {
    sqlite = new Database(dbPath, { fileMustExist: true });
  } catch (error) {
    if (isNotADatabase(error)) return false;
    throw error;
  }
  try {
    return isDevBrainDatabase(sqlite, migrationsFolder);
  } catch (error) {
    if (isNotADatabase(error)) return false;
    throw error;
  } finally {
    sqlite.close();
  }
}

async function initDb(
  app: AppScope,
  options: WorkspaceOptions,
  info: WorkspaceInfo,
  sqliteClient: SqliteDatabaseClient,
  files: { dbPath: string; backupPath: string | null },
): Promise<OpenWorkspace> {
  // Before migrating: WAL is stored in the file, so from the second open on migrations run under
  // it anyway, and setting it first makes the first open behave the same. Background sync writes
  // while the app reads; WAL keeps readers from waiting on those writes.
  try {
    sqliteClient.pragma('journal_mode = WAL');
    const db = drizzle({ client: sqliteClient, casing: 'snake_case' });
    // leaves foreign keys on once migrations have run
    runMigrations(sqliteClient, db, options.migrationsPath);
    return buildWorkspace(app, options, info, db, sqliteClient);
  } catch (error) {
    sqliteClient.close();
    if (!(error instanceof WorkspaceMigrationError)) throw error;
    throw await recoverFromFailedMigration(app, error, files);
  }
}

/**
 * A failed migration that was rolled back left the database as it was. One that was committed
 * changed it, so the database is replaced with the backup taken when the workspace was opened.
 * Returns the error to throw: the workspace is never opened after a failed migration.
 */
async function recoverFromFailedMigration(
  { now }: Pick<AppScope, 'now'>,
  error: WorkspaceMigrationError,
  { dbPath, backupPath }: { dbPath: string; backupPath: string | null },
): Promise<WorkspaceMigrationError> {
  const details = {
    committed: error.committed,
    restoredFromBackup: false,
    backupPath,
    cause: error.cause,
  };
  if (!error.committed || backupPath === null) {
    return new WorkspaceMigrationError(error.message, details);
  }
  try {
    // A WAL left beside the database belongs to the migrated one: replayed onto the backup it
    // would corrupt it. Closing the last connection normally checkpoints and removes both files,
    // so this rarely finds any. They go first, so no step leaves the backup next to a stale WAL.
    await fs.rm(`${dbPath}-wal`, { force: true });
    await fs.rm(`${dbPath}-shm`, { force: true });
    await fs.copyFile(backupPath, dbPath);
  } catch (restoreError) {
    // The backup is now the only copy of the database as it was, and the next open writes a new
    // backup over it, of the migrated database. Moved aside, it stays.
    let keptAt = backupPath;
    try {
      keptAt = `${backupPath}.unrestored-${now().getTime()}`;
      await fs.rename(backupPath, keptAt);
    } catch {
      keptAt = backupPath;
    }
    return new WorkspaceMigrationError(
      `${error.message}, and restoring the backup at ${keptAt} failed`,
      { ...details, backupPath: keptAt, cause: restoreError },
    );
  }
  return new WorkspaceMigrationError(
    `${error.message}; the database was restored from the backup taken when it was opened`,
    { ...details, restoredFromBackup: true },
  );
}

/** The scope and the scheduler over an open connection, once its migrations have run. */
function buildWorkspace(
  app: AppScope,
  options: WorkspaceOptions,
  info: WorkspaceInfo,
  db: BetterSQLite3Database,
  sqliteClient: SqliteDatabaseClient,
): OpenWorkspace {
  const logger = options.logger ?? consoleLogger;
  const scope: WorkspaceScope = {
    app,
    info,
    db,
    notesPath: path.join(info.path, 'notes'),
    changes: new ChangeListeners<Change>('Workspace', {
      // names the source a sync change was about: a run's own log line comes only once it ends
      report: (error, change) => {
        const source = change.area === 'sync' ? ` source=${change.sourceId}` : '';
        logger.error(`Workspace change listener threw${source} error=${errorClass(error)}`);
      },
    }),
    jobs: new Jobs(logger),
    logger,
    // the app's clock, read at each call, so a test that fixes it fixes both
    now: () => app.now(),
    integrations: createIntegrationAccess(options),
  };
  const sync = new SyncScheduler({ ws: scope });
  const reminders = new ReminderService({
    ws: scope,
    sources: [meetingReminderSource(db), scheduledTimeReminderSource(db)],
    // read at each check, so a change in Settings applies from the next minute
    settings: () => {
      const { enabled, before } = getSetting(app, 'settings.reminders');
      return { enabled, leadMinutes: reminderLeadMinutes(before) };
    },
  });
  // A synced calendar chosen or dropped syncs its source at once, as a newly switched-on source
  // does: the run gives a selected calendar a full pass and removes a deselected one's events.
  scope.changes.add((change) => {
    if (change.area !== 'calendar' || change.type !== 'selection_changed') return;
    const { sourceId } = change.calendar;
    if (sourceId !== null) sync.trigger('connected', sourceId);
  });

  let closing: Promise<void> | null = null;
  /**
   * Stops the reminders and the scheduler, then aborts the workspace's jobs and waits for them all, before closing
   * SQLite, so nothing writes to it after:
   *
   * - a sync run, a reattach, a fetch of older calendar history and a sign-in stop at once, their
   *   requests cancelled, having written nothing more. A sign-in and a reattach reject with a
   *   WorkspaceClosedError;
   * - a note's content save in flight, whose file is written and its row not yet, finishes, and so do
   *   those queued behind it, and search's and mentions' index writes waiting on note files;
   * - a token refresh finishes and stores its tokens, as a provider that rotates refresh tokens has
   *   replaced the old one by then.
   *
   * Other calls are not tracked or drained. Every caller shares the same close promise.
   */
  const close = (): Promise<void> => {
    closing ??= (async () => {
      reminders.stop();
      sync.stop();
      // Jobs are refused from the shutdown on, so what the current turn still asks for goes first: a
      // note restored in it is in search only once its job has read its file
      await Promise.resolve();
      await scope.jobs.shutdown();
      sqliteClient.close();
    })();
    return closing;
  };
  return { scope, sync, reminders, close };
}

/**
 * Builds, in the background, each index derived from the workspace's content (search, mentions)
 * that has never been built: on the first open after it was added, or after a migration that
 * changed it, every note's file is read once, for what was saved before then. Every later open
 * finds them built and reads nothing; saves keep them in step. Called by openWorkspace, like
 * sync.start. Each is a job that ignores its signal, so closing waits for it to finish.
 */
export function startIndexes(ws: WorkspaceScope): void {
  if (!isSearchBuilt(ws.db)) rebuildSearch(ws);
  if (!isMentionsBuilt(ws.db)) rebuildMentions(ws);
}
