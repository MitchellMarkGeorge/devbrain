import { NoteId } from '@common/ids';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { extractFrontmatter, serializeFrontmatter } from './frontmatter';
import { CoreError } from '../shared/errors';
import { syncDirectory, writeFileFlushed } from './atomic';

export type NoteFileFrontmatter = {
  id: NoteId;
  title: string;
};

export type NoteFileData = NoteFileFrontmatter & { content: string };

const noteFrontmatterSchema = z.object({
  id: z.string(),
  title: z.string(),
});

export class MalformedNoteFileError extends CoreError {
  readonly code = 'malformed_note_file';
  constructor(filePath: string, cause: unknown) {
    super(`Note file is missing or has invalid front matter: ${filePath}`);
    this.name = 'MalformedNoteFileError';
    this.cause = cause;
  }
}

export function serializeNoteFile(data: NoteFileFrontmatter, content: string): string {
  return serializeFrontmatter(data, content);
}

export async function writeNoteFile(
  filePath: string,
  data: NoteFileFrontmatter,
  content: string,
): Promise<void> {
  // create a new note file. fails if there is a file that exists with the same path
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  await writeFileFlushed(filePath, serializeNoteFile(data, content), 'wx');
  await syncDirectory(dir);
}

export async function updateNoteFile(
  filePath: string,
  data: NoteFileFrontmatter,
  content: string,
): Promise<void> {
  // Note file writes are atomic, so no error mid write can corrupt one: the content goes to a temp
  // file, which is flushed to disk before it is renamed over the note, and the directory is flushed
  // after, so a power loss leaves the old note or the new one, never an empty or partial file (as
  // atomic.ts does for settings). Each write gets its own temp file, so concurrent writes to one
  // note never rename each other's content into place.
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);

  try {
    await writeFileFlushed(tmpPath, serializeNoteFile(data, content));
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    // clean up
    await fs.rm(tmpPath, { force: true });
    throw err;
  }
  await syncDirectory(dir);
}

export async function readNoteFile(filePath: string): Promise<NoteFileData> {
  // read a note file and validate the font matter
  const raw = await fs.readFile(filePath, 'utf8');
  const { data: attrs, content: body } = extractFrontmatter<NoteFileFrontmatter>(raw);

  const result = noteFrontmatterSchema.safeParse(attrs);
  if (!result.success) {
    throw new MalformedNoteFileError(filePath, result.error);
  }

  return { id: result.data.id as NoteId, title: result.data.title, content: body };
}

export async function deleteNoteFile(filePath: string): Promise<void> {
  await fs.rm(filePath, { force: true });
}
