import { generateId, type NoteId } from '@common/ids';
import type { Note, NoteDeleteResult } from '@common/types';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNotNull, isNull, type SQL } from 'drizzle-orm';
import { linkColumns } from '../events/refs';
import {
  deleteNoteFile,
  hashNoteContent,
  noteFilePath,
  readNoteFile,
  updateNoteFile,
  writeNoteFile,
} from '../local/notes';
import { indexMentions, removeMentionItems } from '../mentions';
import type { WorkspaceScope } from '../scope';
import { indexCreatedNote, indexNoteContent, removeFromIndex, updateIndexedTitle } from '../search';
import type { Db } from '../shared/db';
import {
  AlreadyHasNoteError,
  InvalidInputError,
  NotArchivedError,
  NotFoundError,
} from '../shared/errors';
import { errorClass } from '../shared/logger';
import { stripMarkdown } from '../shared/markdown';
import { assertNotTrashed } from '../shared/trash';
import { copyTitle } from '../tasks';
import { inNoteOrder } from './order';
import { findNote, readLatestNote } from './queries';
import type { CreateNoteOptions, UpdateNoteOptions } from './types';

// Writes of notes. A note's markdown is in its file and the rest in its row, so a write of both
// writes the file first, then the row. Each keeps search and mentions in step in the transaction
// that writes the row; one that leaves the content alone (a rename, a new project or link) leaves
// what the note mentions as it was.
//
// Writes of one note's file run one at a time, in the order asked (inNoteOrder).

// what a note command works with
export type NoteWrite = Pick<WorkspaceScope, 'db' | 'notesPath' | 'changes' | 'jobs' | 'logger'>;

// what removing the files of deleted notes works with
export type NoteFileRemoval = Pick<WorkspaceScope, 'db' | 'notesPath' | 'jobs' | 'logger'>;

export async function createNote(ws: NoteWrite, options: CreateNoteOptions): Promise<Note> {
  const [note] = await createNotes(ws, [options]);
  return note;
}

/**
 * Creates notes, all or none: every file is written first, then every row in one transaction, and
 * on any failure the files written are removed again. They are indexed with the rows. Returns the
 * notes in the order given. Throws InvalidInputError for a note linked to both an event and a task,
 * and AlreadyHasNoteError for one linked to an instance or a task that has a note.
 */
export async function createNotes(ws: NoteWrite, batch: CreateNoteOptions[]): Promise<Note[]> {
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
        filePath: noteFilePath(ws.notesPath, id),
        preview: previewOf(content),
        contentHash: hashNoteContent(content),
        projectId: options.projectId ?? null,
        // either, not both
        linkedTaskId: options.linkedTaskId ?? null,
      },
      event: { id: options.linkedEventId, start: options.linkedEventOriginalStart },
    };
  });

  const written: string[] = [];
  try {
    // write the files first then update the DB
    for (const { row, content } of prepared) {
      await writeNoteFile(row.filePath, { id: row.id, title: row.title }, content);
      written.push(row.filePath);
    }
    return ws.db.transaction((tx) => {
      const released: Note[] = [];
      const created = prepared.map(({ row, event, content }) => {
        // the event link normalized in the transaction, so the occurrence it names can't get a
        // row or be cancelled in between
        const values = { ...row, ...linkColumns(tx, event.id, event.start) };
        released.push(...claimLink(tx, values));
        return { note: tx.insert(notes).values(values).returning().get(), content };
      });
      for (const note of released) {
        updateIndexedTitle(tx, note.id, note.title);
        ws.changes.emit({ area: 'note', type: 'updated', note });
      }
      for (const { note, content } of created) {
        indexCreatedNote(tx, note, content);
        indexMentions({ ...ws, db: tx }, note.id, content);
        ws.changes.emit({ area: 'note', type: 'created', note });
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
 * Throws NotFoundError for an unknown or archived note, MalformedNoteFileError for a damaged file.
 */
export async function duplicateNote(ws: NoteWrite, id: NoteId): Promise<Note> {
  const { note, content } = await readLatestNote(ws, id);
  return createNote(ws, { title: copyTitle(note.title), projectId: note.projectId, content });
}

// Throws NotFoundError for an unknown note or event, AlreadyArchivedError for a note in the trash,
// and InvalidInputError for links to both an event and a task, or an event link normalize
// refuses (a series without a start, a start that is not one of its occurrences), and
// AlreadyHasNoteError for a link to an instance or a task that has another note
export function updateNote(ws: NoteWrite, id: NoteId, options: UpdateNoteOptions): Note {
  if (options.linkedEventId && options.linkedTaskId) {
    throw new InvalidInputError('Notes cannot be linked to both an event and a task');
  }
  assertNotTrashed(ws.db, id);

  let released: Note[] = [];
  const updatedNote = ws.db.transaction((tx) => {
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
    released = claimLink(tx, updates, id);
    const updated = tx.update(notes).set(updates).where(eq(notes.id, id)).returning().get();
    if (!updated) throw new NotFoundError(id);
    for (const note of [...released, updated]) updateIndexedTitle(tx, note.id, note.title);
    return updated;
  });
  for (const note of [...released, updatedNote]) {
    ws.changes.emit({ area: 'note', type: 'updated', note });
  }
  if (options.title !== undefined) queueTitleRewrite(ws, id);
  return updatedNote;
}

// Saves to one note run one at a time, in the order they were called, so the last call wins: its
// content is what ends up in the file, the preview and the search index. Each save's file write,
// preview and change come from its own content, and every call resolves with the row it wrote
// (or rejects with its own error, which does not stop the saves queued after it).
// Throws NotFoundError for an unknown note or one deleted while saving, and AlreadyArchivedError
// for one in the trash (moved there while saving, too).
export function updateNoteContent(ws: NoteWrite, id: NoteId, content: string): Promise<Note> {
  return inNoteOrder(ws, id, () => saveNoteContent(ws, id, content));
}

/**
 * Deletes an archived note for good (the UI calls archived items "in the trash"; deleting is
 * only offered there): its row, then its markdown file. An active one throws NotArchivedError.
 * Tasks that link to it are kept and lose the link, by the foreign key's `set null`. Favorites
 * and recents are columns of the row and go with it.
 *
 * It waits behind the note's content saves already queued, so none writes the file again after
 * it is removed; a save called after it finds no note and throws NotFoundError.
 *
 * The file goes after the row's transaction commits, so a failed delete never leaves a row
 * without its file. If removing the file then fails, the delete has still happened and is not
 * undone or reported as an error: the note is gone from the app, the call resolves with
 * `fileRemoved: false`, and the failure is logged. The file stays in the notes folder, which
 * nothing reads without a row. A file already missing counts as removed.
 *
 * Throws NotFoundError for an unknown id, and NotArchivedError for one not in the trash.
 */
export function deleteNote(ws: NoteWrite, id: NoteId): Promise<NoteDeleteResult> {
  return inNoteOrder(ws, id, () => removeNote(ws, id));
}

/**
 * Removes the markdown files of notes whose rows were deleted (emptyTrash and deleteMany,
 * core/archive), each after the content saves already queued for it, as deleteNote does. Resolves with the ids whose file
 * could not be removed, each failure logged by its error class; the file stays in the notes
 * folder, which nothing reads without a row. A note that still has a row is left alone, and a
 * file already missing counts as removed.
 */
export async function removeDeletedNoteFiles(
  ws: NoteFileRemoval,
  noteIds: NoteId[],
): Promise<NoteId[]> {
  if (noteIds.length === 0) return [];
  const remaining = new Set(
    ws.db
      .select({ id: notes.id })
      .from(notes)
      .where(inArray(notes.id, noteIds))
      .all()
      .map((row) => row.id),
  );
  const failed = new Set<NoteId>();
  await Promise.all(
    noteIds
      .filter((id) => !remaining.has(id))
      .map(async (id) => {
        const removed = await inNoteOrder(ws, id, () => removeNoteFile(ws, id)).catch((error) => {
          // refused, as the workspace is closing: the file stays, like one that can't be removed
          logFileKept(ws, id, error);
          return false;
        });
        if (!removed) failed.add(id);
      }),
  );
  return noteIds.filter((id) => failed.has(id));
}

// what a note row shows of its markdown, or null for an empty note
function previewOf(content: string): string | null {
  return stripMarkdown(content.trim()).slice(0, 200) || null;
}

/**
 * Makes way for a note about to be linked to `link`'s task or instance, as it will be stored (an
 * event link normalized): each has one note. Throws AlreadyHasNoteError when another active note
 * has it. One in the trash gives it up (Restore would have brought it back as that note), staying
 * there as a plain note. `noteId` is the note being linked, when it exists already. Returns the
 * notes unlinked.
 */
function claimLink(
  tx: Db,
  link: Partial<Pick<Note, 'linkedTaskId' | 'linkedEventId' | 'linkedEventOriginalStart'>>,
  noteId?: NoteId,
): Note[] {
  let linked: SQL | undefined;
  if (link.linkedTaskId) {
    linked = eq(notes.linkedTaskId, link.linkedTaskId);
  } else if (link.linkedEventId && link.linkedEventOriginalStart) {
    linked = and(
      eq(notes.linkedEventId, link.linkedEventId),
      eq(notes.linkedEventOriginalStart, link.linkedEventOriginalStart),
    );
  }
  if (!linked) return [];
  const holder = tx
    .select({ id: notes.id })
    .from(notes)
    .where(and(linked, isNull(notes.archivedAt)))
    .get();
  if (holder && holder.id !== noteId) {
    throw new AlreadyHasNoteError(link.linkedTaskId ? 'task' : 'event');
  }
  return tx
    .update(notes)
    .set({ linkedTaskId: null, linkedEventId: null, linkedEventOriginalStart: null })
    .where(and(linked, isNotNull(notes.archivedAt)))
    .returning()
    .all();
}

async function saveNoteContent(ws: NoteWrite, id: NoteId, content: string): Promise<Note> {
  // one in the trash is read-only; then the active row, which an unknown id has none of
  assertNotTrashed(ws.db, id);
  const existing = findNote(ws.db, id);

  await updateNoteFile(noteFilePath(ws.notesPath, id), { id, title: existing.title }, content);

  const note = ws.db.transaction((tx) => {
    const updated = tx
      .update(notes)
      .set({ preview: previewOf(content), contentHash: hashNoteContent(content) })
      .where(eq(notes.id, id))
      .returning()
      .get();
    if (!updated) throw new NotFoundError(id);
    // one that went to the trash while its file was written stays out of search; what it mentions is
    // kept, for its restore
    if (updated.archivedAt === null) indexNoteContent(tx, updated, content);
    indexMentions({ ...ws, db: tx }, id, content);
    return updated;
  });
  ws.changes.emit({ area: 'note', type: 'updated', note });
  return note;
}

/**
 * Rewrites the front matter of a renamed note's file with its title, leaving the body as it is,
 * behind the content saves queued for the note: the file says what the note is called to
 * whatever else reads it. The title is read when its turn comes, so the last rename wins, and a
 * save that was already writing the old title is followed by this. Never rejects: the row holds
 * the title and the app reads it from there, so a file that can't be rewritten is logged (the
 * error's class only) and catches up with the next content save.
 */
function queueTitleRewrite(ws: NoteWrite, id: NoteId): void {
  const logFailure = (error: unknown) =>
    ws.logger.warn(`Rewriting renamed note ${id}'s title failed error=${errorClass(error)}`);
  // the outer catch is for a rewrite refused, as the workspace is closing
  inNoteOrder(ws, id, () => rewriteTitle(ws, id).catch(logFailure)).catch(logFailure);
}

async function rewriteTitle({ db, notesPath }: NoteWrite, id: NoteId): Promise<void> {
  const note = db.select({ title: notes.title }).from(notes).where(eq(notes.id, id)).get();
  // deleted since
  if (!note) return;
  const filePath = noteFilePath(notesPath, id);
  const file = await readNoteFile(filePath);
  if (file.title === note.title) return;
  await updateNoteFile(filePath, { id, title: note.title }, file.content);
}

async function removeNote(ws: NoteWrite, id: NoteId): Promise<NoteDeleteResult> {
  const { linkedTaskId, unlinkedTaskIds } = ws.db.transaction((tx) => {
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
    removeFromIndex(tx, [id]);
    removeMentionItems({ ...ws, db: tx }, [id]);
    ws.changes.emit({ area: 'note', type: 'deleted', ...change });
    return change;
  });

  return { noteId: id, linkedTaskId, unlinkedTaskIds, fileRemoved: await removeNoteFile(ws, id) };
}

/**
 * Removes a deleted note's file and returns whether it is gone, one already missing included. A
 * failure is logged, never thrown. The path is the one the app reads and writes, not the stored
 * filePath, which can predate a move of the workspace folder.
 */
async function removeNoteFile(
  ws: Pick<NoteFileRemoval, 'notesPath' | 'logger'>,
  id: NoteId,
): Promise<boolean> {
  try {
    await deleteNoteFile(noteFilePath(ws.notesPath, id));
    return true;
  } catch (error) {
    logFileKept(ws, id, error);
    return false;
  }
}

function logFileKept(
  { logger }: Pick<NoteFileRemoval, 'logger'>,
  id: NoteId,
  error: unknown,
): void {
  // the class only: the error quotes the note's file path
  logger.warn(`Removing deleted note ${id}'s file failed error=${errorClass(error)}`);
}
