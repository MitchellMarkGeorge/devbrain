import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { writeFileSync as atomicallyWriteFileSync } from 'atomically';
import { FileExistsError } from '../shared/errors';

// Flushes a rename in `dirPath` to disk. Best effort: Windows cannot open a directory for
// this and some file systems refuse it, and the rename has happened either way.
function syncDirectorySync(dirPath: string): void {
  if (process.platform === 'win32') return;
  let fd: number | undefined;
  try {
    fd = fs.openSync(dirPath, 'r');
    fs.fsyncSync(fd);
  } catch {
    // the file is in place; only its durability across a power loss is less certain
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** syncDirectorySync without blocking: flushes a rename or a new file in `dirPath`, best effort. */
export async function syncDirectory(dirPath: string): Promise<void> {
  if (process.platform === 'win32') return;
  let handle: fsp.FileHandle | undefined;
  try {
    handle = await fsp.open(dirPath, 'r');
    await handle.sync();
  } catch {
    // as in syncDirectorySync
  } finally {
    await handle?.close().catch(() => {});
  }
}

/**
 * Writes `data` to `filePath` and flushes it to disk before returning, so a rename of the file
 * that follows can't put an empty or partial file in place after a power loss. `flag` is fs.open's:
 * `w` replaces the file, `wx` fails when one is there. The directory is not flushed: callers do that
 * once the file is where it belongs (syncDirectory).
 */
export async function writeFileFlushed(
  filePath: string,
  data: string,
  flag: 'w' | 'wx' = 'w',
): Promise<void> {
  const handle = await fsp.open(filePath, flag);
  try {
    await handle.writeFile(data, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Replaces `filePath` with `data` so that a reader, or the next start after a crash, sees either
 * the old content or the new, never a partial file. atomically writes a temp file in the same
 * directory, flushes it and renames it over the target, retrying errors that pass, such as a file
 * held open by antivirus on Windows, for up to a second. Then the directory is flushed, so the
 * rename survives a power loss too. On failure the target is left as it was, and the temp file is
 * gone by the time this throws: atomically only queues an async unlink for it.
 */
export function writeFileAtomicSync(filePath: string, data: string): void {
  let tempPath: string | null = null;
  try {
    atomicallyWriteFileSync(filePath, data, {
      tmpCreated: (created) => {
        tempPath = created;
      },
    });
  } catch (error) {
    if (tempPath !== null) fs.rmSync(tempPath, { force: true });
    throw error;
  }
  syncDirectorySync(path.dirname(filePath));
}

/**
 * Creates `filePath` holding `data`, whole or not at all (see writeFileAtomicSync), and throws
 * FileExistsError when a file is already there. The check comes before the write, so a file another
 * process creates in between can still be replaced; DevBrain only creates files this way when
 * setting up a new folder, where that cannot reasonably happen.
 */
export function createFileAtomicSync(filePath: string, data: string): void {
  if (fs.existsSync(filePath)) throw new FileExistsError(filePath);
  writeFileAtomicSync(filePath, data);
}
