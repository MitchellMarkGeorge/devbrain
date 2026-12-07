import { NoteId } from '@common/ids';
import { load, dump } from 'js-yaml';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { extractFrontmatter } from './frontmatter';
import { CoreError } from '../shared/errors';

export type NoteFileFrontmatter = {
  id: NoteId;
  title: string;
};

// A note file as read: its front matter's id and title, null when it has none (the note's row
// has both), and its body.
export interface NoteFileData {
  id: string | null;
  title: string | null;
  content: string;
}

/**
 * A note file as DevBrain wrote it, kept in its row (`notes.file_hash`, `file_size`, `file_mtime`)
 * to tell a later change made outside from its own writes: a SHA-1 of the bytes written, in hex,
 * their length, and the file's modification time once in place, to the millisecond.
 */
export interface NoteFileRecord {
  fileHash: string;
  fileSize: number;
  fileMtime: Date;
}

// the keys DevBrain writes; every other key in a note's front matter belongs to someone else
const OWN_KEYS = new Set(['id', 'title']);

// A note file whose front matter isn't valid YAML, or isn't `key: value` pairs: it can't be shown
// or saved without losing what is there.
export class MalformedNoteFileError extends CoreError {
  readonly code = 'malformed_note_file';
  constructor(filePath: string, cause: unknown) {
    super(`Note file has invalid front matter: ${filePath}`);
    this.name = 'MalformedNoteFileError';
    this.cause = cause;
  }
}

// A note whose file isn't there: deleted or moved outside DevBrain, or not yet put back by a sync.
export class NoteFileMissingError extends CoreError {
  readonly code = 'note_file_missing';
  constructor(filePath: string) {
    super(`Note file is missing: ${filePath}`);
    this.name = 'NoteFileMissingError';
  }
}

// A note file split up: its front matter as parsed, the YAML of the keys other than id and title
// (to write back as it was), and its body.
interface ParsedNoteFile {
  attrs: Record<string, unknown>;
  others: string;
  content: string;
}

/**
 * A note file as written: `id` and `title`, then `others` (the YAML of front matter keys added by
 * another app, as read by parseNoteFile, kept as they were), then the body.
 */
export function serializeNoteFile(data: NoteFileFrontmatter, content: string, others = ''): string {
  return `---\n${dump({ id: data.id, title: data.title })}${others}---\n${content}`;
}

// Creates a note file, failing if a file is there already. Resolves with what it wrote.
export async function writeNoteFile(
  filePath: string,
  data: NoteFileFrontmatter,
  content: string,
): Promise<NoteFileRecord> {
  const bytes = Buffer.from(serializeNoteFile(data, content), 'utf8');
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, bytes, { flag: 'wx' });
  return recordOf(filePath, bytes);
}

/**
 * Writes a note's file with this title and content, keeping the front matter keys other than `id`
 * and `title` that the file has, in their order (another app's `tags`). A missing file is written
 * anew. Resolves with what it wrote. Throws MalformedNoteFileError, writing nothing, for a file
 * whose front matter can't be read, so a save never drops what another app wrote there.
 */
export async function updateNoteFile(
  filePath: string,
  data: NoteFileFrontmatter,
  content: string,
): Promise<NoteFileRecord> {
  const current = await readParsedNoteFile(filePath);
  return replaceNoteFile(filePath, serializeNoteFile(data, content, current?.others));
}

/**
 * Rewrites the title in a note's front matter, keeping its body and its other keys. Resolves with
 * what it wrote, or null, writing nothing, when the file is missing (a rename doesn't bring it
 * back). Throws MalformedNoteFileError, writing nothing, for front matter that can't be read.
 */
export async function retitleNoteFile(
  filePath: string,
  data: NoteFileFrontmatter,
): Promise<NoteFileRecord | null> {
  const current = await readParsedNoteFile(filePath);
  if (!current) return null;
  return replaceNoteFile(filePath, serializeNoteFile(data, current.content, current.others));
}

/**
 * Reads a note file, leniently: a file with no front matter is all body, and front matter without
 * an `id` or `title` (or with one that isn't text) reads as null for it; the note's row has both,
 * and the next save writes them back. Throws NoteFileMissingError for a missing file, and
 * MalformedNoteFileError for front matter that isn't valid YAML.
 */
export async function readNoteFile(filePath: string): Promise<NoteFileData> {
  const current = await readParsedNoteFile(filePath);
  if (!current) throw new NoteFileMissingError(filePath);
  const { attrs, content } = current;
  return { id: textOrNull(attrs.id), title: textOrNull(attrs.title), content };
}

/**
 * Writes the file of a note whose file is missing, empty, with its id and title. Resolves with what
 * it wrote, or null, writing nothing, when a file is there (put back meanwhile).
 */
export async function recreateNoteFile(
  filePath: string,
  data: NoteFileFrontmatter,
): Promise<NoteFileRecord | null> {
  try {
    return await writeNoteFile(filePath, data, '');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null;
    throw error;
  }
}

export async function deleteNoteFile(filePath: string): Promise<void> {
  await fs.rm(filePath, { force: true });
}

// writes the file whole, atomically: no error mid write can leave it half written. Each write gets
// its own temp file, so concurrent writes to one note never rename each other's content into place.
// Resolves with what it wrote.
async function replaceNoteFile(filePath: string, text: string): Promise<NoteFileRecord> {
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  const bytes = Buffer.from(text, 'utf8');

  await fs.writeFile(tmpPath, bytes);
  try {
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    // clean up
    await fs.rm(tmpPath, { force: true });
    throw err;
  }
  return recordOf(filePath, bytes);
}

// The record of `bytes`, just written to `filePath`: its modification time is read back once the
// file is in place (a rename keeps the temp file's).
async function recordOf(filePath: string, bytes: Buffer): Promise<NoteFileRecord> {
  const { mtimeMs } = await fs.stat(filePath);
  return {
    fileHash: createHash('sha1').update(bytes).digest('hex'),
    fileSize: bytes.length,
    fileMtime: new Date(Math.floor(mtimeMs)),
  };
}

// the file split up, or null when there is none
async function readParsedNoteFile(filePath: string): Promise<ParsedNoteFile | null> {
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  return parseNoteFile(raw, filePath);
}

// Throws MalformedNoteFileError for front matter that isn't valid YAML, or isn't `key: value` pairs.
function parseNoteFile(raw: string, filePath: string): ParsedNoteFile {
  let document;
  try {
    document = extractFrontmatter<Record<string, unknown>>(raw);
  } catch (error) {
    throw new MalformedNoteFileError(filePath, error);
  }
  const { data, source } = document;
  // a file with no front matter starts with its body, after any byte order mark
  const content = source === null ? document.content.replace(/^\ufeff/, '') : document.content;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new MalformedNoteFileError(filePath, new Error('front matter is not a mapping'));
  }
  return { attrs: data, others: otherKeysYaml(source ?? '', data), content };
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/**
 * The YAML of the front matter's keys other than `id` and `title`, in their order, ending in a
 * newline (or empty for none). Each key's lines are kept as written, with the comments above them,
 * so a save changes nothing of them. When the text can't be split by key that way (a flow mapping,
 * a quoted multi-line key), the parsed values are written out again instead: the same values,
 * perhaps laid out differently.
 */
function otherKeysYaml(source: string, attrs: Record<string, unknown>): string {
  const wanted = Object.fromEntries(Object.entries(attrs).filter(([key]) => !OWN_KEYS.has(key)));
  if (Object.keys(wanted).length === 0) return '';

  const kept = keepEntries(source);
  if (kept !== null) {
    try {
      if (isDeepStrictEqual(load(kept) ?? {}, wanted)) return kept;
    } catch {
      // fall through to writing the values out
    }
  }
  return dump(wanted);
}

// The top-level entries of a block mapping other than id and title, as written, or null when the
// text doesn't split into entries. An entry starts on a line at the left margin that isn't a
// comment or a sequence item (those continue the entry above, as `tags:` then `- work` does) and
// runs to the next one; comment lines go with the entry below them.
function keepEntries(source: string): string | null {
  const lines = source.replace(/^\n/, '').split('\n');
  if (lines.at(-1) === '') lines.pop();

  const entries: string[][] = [];
  let pending: string[] = [];
  for (const line of lines) {
    const startsEntry = /^[^\s#-]|^-[^\s]/.test(line);
    if (startsEntry) {
      entries.push([...pending, line]);
      pending = [];
    } else if (/^#/.test(line) || line.trim() === '') {
      pending.push(line);
    } else if (entries.length === 0) {
      return null;
    } else {
      entries.at(-1)!.push(...pending, line);
      pending = [];
    }
  }

  const keep: string[] = [];
  for (const entry of entries) {
    let parsed: unknown;
    try {
      parsed = load(entry.join('\n'));
    } catch {
      return null;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const keys = Object.keys(parsed);
    if (keys.length !== 1) return null;
    if (!OWN_KEYS.has(keys[0])) keep.push(...entry);
  }
  // comments after the last entry stay at the end
  if (keep.length > 0) keep.push(...pending);
  return keep.length === 0 ? '' : `${keep.join('\n')}\n`;
}
