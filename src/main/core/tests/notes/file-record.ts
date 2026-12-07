import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { NoteId } from '@common/ids';
import { notes } from '@main/db/schema/notes';

/**
 * What a note's row records of its file (`file_hash`, `file_size`, `file_mtime`), beside what the
 * file on disk is: equal when the row records DevBrain's last write.
 */
export async function fileRecordOf(db: BetterSQLite3Database, id: NoteId, filePath: string) {
  const row = db
    .select({ fileHash: notes.fileHash, fileSize: notes.fileSize, fileMtime: notes.fileMtime })
    .from(notes)
    .where(eq(notes.id, id))
    .get();
  const bytes = await fs.readFile(filePath);
  const { mtimeMs } = await fs.stat(filePath);
  return {
    recorded: row,
    onDisk: {
      fileHash: createHash('sha1').update(bytes).digest('hex'),
      fileSize: bytes.length,
      fileMtime: new Date(Math.floor(mtimeMs)),
    },
  };
}
