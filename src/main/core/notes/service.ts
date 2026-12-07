import { generateId, NoteId } from '@common/ids';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import {
  SQL,
  and,
  isNull,
  isNotNull,
  desc,
  eq,
  exists,
  gte,
  inArray,
  lt,
  not,
  sql,
} from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import path from 'node:path';
import {
  deleteNoteFile,
  type NoteFileRecord,
  readNoteFile,
  recreateNoteFile,
  retitleNoteFile,
  updateNoteFile,
  writeNoteFile,
} from '../local/notes';
import { listOf, Note, NoteDeleteResult, NoteListItem, Page } from '@common/types';
import { CreateNoteOptions, NoteFilterOptions, NoteSortOptions, UpdateNoteOptions } from './types';
import { stripMarkdown } from '../shared/markdown';
import { InvalidInputError, NotArchivedError, NotFoundError } from '../shared/errors';
import { anyOf, isOneOf } from '../shared/filters';
import { keyset, PageOptions } from '../shared/pagination';
import { ChangeListener, ChangeListeners } from '../shared/changes';
import { withNoteListDetails } from './details';
import { assertNotTrashed } from '../shared/trash';
import { noteAsMarkdown } from '../transfer/markdown-copy';
import { copyTitle } from '../tasks/utils';
import { consoleLogger, errorClass, type Logger } from '../shared/logger';
import { linkColumns, linkFilter } from '../events/refs';

// what a note row shows of its markdown, or null for an empty note
function previewOf(content: string): string | null {
  return stripMarkdown(content.trim()).slice(0, 200) || null;
}

// What a write changed, for in-process subscribers: the workspace keeps search in step, and the IPC
// layer will forward them to the renderer. Sent after both the note's file and its row are written,
// with the row as written. `content` is the note's new markdown when the write changed it; a write
// that leaves the body alone (a rename, a new project or link) has none. `deleted` is sent as the
// delete's last step, inside its transaction, so search drops the note in the same commit; the
// file is removed after.
export type NoteChange =
  | { type: 'created'; note: Note; content: string }
  | { type: 'updated'; note: Note; content?: string }
  | ({ type: 'deleted' } & Omit<NoteDeleteResult, 'fileRemoved'>);

export class NoteService {
  private workspaceNotesPath: string;
  private readonly changes = new ChangeListeners<NoteChange>('Note');
  // the tail of each note's queue of file writes (content saves, renames) and a delete, removed once
  // the queue drains
  private readonly fileWrites = new Map<NoteId, Promise<unknown>>();

  constructor(
    private readonly db: BetterSQLite3Database,
    workspacePath: string,
    private readonly logger: Pick<Logger, 'warn'> = consoleLogger,
  ) {
    this.workspaceNotesPath = path.join(workspacePath, 'notes');
  }

  // returns a function that unsubscribes the listener
  onChange(listener: ChangeListener<NoteChange>): () => void {
    return this.changes.add(listener);
  }

  /**
   * The note as the notes list shows it: its row with its project and link (withNoteListDetails),
   * so its page and sheet draw its project as its row does, whatever the project's status. Throws
   * NotFoundError for an unknown note, or one in the trash without `includeArchived` (Trash opens
   * it read-only).
   */
  getById(id: NoteId, options: { includeArchived?: boolean } = {}): NoteListItem {
    return withNoteListDetails(this.db, [this.findNote(id, options)])[0];
  }

  getByIds(ids: NoteId[]): Note[] {
    return this.activeNotes(inArray(notes.id, ids)).all();
  }

  // the note's row, for the checks before a write: what they read, without the list's details.
  // Throws NotFoundError as getById does.
  // an active note, or with `includeArchived` one in the trash too
  private findNote(id: NoteId, options: { includeArchived?: boolean } = {}): Note {
    const note = options.includeArchived
      ? this.db.select().from(notes).where(eq(notes.id, id)).get()
      : this.activeNotes(eq(notes.id, id)).get();
    if (!note) throw new NotFoundError(id);
    return note;
  }

  async createNote(options: CreateNoteOptions): Promise<Note> {
    const [note] = await this.createNotes([options]);
    return note;
  }

  /**
   * Creates notes, all or none: every file is written first, then every row in one transaction, and
   * on any failure the files written are removed again. A `created` is sent for each note, with its
   * content, as the transaction's last step, so the search index commits with the rows. Returns the
   * notes in the order given. Throws InvalidInputError for a note linked to both an event and a task.
   */
  async createNotes(batch: CreateNoteOptions[]): Promise<Note[]> {
    for (const options of batch) {
      if (options.linkedEventId && options.linkedTaskId) {
        throw new InvalidInputError('Notes cannot be linked to both an event and a task');
      }
    }

    const prepared = batch.map((options) => {
      const id = generateId('note');
      const content = options.content ?? '';
      return {
        content,
        row: {
          id,
          title: options.title ?? '',
          filePath: this.noteFilePath(id),
          preview: previewOf(content),
          projectId: options.projectId ?? null,
          // either, not both
          linkedTaskId: options.linkedTaskId ?? null,
        },
        event: { id: options.linkedEventId, start: options.linkedEventOriginalStart },
      };
    });

    const written: string[] = [];
    try {
      // write the files first then update the DB, with what each write left on disk
      const records: NoteFileRecord[] = [];
      for (const { row, content } of prepared) {
        records.push(await writeNoteFile(row.filePath, { id: row.id, title: row.title }, content));
        written.push(row.filePath);
      }
      return this.db.transaction((tx) => {
        const created = prepared.map(({ row, event, content }, i) => ({
          // the event link normalized in the transaction, so the occurrence it names can't get a
          // row or be cancelled in between
          note: tx
            .insert(notes)
            .values({ ...row, ...records[i], ...linkColumns(tx, event.id, event.start) })
            .returning()
            .get(),
          content,
        }));
        for (const { note, content } of created) {
          this.changes.emit({ type: 'created', note, content });
        }
        return created.map(({ note }) => note);
      });
    } catch (err) {
      // undo the file writes
      await Promise.all(written.map((filePath) => deleteNoteFile(filePath)));
      throw err;
    }
  }

  /**
   * Copies a note with its content (the menus' Duplicate) through createNotes: the file first,
   * then the row, and the file removed again if the row fails. The copy is titled "Copy of …" and
   * keeps the project. It links to no event or task: each has at most one note (its event note or
   * task note), which stays the original. It reads the content after the saves already queued for
   * the note, so the copy has the latest.
   * Throws NotFoundError for an unknown or archived note, NoteFileMissingError for a missing file
   * and MalformedNoteFileError for front matter that isn't valid YAML.
   */
  async duplicateNote(id: NoteId): Promise<Note> {
    const [note, content] = await this.latestContent(id);
    return this.createNote({
      title: copyTitle(note.title),
      projectId: note.projectId,
      content,
    });
  }

  /**
   * An active note as Markdown (Copy as Markdown): its title as the heading, then its content, read
   * after the saves already queued for it. Throws as duplicateNote does.
   */
  async toMarkdown(id: NoteId): Promise<string> {
    const [note, content] = await this.latestContent(id);
    return noteAsMarkdown(note.title, content);
  }

  // The path of an active note's markdown file, for showing it in the file manager. The file may
  // be missing. Throws NotFoundError for an unknown or archived note.
  filePathOf(id: NoteId): string {
    this.findNote(id);
    return this.noteFilePath(id);
  }

  // The markdown of a note, read from its file, without the file's front matter: a file with no
  // front matter, or without its id or title, is read as it is (readNoteFile), and the title is
  // always the row's. A note in the trash is read with `includeArchived` (Trash opens it
  // read-only). Throws NotFoundError for an unknown note, or an archived one without the option,
  // NoteFileMissingError for a missing file and MalformedNoteFileError for front matter that isn't
  // valid YAML.
  async readContent(id: NoteId, options: { includeArchived?: boolean } = {}): Promise<string> {
    this.findNote(id, options);
    const { content } = await readNoteFile(this.noteFilePath(id));
    return content;
  }

  /**
   * Writes a new, empty file for an active note whose file is missing (the note's Recreate), behind
   * the file writes queued for it, and empties its preview. A file put back meanwhile is left as
   * it is, and nothing changes. Sends `updated` with the empty content when it wrote one, so search
   * and mentions follow. Resolves with the row. Throws NotFoundError for an unknown note, and
   * AlreadyArchivedError for one in the trash.
   */
  recreateFile(id: NoteId): Promise<Note> {
    return this.enqueue(id, async () => {
      assertNotTrashed(this.db, id);
      const existing = this.findNote(id);
      const record = await recreateNoteFile(this.noteFilePath(id), { id, title: existing.title });
      if (!record) return existing;
      const updatedNote = this.db
        .update(notes)
        .set({ preview: null, ...record })
        .where(eq(notes.id, id))
        .returning()
        .get();
      if (!updatedNote) throw new NotFoundError(id);
      this.changes.emit({ type: 'updated', note: updatedNote, content: '' });
      return updatedNote;
    });
  }

  listNotes(
    filter: NoteFilterOptions = {},
    sort: NoteSortOptions = { sortBy: 'updatedAt' },
    page: PageOptions = {},
  ): Page<NoteListItem> {
    const clauses = [isNull(notes.archivedAt)];

    // one project or any of several; null is the notes in no project
    if (filter.projectId !== undefined) clauses.push(isOneOf(notes.projectId, filter.projectId));

    // an event, or with linkedEventOriginalStart one instance of it (linkFilter)
    const eventLink = linkFilter(this.db, filter.linkedEventId, filter.linkedEventOriginalStart);
    if (eventLink) {
      clauses.push(
        eventLink.linkedEventId === null
          ? isNull(notes.linkedEventId)
          : eq(notes.linkedEventId, eventLink.linkedEventId),
      );
      if (eventLink.linkedEventOriginalStart !== undefined) {
        clauses.push(eq(notes.linkedEventOriginalStart, eventLink.linkedEventOriginalStart));
      }
    }

    if (filter.linkedTaskId !== undefined) {
      clauses.push(
        filter.linkedTaskId === null
          ? isNull(notes.linkedTaskId)
          : eq(notes.linkedTaskId, filter.linkedTaskId),
      );
    }

    if (filter.linkedTo !== undefined) {
      // each kind is a condition on the two link columns; several kinds are any of them
      const kinds = new Set(listOf(filter.linkedTo));
      const conditions: SQL[] = [];
      if (kinds.has('event')) conditions.push(isNotNull(notes.linkedEventId));
      if (kinds.has('task')) conditions.push(isNotNull(notes.linkedTaskId));
      if (kinds.has('none')) {
        conditions.push(and(isNull(notes.linkedEventId), isNull(notes.linkedTaskId)) as SQL);
      }
      clauses.push(anyOf(conditions));
    }

    if (filter.editedFrom != null) clauses.push(gte(notes.updatedAt, filter.editedFrom));
    if (filter.editedBefore != null) clauses.push(lt(notes.updatedAt, filter.editedBefore));

    if (filter.hasTasks !== undefined) {
      // a task made from the note names it; one in the trash does not count
      const made = exists(
        this.db
          .select({ id: tasks.id })
          .from(tasks)
          .where(and(eq(tasks.linkedNoteId, notes.id), isNull(tasks.archivedAt))),
      );
      clauses.push(filter.hasTasks ? made : not(made));
    }

    let sortColumn: SQLiteColumn;
    switch (sort.sortBy) {
      case 'title':
        sortColumn = notes.title;
        break;
      case 'createdAt':
        sortColumn = notes.createdAt;
        break;
      case 'updatedAt':
        sortColumn = notes.updatedAt;
        break;
    }

    const pager = keyset<Note>(
      {
        sortKey: sort.sortBy,
        sortColumn,
        idColumn: notes.id,
        direction: sort.direction === 'asc' ? 'asc' : 'desc',
        sortValue: (row) => row[sortColumn.name as keyof Note],
        id: (row) => row.id,
      },
      page,
    );

    const rows = this.db
      .select()
      .from(notes)
      .where(and(...clauses, pager.after))
      .orderBy(...pager.orderBy)
      .limit(pager.fetchLimit)
      .all();

    // filled after the page is cut, so the lookups cover only the rows returned
    const result = pager.toPage(rows);
    return { ...result, items: withNoteListDetails(this.db, result.items) };
  }

  /**
   * Writes the note's title and links. A new title is written to the row, then to the file's front
   * matter, behind the file writes already queued for the note (writeTitle); it resolves once the
   * file has it. Throws NotFoundError for an unknown note or event, AlreadyArchivedError for a note
   * in the trash, and InvalidInputError for links to both an event and a task, or an event link
   * normalize refuses (a series without a start, a start that is not one of its occurrences).
   */
  async updateNote(id: NoteId, options: UpdateNoteOptions): Promise<Note> {
    if (options.linkedEventId && options.linkedTaskId) {
      throw new InvalidInputError('Notes cannot be linked to both an event and a task');
    }
    assertNotTrashed(this.db, id);

    const updatedNote = this.db.transaction((tx) => {
      const updates: Partial<
        Pick<
          Note,
          'title' | 'projectId' | 'linkedEventId' | 'linkedEventOriginalStart' | 'linkedTaskId'
        >
      > = {};
      if (options.title !== undefined) updates.title = options.title;
      if (options.projectId !== undefined) updates.projectId = options.projectId;
      // the event link is written as a whole, normalized
      if (options.linkedEventId !== undefined || options.linkedEventOriginalStart !== undefined) {
        Object.assign(
          updates,
          linkColumns(tx, options.linkedEventId, options.linkedEventOriginalStart),
        );
      }
      if (options.linkedTaskId !== undefined) updates.linkedTaskId = options.linkedTaskId;
      return tx.update(notes).set(updates).where(eq(notes.id, id)).returning().get();
    });
    if (!updatedNote) throw new NotFoundError(id);
    this.changes.emit({ type: 'updated', note: updatedNote });
    if (options.title !== undefined) await this.enqueue(id, () => this.writeTitle(id));
    return updatedNote;
  }

  // Saves to one note run one at a time, in the order they were called, so the last call wins: its
  // content is what ends up in the file, the preview and the search index. Each save's file write,
  // preview and change come from its own content, and every call resolves with the row it wrote
  // (or rejects with its own error, which does not stop the saves queued after it). The file keeps
  // the front matter keys another app added (updateNoteFile).
  // Throws NotFoundError for an unknown note or one deleted while saving, AlreadyArchivedError
  // for one in the trash (moved there while saving, too), and MalformedNoteFileError, writing
  // nothing, for a file whose front matter can't be read.
  updateNoteContent(id: NoteId, content: string): Promise<Note> {
    return this.enqueue(id, () => this.saveNoteContent(id, content));
  }

  // Runs `write` after the file writes (and a delete) already queued for the note, so writes to
  // one file run one at a time, in the order called. A failed one doesn't stop those after it.
  private async enqueue<T>(id: NoteId, write: () => Promise<T>): Promise<T> {
    const previous = this.fileWrites.get(id);
    const run = previous ? previous.catch(() => undefined).then(write) : write();
    this.fileWrites.set(id, run);
    try {
      return await run;
    } finally {
      if (this.fileWrites.get(id) === run) this.fileWrites.delete(id);
    }
  }

  // Writes the row's title into the note's file, with its body and other front matter as they are
  // now. The row's title as it is when this runs, so renames queued one behind another leave the
  // last. Records what it wrote in the row, leaving its edited time as the rename set it. Never
  // fails the rename, which the row already has: a missing file stays missing (a save writes it
  // again), and one whose front matter can't be read is left as it is, logged. Either way the next
  // content save writes the title.
  private async writeTitle(id: NoteId): Promise<void> {
    const row = this.db.select({ title: notes.title }).from(notes).where(eq(notes.id, id)).get();
    if (!row) return;
    try {
      const record = await retitleNoteFile(this.noteFilePath(id), { id, title: row.title });
      if (record) {
        this.db
          .update(notes)
          .set({ ...record, updatedAt: sql`${notes.updatedAt}` })
          .where(eq(notes.id, id))
          .run();
      }
    } catch (error) {
      // the class only: the error quotes the note's file path
      this.logger.warn(`Writing note ${id}'s title to its file failed error=${errorClass(error)}`);
    }
  }

  /**
   * Deletes an archived note for good (the UI calls archived items "in the trash"; deleting is
   * only offered there): its row, then its markdown file. An active one throws NotArchivedError.
   * Tasks that link to it are kept and lose the link, by the foreign key's `set null`. Favorites
   * and recents are columns of the row and go with it.
   *
   * It waits behind the note's file writes already queued, so none writes the file again after it
   * is removed; a save called after it finds no note and throws NotFoundError.
   *
   * The file goes after the row's transaction commits, so a failed delete never leaves a row
   * without its file. If removing the file then fails, the delete has still happened and is not
   * undone or reported as an error: the note is gone from the app, the call resolves with
   * `fileRemoved: false`, and the failure is logged. The file stays in the notes folder, which
   * nothing reads without a row. A file already missing counts as removed.
   *
   * Throws NotFoundError for an unknown id, and NotArchivedError for one not in the trash.
   */
  deleteNote(id: NoteId): Promise<NoteDeleteResult> {
    return this.enqueue(id, () => this.removeNote(id));
  }

  private async removeNote(id: NoteId): Promise<NoteDeleteResult> {
    const { linkedTaskId, unlinkedTaskIds } = this.db.transaction((tx) => {
      const existing = tx
        .select({ archivedAt: notes.archivedAt, linkedTaskId: notes.linkedTaskId })
        .from(notes)
        .where(eq(notes.id, id))
        .get();
      if (!existing) throw new NotFoundError(id);
      if (existing.archivedAt === null) throw new NotArchivedError(id);

      // read before the delete clears their link: tasks made from the note, subtasks included
      const linked = tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(eq(tasks.linkedNoteId, id))
        .all()
        .map((row) => row.id);
      tx.delete(notes).where(eq(notes.id, id)).run();
      const change = { noteId: id, linkedTaskId: existing.linkedTaskId, unlinkedTaskIds: linked };
      this.changes.emit({ type: 'deleted', ...change });
      return change;
    });

    // the path the app reads and writes, not the stored filePath, which can predate a move of the
    // workspace folder
    let fileRemoved = true;
    try {
      await deleteNoteFile(this.noteFilePath(id));
    } catch (error) {
      fileRemoved = false;
      // the class only: the error quotes the note's file path
      this.logger.warn(`Removing deleted note ${id}'s file failed error=${errorClass(error)}`);
    }
    return { noteId: id, linkedTaskId, unlinkedTaskIds, fileRemoved };
  }

  /**
   * Removes the markdown files of notes whose rows were deleted (ArchiveService.emptyTrash), each after
   * the file writes already queued for it, as deleteNote does. Resolves with the ids whose file
   * could not be removed, each failure logged by its error class; the file stays in the notes
   * folder, which nothing reads without a row. A note that still has a row is left alone, and a
   * file already missing counts as removed.
   */
  async removeDeletedFiles(noteIds: NoteId[]): Promise<NoteId[]> {
    if (noteIds.length === 0) return [];
    const remaining = new Set(
      this.db
        .select({ id: notes.id })
        .from(notes)
        .where(inArray(notes.id, noteIds))
        .all()
        .map((row) => row.id),
    );
    const failed: NoteId[] = [];
    await Promise.all(
      noteIds
        .filter((id) => !remaining.has(id))
        .map(async (id) => {
          await this.fileWrites.get(id)?.catch(() => undefined);
          try {
            await deleteNoteFile(this.noteFilePath(id));
          } catch (error) {
            failed.push(id);
            // the class only: the error quotes the note's file path
            this.logger.warn(
              `Removing deleted note ${id}'s file failed error=${errorClass(error)}`,
            );
          }
        }),
    );
    return noteIds.filter((id) => failed.includes(id));
  }

  private async saveNoteContent(id: NoteId, content: string): Promise<Note> {
    // one in the trash is read-only; then the active row, which an unknown id has none of
    assertNotTrashed(this.db, id);
    const existing = this.findNote(id);

    const record = await updateNoteFile(
      this.noteFilePath(id),
      { id, title: existing.title },
      content,
    );

    const updatedNote = this.db
      .update(notes)
      .set({
        preview: previewOf(content),
        ...record,
      })
      .where(eq(notes.id, id))
      .returning()
      .get();
    if (!updatedNote) throw new NotFoundError(id);
    this.changes.emit({ type: 'updated', note: updatedNote, content });
    return updatedNote;
  }

  // an active note and its markdown, once the file writes queued for it have run
  private async latestContent(id: NoteId): Promise<[Note, string]> {
    await this.fileWrites.get(id)?.catch(() => undefined);
    const note = this.findNote(id);
    const { content } = await readNoteFile(this.noteFilePath(id));
    return [note, content];
  }

  private noteFilePath(id: NoteId): string {
    return path.join(this.workspaceNotesPath, `${id}.md`);
  }

  private activeNotes(condition: SQL<unknown>) {
    // automatically filters out archived notes
    return (
      this.db
        .select()
        .from(notes)
        .where(and(condition, isNull(notes.archivedAt)))
        // by default sort by created at (come back to this)
        .orderBy(desc(notes.createdAt))
    );
  }
}
