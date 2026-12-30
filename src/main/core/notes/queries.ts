import type { NoteId } from '@common/ids';
import { listOf, type Note, type NoteListItem, type Page } from '@common/types';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import { SQL, and, desc, eq, exists, gte, inArray, isNotNull, isNull, lt, not } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { linkFilter } from '../events/refs';
import { noteFilePath, readNoteFile } from '../local/notes';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';
import { anyOf, isOneOf } from '../shared/filters';
import { keyset, type PageOptions } from '../shared/pagination';
import { noteAsMarkdown } from '../transfer/markdown-copy';
import { withNoteListDetails } from './details';
import { inNoteOrder } from './order';
import type { NoteFilterOptions, NoteSortOptions } from './types';

// Reads of the workspace's notes. A note's row is in the database and its markdown in its file, so
// what reads the markdown takes the folder of the note files beside the database.

// what a read of a note's file works with
export type NoteRead = Pick<WorkspaceScope, 'db' | 'notesPath'>;

/**
 * The note as the notes list shows it: its row with its project and link (withNoteListDetails),
 * so its page and sheet draw its project as its row does, whatever the project's status. Throws
 * NotFoundError for an unknown note, or one in the trash without `includeArchived` (Trash opens
 * it read-only).
 */
export function getNote(
  db: Db,
  id: NoteId,
  options: { includeArchived?: boolean } = {},
): NoteListItem {
  return withNoteListDetails(db, [findNote(db, id, options)])[0];
}

// the active notes among these, without the list's details; ids of no active note are left out
export function getNotesByIds(db: Db, ids: NoteId[]): Note[] {
  return db
    .select()
    .from(notes)
    .where(and(inArray(notes.id, ids), isNull(notes.archivedAt)))
    .orderBy(desc(notes.createdAt))
    .all();
}

/**
 * The note's row, for the checks before a write: what they read, without the list's details. An
 * active note, or with `includeArchived` one in the trash too. Throws NotFoundError as getNote does.
 */
export function findNote(db: Db, id: NoteId, options: { includeArchived?: boolean } = {}): Note {
  const active = options.includeArchived ? undefined : isNull(notes.archivedAt);
  const note = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, id), active))
    .get();
  if (!note) throw new NotFoundError(id);
  return note;
}

export function listNotes(
  db: Db,
  filter: NoteFilterOptions = {},
  sort: NoteSortOptions = { sortBy: 'updatedAt' },
  page: PageOptions = {},
): Page<NoteListItem> {
  const clauses = [isNull(notes.archivedAt)];

  // one project or any of several; null is the notes in no project
  if (filter.projectId !== undefined) clauses.push(isOneOf(notes.projectId, filter.projectId));

  // an event, or with linkedEventOriginalStart one instance of it (linkFilter)
  const eventLink = linkFilter(db, filter.linkedEventId, filter.linkedEventOriginalStart);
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
      db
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

  const rows = db
    .select()
    .from(notes)
    .where(and(...clauses, pager.after))
    .orderBy(...pager.orderBy)
    .limit(pager.fetchLimit)
    .all();

  // filled after the page is cut, so the lookups cover only the rows returned
  const result = pager.toPage(rows);
  return { ...result, items: withNoteListDetails(db, result.items) };
}

// The markdown of a note, read from its file, without the file's front matter. A note in the trash
// is read with `includeArchived` (Trash opens it read-only). Throws NotFoundError for an unknown
// note, or an archived one without the option, MalformedNoteFileError for a damaged file.
export async function readNoteContent(
  { db, notesPath }: NoteRead,
  id: NoteId,
  options: { includeArchived?: boolean } = {},
): Promise<string> {
  findNote(db, id, options);
  const { content } = await readNoteFile(noteFilePath(notesPath, id));
  return content;
}

/**
 * An active note and its markdown, once the content saves already queued for it have run, so it has
 * the latest. Throws NotFoundError for an unknown or archived note, MalformedNoteFileError for a
 * damaged file.
 */
export function readLatestNote(
  ws: NoteRead & Pick<WorkspaceScope, 'jobs'>,
  id: NoteId,
): Promise<{ note: Note; content: string }> {
  return inNoteOrder(ws, id, async () => {
    const note = findNote(ws.db, id);
    const { content } = await readNoteFile(noteFilePath(ws.notesPath, id));
    return { note, content };
  });
}

/**
 * An active note as Markdown (Copy as Markdown): its title as the heading, then its content, read
 * after the saves already queued for it. Throws as readLatestNote does.
 */
export async function noteToMarkdown(
  ws: NoteRead & Pick<WorkspaceScope, 'jobs'>,
  id: NoteId,
): Promise<string> {
  const { note, content } = await readLatestNote(ws, id);
  return noteAsMarkdown(note.title, content);
}

// The path of an active note's markdown file, for showing it in the file manager. The file may
// be missing. Throws NotFoundError for an unknown or archived note.
export function filePathOfNote({ db, notesPath }: NoteRead, id: NoteId): string {
  findNote(db, id);
  return noteFilePath(notesPath, id);
}
