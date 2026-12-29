import type { NoteId } from '@common/ids';
import { notes } from '@main/db/schema/notes';
import type { SQL } from 'drizzle-orm';
import { noteFilePath, readNoteFile } from '../local/notes';
import type { WorkspaceScope } from '../scope';
import { errorClass } from './logger';

// Reading many notes' files to index them, which takes a while, and telling afterwards which of
// them were saved meanwhile. The rows carry that, so nothing is held in memory between the two.

export interface NoteFilesRead {
  // each note's content hash (`notes.contentHash`) from before its file was read
  hashes: Map<NoteId, string | null>;
  // each note's markdown, without its file's front matter
  contents: Map<NoteId, string>;
  // the notes whose files couldn't be read
  unreadable: NoteId[];
}

/**
 * Reads the files of the notes matching `condition`, all of them when left out. One that can't be
 * read is logged, as read for `purpose`, and listed; it never fails the rest. The rows are read in
 * the caller's turn, so a read started in a transaction sees the rows that transaction does.
 */
export async function readNoteFiles(
  { db, notesPath, logger }: Pick<WorkspaceScope, 'db' | 'notesPath' | 'logger'>,
  condition: SQL | undefined,
  purpose: 'search' | 'mentions',
): Promise<NoteFilesRead> {
  const rows = db
    .select({ id: notes.id, contentHash: notes.contentHash })
    .from(notes)
    .where(condition)
    .all();
  const files = await Promise.allSettled(
    rows.map(({ id }) => readNoteFile(noteFilePath(notesPath, id))),
  );
  const read: NoteFilesRead = {
    hashes: new Map(rows.map(({ id, contentHash }) => [id, contentHash])),
    contents: new Map(),
    unreadable: [],
  };
  files.forEach((file, i) => {
    const { id } = rows[i];
    if (file.status === 'fulfilled') read.contents.set(id, file.value.content);
    else {
      read.unreadable.push(id);
      // the class only: the error quotes the note's file path
      logger.error(`Reading note ${id} for ${purpose} failed error=${errorClass(file.reason)}`);
    }
  });
  return read;
}

/**
 * Whether what was read of a note still stands for it: it was among the notes read, and its
 * content wasn't saved since. `note` is its row now, read in the transaction that writes the index,
 * so no save fits in between. A save indexes the content it writes, so a note this is false for
 * keeps what its save wrote. A change to anything else (a rename, a move to a project) leaves the
 * hash, and what was read, as they were.
 */
export function isAsRead(
  read: NoteFilesRead,
  note: { id: NoteId; contentHash: string | null },
): boolean {
  return read.hashes.has(note.id) && read.hashes.get(note.id) === note.contentHash;
}
