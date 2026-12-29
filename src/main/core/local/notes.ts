import { NoteId } from '@common/ids';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { extractFrontmatter, serializeFrontmatter } from './frontmatter';
import { CoreError } from '../shared/errors';
import { isNotFound } from './utils';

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

// where a note's markdown file is, in the folder of the workspace's note files
export function noteFilePath(notesPath: string, id: NoteId): string {
  return path.join(notesPath, `${id}.md`);
}

/**
 * A hash of a note's content (its markdown, without the file's front matter), as `notes.contentHash`
 * holds it: two contents with the same hash are the same text.
 */
export function hashNoteContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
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
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, serializeNoteFile(data, content), { encoding: 'utf8', flag: 'wx' });
}

export async function updateNoteFile(
  filePath: string,
  data: NoteFileFrontmatter,
  content: string,
): Promise<void> {
  // note file writes are attomic so no errors mid write can corrupt it. Each write gets its own
  // temp file, so concurrent writes to one note never rename each other's content into place.
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);

  try {
    // inside the try too: a write that fails part-way (a full disk) leaves a partial temp file
    await fs.writeFile(tmpPath, serializeNoteFile(data, content), 'utf8');
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    // clean up
    await fs.rm(tmpPath, { force: true });
    throw err;
  }
}

export async function readNoteFile(filePath: string): Promise<NoteFileData> {
  // read a note file and validate the font matter
  const raw = await fs.readFile(filePath, 'utf8').catch((error: unknown) => {
    // a file that is gone is this error too, as its message says: a raw ENOENT reached the
    // renderer as "Something went wrong"
    if (isNotFound(error)) throw new MalformedNoteFileError(filePath, error);
    throw error;
  });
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
