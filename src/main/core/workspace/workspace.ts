import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import { ArchiveChange, ArchiveService } from '../archive/service';
import { EventService } from '../events/service';
import { EventFetcher } from '../events/fetcher';
import { FavoritesService } from '../favorites/service';
import { RecentsService } from '../recents/service';
import { CalendarService } from '../calendars/service';
import { NoteService } from '../notes/service';
import { ProjectService } from '../projects/service';
import { MentionService } from '../mentions/service';
import { SearchService } from '../search/service';
import { TaskService } from '../tasks/service';
import { TimeBlockService } from '../time-blocks/service';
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
  WorkspaceCorruptError,
  WorkspaceDataMissingError,
  WorkspaceMigrationError,
} from '../shared/errors';
import { errorClass } from '../shared/logger';
import { inArray } from 'drizzle-orm';
import { tasks } from '@main/db/schema/tasks';
import { projects } from '@main/db/schema/projects';
import { guardOpenExternal } from '../shared/untrusted';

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

// the problems quick_check lists in the error's message, at most; the first says the most
const QUICK_CHECK_PROBLEMS_SHOWN = 3;

/**
 * Throws WorkspaceCorruptError when the database fails SQLite's quick_check, or SQLite finds it too
 * damaged to run the check. quick_check reads every page and checks the b-trees and records, like
 * integrity_check, without comparing indexes with their tables, so it takes about a full read of the
 * file. Any other failure (a file that can't be read) is thrown as it is.
 */
function checkDatabaseHealth(sqlite: SqliteDatabaseClient, backupPath: string): void {
  let problems: string[];
  try {
    const rows = sqlite.pragma(`quick_check(${QUICK_CHECK_PROBLEMS_SHOWN})`) as {
      quick_check: string;
    }[];
    problems = rows.map((row) => row.quick_check);
  } catch (error) {
    if (!isNotADatabase(error)) throw error;
    throw new WorkspaceCorruptError(
      backupPath,
      `The workspace database is damaged (${errorClass(error)}); its backup was kept`,
      { cause: error },
    );
  }
  if (problems.length === 1 && problems[0] === 'ok') return;
  throw new WorkspaceCorruptError(
    backupPath,
    `The workspace database failed its health check; its backup was kept: ${problems.join('; ')}`,
  );
}

export class Workspace {
  private readonly closing = new AbortController();
  private closePromise: Promise<void> | null = null;
  readonly notes: NoteService;
  readonly tasks: TaskService;
  readonly projects: ProjectService;
  readonly events: EventService;
  readonly calendars: CalendarService;
  // time scheduled for tasks on the calendar's grid; not searched, and a trashed task's are hidden
  readonly timeBlocks: TimeBlockService;
  readonly archive: ArchiveService;
  readonly favorites: FavoritesService;
  readonly recents: RecentsService;
  readonly search: SearchService;
  // what mentions each item, kept in step with every save like search (startIndexes builds it)
  readonly mentions: MentionService;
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
    this.tasks = new TaskService(db);
    this.projects = new ProjectService(db, this.tasks);
    // a read of a range before what synced calendars mirror fetches it first; eventFetcher is
    // built with the integration services below, before any read can run
    this.events = new EventService(db, (from, calendarIds) =>
      this.eventFetcher.fetchHistory(from, calendarIds),
    );
    this.calendars = new CalendarService(db);
    this.timeBlocks = new TimeBlockService(db);
    // emptying the trash removes the deleted notes' files through the note service
    this.archive = new ArchiveService(db, this.notes);
    this.favorites = new FavoritesService(db);
    this.recents = new RecentsService(db);
    this.search = new SearchService(db, info.path);
    // imports create through the services, so search and the change events follow them
    this.transfer = new TransferService({
      tasks: this.tasks,
      notes: this.notes,
      projects: this.projects,
      taskDefaults: options.taskDefaults ?? (() => FALLBACK_TASK_DEFAULTS),
    });
    // the user's own writes; SyncWriter indexes what sync writes. An archived row stays out of
    // search when it is written; restoring it brings it back. A delete drops every row it removed,
    // in its transaction.
    this.tasks.onChange((change) => {
      if (change.type === 'deleted') this.search.removeFromIndex(change.taskIds);
      else if (change.type === 'converted') {
        // the task went to the trash and its project took its place; nothing searched for in the
        // moved tasks or the note changed
        this.search.removeFromIndex([change.task.id]);
        this.search.indexProject(change.project);
      }
      // a new row has no entry to replace: inserting alone keeps an import linear
      else if (change.type === 'created') this.search.indexCreatedTask(change.task);
      else if (change.task.archivedAt === null) this.search.indexTask(change.task);
    });
    this.projects.onChange((change) => {
      if (change.type === 'deleted') this.search.removeFromIndex([change.projectId]);
      else if (change.project.archivedAt === null) this.search.indexProject(change.project);
    });
    this.notes.onChange((change) => {
      if (change.type === 'deleted') this.search.removeFromIndex([change.noteId]);
      else if (change.type === 'created') this.search.indexCreatedNote(change.note, change.content);
      else if (change.content === undefined) {
        this.search.updateIndexedTitle(change.note.id, change.note.title);
      } else this.search.indexNoteContent(change.note, change.content);
    });
    this.events.onChange((change) => {
      // SyncWriter indexed a fetch's events as it saved them; a note's or task's event link is in
      // neither index
      if (change.type === 'events_fetched' || change.type === 'links_changed') return;
      if (change.type === 'deleted') this.search.removeFromIndex(change.eventIds);
      else this.search.indexEvent(change.event);
    });
    // archived rows leave search and restored ones come back, in the archive's transaction
    this.archive.onChange((change) => this.onArchiveChange(change));

    // Mentions follow the same saves: a source is indexed again whenever its text may have
    // changed (re-indexing unchanged text announces nothing), and a deleted item's rows go with
    // it. A trashed item keeps its rows, which lists leave out until it is restored. A synced
    // item mentions nothing (indexSource), and sync's own writes aren't indexed.
    this.mentions = new MentionService(db, this.notes, options.logger);
    this.tasks.onChange((change) => {
      if (change.type === 'deleted') this.mentions.removeItems(change.taskIds);
      // the task went to the trash and its project, with its description, took its place
      else if (change.type === 'converted') {
        this.mentions.indexSource(change.project.id, change.project.description);
      } else this.mentions.indexSource(change.task.id, change.task.description);
    });
    this.projects.onChange((change) => {
      if (change.type === 'deleted') this.mentions.removeItems([change.projectId]);
      else this.mentions.indexSource(change.project.id, change.project.description);
    });
    this.notes.onChange((change) => {
      if (change.type === 'deleted') this.mentions.removeItems([change.noteId]);
      // a change without content (a rename, a move to a project) leaves the links as they were
      else if (change.content !== undefined)
        this.mentions.indexSource(change.note.id, change.content);
    });
    this.events.onChange((change) => {
      // a fetch writes synced events, whose descriptions are Google's; a moved link changes no text
      if (change.type === 'events_fetched' || change.type === 'links_changed') return;
      if (change.type === 'deleted') this.mentions.removeItems(change.eventIds);
      else this.mentions.indexSource(change.event.id, change.event.description);
    });
    this.archive.onChange((change) => {
      if (change.type !== 'emptied') return;
      this.mentions.removeItems([...change.taskIds, ...change.projectIds, ...change.noteIds]);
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
      this.search.removeFromIndex([...taskIds, ...projectIds, ...eventIds]);
      this.mentions.removeItems([...taskIds, ...projectIds, ...eventIds]);
    });
    const { logger } = options;
    const syncState = new SyncStateManager(db, { logger });
    const writer = new SyncWriter(db, this.search);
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
      for (const task of changed) this.mentions.indexSource(task.id, task.description);
    });
    // A synced calendar chosen or dropped syncs its source at once, as a newly switched-on source
    // does: the run gives a selected calendar a full pass and removes a deselected one's events.
    this.calendars.onChange((change) => {
      const { sourceId } = change.calendar;
      if (change.type !== 'selection_changed' || sourceId === null) return;
      this.sync.trigger('connected', sourceId);
    });
    this.openUrl = guardOpenExternal(options.openExternal ?? noBrowser);
  }

  private onArchiveChange({ type, taskIds, projectIds, noteIds }: ArchiveChange): void {
    // archived rows are out of search already; dropping them again is a no-op kept for safety
    if (type === 'archived' || type === 'emptied') {
      this.search.removeFromIndex([...taskIds, ...projectIds, ...noteIds]);
      return;
    }
    // sent inside the restore's transaction, on the same connection, so the rows read here are the
    // restored ones
    if (taskIds.length > 0) {
      this.search.indexTasks(this.db.select().from(tasks).where(inArray(tasks.id, taskIds)).all());
    }
    if (projectIds.length > 0) {
      this.search.indexProjects(
        this.db.select().from(projects).where(inArray(projects.id, projectIds)).all(),
      );
    }
    // a restore has no note content in hand, so notes are read from their files after it commits;
    // close waits for it through search.whenIdle
    if (noteIds.length > 0) {
      this.search
        .indexNoteFiles(noteIds)
        .catch((error) =>
          console.error(`Indexing restored notes failed error=${errorClass(error)}`),
        );
    }
  }

  static async create(info: WorkspaceInfo, options: WorkspaceOptions): Promise<Workspace> {
    // just handles creating the db file (including running migrations)
    const dbPath = path.join(info.path, 'db.sqlite');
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
    const dbPath = path.join(info.path, 'db.sqlite');
    if (!(await fileExists(dbPath))) {
      throw new WorkspaceDataMissingError(info.id, `No workspace database found at ${dbPath}`);
    }
    const sqlite = new Database(dbPath);
    const backupPath = `${dbPath}.backup`;
    try {
      // The backup is the only copy of the last good database: a damaged one must not replace it
      checkDatabaseHealth(sqlite, backupPath);
      // use native backup method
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
      return new WorkspaceMigrationError(
        `${error.message}, and restoring the backup at ${backupPath} failed`,
        { ...details, cause: restoreError },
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
   * like sync.start.
   */
  startIndexes(): void {
    const build = (name: string, rebuild: () => Promise<unknown>) =>
      rebuild().catch((error) =>
        console.error(`Building the ${name} index failed error=${errorClass(error)}`),
      );
    if (!this.search.isBuilt()) build('search', () => this.search.rebuild());
    if (!this.mentions.isBuilt()) build('mentions', () => this.mentions.rebuild());
  }

  /**
   * Cancels integration authentication, then waits for sync runs, token refreshes in flight, note
   * content saves still queued (the last edits a window sent as it quit), and search's and mentions'
   * index writes waiting on note files, before closing SQLite. Authentication checks cancellation
   * before touching the database again. Other service calls are not tracked or drained: their
   * writes are synchronous, so each has finished by the time close is called. Every caller shares
   * the same close promise.
   */
  close(): Promise<void> {
    if (!this.closePromise) {
      this.closing.abort(new WorkspaceClosedError());
      this.closePromise = (async () => {
        await this.sync.stop();
        // A run stops waiting for a token refresh at once, but the refresh goes on so its tokens
        // are stored (a provider that rotates refresh tokens has replaced the old one by then)
        await this.credentials.whenIdle();
        // note saves write the file, then the row; their changes queue index writes awaited next
        await this.notes.whenIdle();
        // index writes waiting on note files, such as a restore's or a rebuild's
        await this.search.whenIdle();
        await this.mentions.whenIdle();
        this.sqliteClient.close();
      })();
    }
    return this.closePromise;
  }
}
