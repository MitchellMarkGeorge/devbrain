import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import type { FetchHistory } from '../events';
import { EventFetcher } from '../events/fetcher';
import { indexMentions, isMentionsBuilt, rebuildMentions } from '../mentions';
import { isSearchBuilt, rebuildSearch } from '../search';
import { createIntegrationAccess } from '../integrations';
import { DetachService } from '../integrations/detach';
import { SyncEngine } from '../sync/engine';
import { SyncScheduler } from '../sync/scheduler';
import { SyncStateManager } from '../sync/sync-state';
import { SyncWriter } from '../sync/writer';
import { TaskReconciler } from '../sync/task-reconciler';
import type { WorkspaceInfo } from '@common/types';
import type { WorkspaceOptions } from './types';
import path from 'node:path';
import fs from 'node:fs/promises';
import { isDevBrainDatabase, runMigrations } from '@main/db/migrate';
import { fileExists } from '../local/utils';
import {
  WorkspaceClosedError,
  WorkspaceDataMissingError,
  WorkspaceMigrationError,
} from '../shared/errors';
import { ChangeListeners } from '../shared/changes';
import { Jobs } from '../shared/jobs';
import { consoleLogger } from '../shared/logger';
import type { Change, WorkspaceScope } from '../scope';
import { inArray } from 'drizzle-orm';
import { tasks } from '@main/db/schema/tasks';
import { WORKSPACE_DB_FILE } from './registry';

type SqliteDatabaseClient = Database.Database;

// SQLite's answer for a file that is not a database, or one too damaged to read
function isNotADatabase(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'SQLITE_NOTADB' || code === 'SQLITE_CORRUPT';
}

export class Workspace {
  private readonly closing = new AbortController();
  private closePromise: Promise<void> | null = null;
  // What the areas written as functions work with (all but detach and sync):
  // `listCalendars(scope.db)`, `setCalendarVisible(scope, …)`. Their changes come on `scope.changes`.
  readonly scope: WorkspaceScope;
  // detachTask and reattachTask for external tasks, and onChange
  readonly detach: DetachService;
  // syncNow, getStatus and onProgress for the app; trigger for focus and resume. Started by
  // WorkspaceService.open, stopped by close()
  readonly sync: SyncScheduler;
  // Fetches older history of synced calendars, for a calendar read that reaches before what sync
  // keeps: what listEventsForCalendar and listMeetings (core/events) are passed
  readonly fetchHistory: FetchHistory;

  private constructor(
    private readonly db: BetterSQLite3Database,
    private readonly sqliteClient: SqliteDatabaseClient,
    readonly info: WorkspaceInfo,
    options: WorkspaceOptions,
  ) {
    const scopeLogger = options.logger ?? consoleLogger;
    this.scope = {
      app: options.app,
      info,
      db,
      notesPath: path.join(info.path, 'notes'),
      changes: new ChangeListeners<Change>('Workspace', { logger: scopeLogger }),
      jobs: new Jobs(scopeLogger),
      logger: scopeLogger,
      now: () => new Date(),
      integrations: createIntegrationAccess(options),
    };
    const ws = this.scope;
    const { logger } = options;
    const syncState = new SyncStateManager(db, { logger });
    const writer = new SyncWriter(db);
    const eventFetcher = new EventFetcher({
      db,
      ws,
      writer,
      signal: this.closing.signal,
      logger,
    });
    this.fetchHistory = (from, calendarIds) => eventFetcher.fetchHistory(from, calendarIds);
    const engine = new SyncEngine(db, { ws, syncState, writer, logger });
    // a reattach writes through SyncWriter, which indexes it, and a detach changes no indexed field;
    // edits to a detached task go through the task commands like any other
    this.detach = new DetachService(db, new TaskReconciler({ db, ws, writer, logger }), {
      logger,
    });
    this.sync = new SyncScheduler({ engine, ws, syncState, logger });
    // detaching makes a task the user's own, so its description can mention; reattaching makes it
    // Linear's again, so it mentions nothing. Either way it is indexed as it now is
    this.detach.onChange((change) => {
      if (change.type === 'kept_local') return;
      const changed = db.select().from(tasks).where(inArray(tasks.id, change.taskIds)).all();
      for (const task of changed) indexMentions(this.scope, task.id, task.description);
    });
    // A synced calendar chosen or dropped syncs its source at once, as a newly switched-on source
    // does: the run gives a selected calendar a full pass and removes a deselected one's events.
    this.scope.changes.add((change) => {
      if (change.area !== 'calendar' || change.type !== 'selection_changed') return;
      const { sourceId } = change.calendar;
      if (sourceId !== null) this.sync.trigger('connected', sourceId);
    });
  }

  static async create(info: WorkspaceInfo, options: WorkspaceOptions): Promise<Workspace> {
    // just handles creating the db file (including running migrations)
    const dbPath = path.join(info.path, WORKSPACE_DB_FILE);
    if (await fileExists(dbPath)) {
      throw new Error(`Workspace database already exists at ${dbPath}`);
    }
    const sqlite = new Database(dbPath);
    // a new database has nothing to restore if migrating fails
    return Workspace.initDb(sqlite, info, options, { dbPath, backupPath: null });
  }

  /**
   * Whether the file at `dbPath` is a DevBrain workspace database: SQLite, starting with this app's
   * first migration (isDevBrainDatabase), which another app's database, drizzle or not, doesn't.
   * Opens it only to read that, and closes it again. Throws what opening throws otherwise (a file
   * that can't be read).
   */
  static isWorkspaceDatabase(dbPath: string, migrationsFolder: string): boolean {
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

  static async open(info: WorkspaceInfo, options: WorkspaceOptions): Promise<Workspace> {
    // handles opening and existing workspace and backing up the exising database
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
    return Workspace.initDb(sqlite, info, options, { dbPath, backupPath });
  }

  private static async initDb(
    sqliteClient: SqliteDatabaseClient,
    info: WorkspaceInfo,
    options: WorkspaceOptions,
    files: { dbPath: string; backupPath: string | null },
  ): Promise<Workspace> {
    // Before migrating: WAL is stored in the file, so from the second open on migrations run under
    // it anyway, and setting it first makes the first open behave the same. Background sync writes
    // while the app reads; WAL keeps readers from waiting on those writes.
    try {
      sqliteClient.pragma('journal_mode = WAL');
      const db = drizzle({ client: sqliteClient, casing: 'snake_case' });
      // leaves foreign keys on once migrations have run
      runMigrations(sqliteClient, db, options.migrationsPath);
      return new Workspace(db, sqliteClient, info, options);
    } catch (error) {
      sqliteClient.close();
      if (!(error instanceof WorkspaceMigrationError)) throw error;
      throw await Workspace.recoverFromFailedMigration(error, files);
    }
  }

  /**
   * A failed migration that was rolled back left the database as it was. One that was committed
   * changed it, so the database is replaced with the backup taken when the workspace was opened.
   * Returns the error to throw: the workspace is never opened after a failed migration.
   */
  private static async recoverFromFailedMigration(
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
        keptAt = `${backupPath}.unrestored-${Date.now()}`;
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

  /**
   * Builds, in the background, each index derived from the workspace's content (search, mentions)
   * that has never been built: on the first open after it was added, or after a migration that
   * changed it, every note's file is read once, for what was saved before then. Every later open
   * finds them built and reads nothing; saves keep them in step. Called by WorkspaceService.open,
   * like sync.start. Each is a job that ignores its signal, so closing waits for it to finish.
   */
  startIndexes(): void {
    if (!isSearchBuilt(this.scope.db)) rebuildSearch(this.scope);
    if (!isMentionsBuilt(this.scope.db)) rebuildMentions(this.scope);
  }

  /**
   * Waits for sync runs, then aborts the workspace's jobs and waits for them, before closing SQLite:
   * note content saves, and search's and mentions' index writes waiting on note files; a sign-in,
   * which stops with a WorkspaceClosedError; and a token refresh, which finishes and stores its
   * tokens. Other calls are not tracked or drained. Every caller shares the same close promise.
   */
  close(): Promise<void> {
    if (!this.closePromise) {
      this.closing.abort(new WorkspaceClosedError());
      this.closePromise = (async () => {
        await this.sync.stop();
        // Last, as jobs asked for after it are refused: a note saved or restored during the wait
        // above is still written and indexed. It waits for a note's content save in flight, whose
        // file is written and its row not yet, and for those queued behind it. A run stopped
        // waiting for a token refresh at once, but the refresh goes on so its tokens are stored (a
        // provider that rotates refresh tokens has replaced the old one by then)
        await this.scope.jobs.shutdown();
        this.sqliteClient.close();
      })();
    }
    return this.closePromise;
  }
}
