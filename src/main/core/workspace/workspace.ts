import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import { ArchiveChange, ArchiveService } from '../archive/service';
import { EventService } from '../events/service';
import { EventFetcher } from '../events/fetcher';
import { NoteService } from '../notes/service';
import { ProjectService } from '../projects/service';
import { indexMentions, isMentionsBuilt, rebuildMentions, removeMentionItems } from '../mentions';
import {
  indexCreatedNote,
  indexCreatedTask,
  indexEvent,
  indexNoteContent,
  indexNoteFiles,
  indexProject,
  indexProjects,
  indexTask,
  indexTasks,
  isSearchBuilt,
  rebuildSearch,
  removeFromIndex,
  updateIndexedTitle,
} from '../search';
import { TaskService } from '../tasks/service';
import { TransferService } from '../transfer/service';
import { FALLBACK_TASK_DEFAULTS } from '../tasks/defaults';
import { DetachService } from '../integrations/detach';
import { IntegrationService } from '../integrations/service';
import { createIntegrationServices } from '../integrations/setup';
import { SyncEngine } from '../sync/engine';
import { SyncScheduler } from '../sync/scheduler';
import { SyncStateManager } from '../sync/sync-state';
import { SyncWriter } from '../sync/writer';
import { TaskReconciler } from '../sync/task-reconciler';
import type { CredentialStore } from '../integrations/credential-store';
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
import { projects } from '@main/db/schema/projects';
import { guardOpenExternal } from '../shared/untrusted';
import { WORKSPACE_DB_FILE } from './registry';

type SqliteDatabaseClient = Database.Database;

// the link opener when the caller passes no browser, as tests do; the app always passes one
const noBrowser = async () => {
  throw new Error('No browser is configured to open links');
};

// SQLite's answer for a file that is not a database, or one too damaged to read
function isNotADatabase(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'SQLITE_NOTADB' || code === 'SQLITE_CORRUPT';
}

export class Workspace {
  private readonly closing = new AbortController();
  private closePromise: Promise<void> | null = null;
  readonly notes: NoteService;
  readonly tasks: TaskService;
  readonly projects: ProjectService;
  readonly events: EventService;
  // What the areas written as functions work with (calendars, favorites, mentions, recents, search
  // and time blocks so far): `listCalendars(scope.db)`, `setCalendarVisible(scope, …)`. Their
  // changes come on `scope.changes`.
  readonly scope: WorkspaceScope;
  readonly archive: ArchiveService;
  // importing tasks and notes from files, and exporting them (docs/import-export.md)
  readonly transfer: TransferService;
  readonly integrations: IntegrationService;
  // detachTask and reattachTask for external tasks, and onChange
  readonly detach: DetachService;
  // syncNow, getStatus and onProgress for the app; trigger for focus and resume. Started by
  // WorkspaceService.open, stopped by close()
  readonly sync: SyncScheduler;
  // older history of synced calendars, for a calendar read that reaches before what sync keeps
  private readonly eventFetcher: EventFetcher;
  // for close, which waits for a token refresh in flight
  private readonly credentials: CredentialStore;
  /**
   * Opens a link in the system browser: a synced item's provider page, a meeting link, a link in a
   * description. Only http and https URLs are opened; anything else throws UnsafeUrlError and
   * opens nothing (docs/security/untrusted-content.md).
   */
  readonly openUrl: (url: string) => Promise<void>;

  private constructor(
    private readonly db: BetterSQLite3Database,
    private readonly sqliteClient: SqliteDatabaseClient,
    readonly info: WorkspaceInfo,
    options: WorkspaceOptions,
  ) {
    this.notes = new NoteService(db, info.path, options.logger);
    const taskDefaults = options.taskDefaults ?? (() => FALLBACK_TASK_DEFAULTS);
    this.tasks = new TaskService(db, () => taskDefaults().subtaskInheritanceRules);
    this.projects = new ProjectService(db, this.tasks);
    // a read of a range before what synced calendars mirror fetches it first; eventFetcher is
    // built with the integration services below, before any read can run
    this.events = new EventService(db, (from, calendarIds) =>
      this.eventFetcher.fetchHistory(from, calendarIds),
    );
    const scopeLogger = options.logger ?? consoleLogger;
    this.scope = {
      app: options.app,
      info,
      db,
      notesPath: path.join(info.path, 'notes'),
      changes: new ChangeListeners<Change>('Workspace', { logger: scopeLogger }),
      jobs: new Jobs(scopeLogger),
      logger: scopeLogger,
    };
    // emptying the trash removes the deleted notes' files through the note service
    this.archive = new ArchiveService(db, this.notes);
    // imports create through the services, so search and the change events follow them
    this.transfer = new TransferService({
      tasks: this.tasks,
      notes: this.notes,
      projects: this.projects,
      taskDefaults,
    });
    // the user's own writes; SyncWriter indexes what sync writes. An archived row stays out of
    // search when it is written; restoring it brings it back. A delete drops every row it removed,
    // in its transaction.
    this.tasks.onChange((change) => {
      if (change.type === 'deleted') removeFromIndex(this.scope.db, change.taskIds);
      else if (change.type === 'converted') {
        // the task went to the trash and its project took its place; nothing searched for in the
        // moved tasks or the note changed
        removeFromIndex(this.scope.db, [change.task.id]);
        indexProject(this.scope.db, change.project);
      }
      // a new row has no entry to replace: inserting alone keeps an import linear
      else if (change.type === 'created') indexCreatedTask(this.scope.db, change.task);
      else if (change.task.archivedAt === null) indexTask(this.scope.db, change.task);
    });
    this.projects.onChange((change) => {
      if (change.type === 'deleted') removeFromIndex(this.scope.db, [change.projectId]);
      else if (change.project.archivedAt === null) indexProject(this.scope.db, change.project);
    });
    this.notes.onChange((change) => {
      if (change.type === 'deleted') removeFromIndex(this.scope.db, [change.noteId]);
      else if (change.type === 'created')
        indexCreatedNote(this.scope.db, change.note, change.content);
      else if (change.content === undefined) {
        updateIndexedTitle(this.scope.db, change.note.id, change.note.title);
      }
      // a content save that was running when its note went to the trash finishes after it
      else if (change.note.archivedAt === null) {
        indexNoteContent(this.scope.db, change.note, change.content);
      }
    });
    this.events.onChange((change) => {
      // SyncWriter indexed a fetch's events as it saved them; a note's or task's event link is in
      // neither index
      if (change.type === 'events_fetched' || change.type === 'links_changed') return;
      if (change.type === 'deleted') removeFromIndex(this.scope.db, change.eventIds);
      else indexEvent(this.scope.db, change.event);
    });
    // archived rows leave search and restored ones come back, in the archive's transaction
    this.archive.onChange((change) => this.onArchiveChange(change));

    // Mentions follow the same saves: a source is indexed again whenever its text may have
    // changed (re-indexing unchanged text announces nothing), and a deleted item's rows go with
    // it. A trashed item keeps its rows, which lists leave out until it is restored. A synced
    // item mentions nothing (indexMentions), and sync's own writes aren't indexed.
    this.tasks.onChange((change) => {
      if (change.type === 'deleted') removeMentionItems(this.scope, change.taskIds);
      // the task went to the trash and its project, with its description, took its place
      else if (change.type === 'converted') {
        indexMentions(this.scope, change.project.id, change.project.description);
      } else indexMentions(this.scope, change.task.id, change.task.description);
    });
    this.projects.onChange((change) => {
      if (change.type === 'deleted') removeMentionItems(this.scope, [change.projectId]);
      else indexMentions(this.scope, change.project.id, change.project.description);
    });
    this.notes.onChange((change) => {
      if (change.type === 'deleted') removeMentionItems(this.scope, [change.noteId]);
      // a change without content (a rename, a move to a project) leaves the links as they were
      else if (change.content !== undefined)
        indexMentions(this.scope, change.note.id, change.content);
    });
    this.events.onChange((change) => {
      // a fetch writes synced events, whose descriptions are Google's; a moved link changes no text
      if (change.type === 'events_fetched' || change.type === 'links_changed') return;
      if (change.type === 'deleted') removeMentionItems(this.scope, change.eventIds);
      else indexMentions(this.scope, change.event.id, change.event.description);
    });
    this.archive.onChange((change) => {
      if (change.type !== 'emptied') return;
      removeMentionItems(this.scope, [...change.taskIds, ...change.projectIds, ...change.noteIds]);
    });
    const { credentials, integrations } = createIntegrationServices(
      db,
      options,
      this.closing.signal,
    );
    this.credentials = credentials;
    this.integrations = integrations;
    // a disconnect deletes mirrored rows; they leave search and mentions in its transaction, all or
    // nothing
    integrations.onChange((change) => {
      if (change.type !== 'disconnected') return;
      const { taskIds, projectIds, eventIds } = change.deleted;
      removeFromIndex(this.scope.db, [...taskIds, ...projectIds, ...eventIds]);
      removeMentionItems(this.scope, [...taskIds, ...projectIds, ...eventIds]);
    });
    const { logger } = options;
    const syncState = new SyncStateManager(db, { logger });
    const writer = new SyncWriter(db);
    this.eventFetcher = new EventFetcher({
      db,
      integrations,
      writer,
      signal: this.closing.signal,
      logger,
    });
    const engine = new SyncEngine(db, { integrations, syncState, writer, logger });
    // a reattach writes through SyncWriter, which indexes it, and a detach changes no indexed field;
    // edits to a detached task go through TaskService like any other
    this.detach = new DetachService(db, new TaskReconciler({ db, integrations, writer, logger }), {
      logger,
    });
    this.sync = new SyncScheduler({ engine, integrations, syncState, logger });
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
    this.openUrl = guardOpenExternal(options.openExternal ?? noBrowser);
  }

  private onArchiveChange({ type, taskIds, projectIds, noteIds }: ArchiveChange): void {
    // archived rows are out of search already; dropping them again is a no-op kept for safety
    if (type === 'archived' || type === 'emptied') {
      removeFromIndex(this.scope.db, [...taskIds, ...projectIds, ...noteIds]);
      return;
    }
    // sent inside the restore's transaction, on the same connection, so the rows read here are the
    // restored ones
    if (taskIds.length > 0) {
      indexTasks(
        this.scope.db,
        this.db.select().from(tasks).where(inArray(tasks.id, taskIds)).all(),
      );
    }
    if (projectIds.length > 0) {
      indexProjects(
        this.scope.db,
        this.db.select().from(projects).where(inArray(projects.id, projectIds)).all(),
      );
    }
    // a restore has no note content in hand, so notes are read from their files after it commits;
    // close waits for it as a job. It ignores the job's signal: a restored note left out here would
    // stay out of search until its next save
    if (noteIds.length > 0) {
      indexNoteFiles(this.scope, noteIds);
    }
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
   * Cancels integration authentication, then waits for sync runs, token refreshes in flight, note
   * content saves in flight, and the workspace's jobs (search's and mentions' index writes waiting
   * on note files among them), before closing SQLite. Authentication checks cancellation before touching the
   * database again. Other service calls are not tracked or drained. Every caller shares the same
   * close promise.
   */
  close(): Promise<void> {
    if (!this.closePromise) {
      this.closing.abort(new WorkspaceClosedError());
      this.closePromise = (async () => {
        await this.sync.stop();
        // A run stops waiting for a token refresh at once, but the refresh goes on so its tokens
        // are stored (a provider that rotates refresh tokens has replaced the old one by then)
        await this.credentials.whenIdle();
        // a note's content save in flight: its file is written, its row not yet
        await this.notes.whenIdle();
        // Last, as jobs asked for after it are refused: a restore made during the waits above still
        // has its notes indexed
        await this.scope.jobs.shutdown();
        this.sqliteClient.close();
      })();
    }
    return this.closePromise;
  }
}
