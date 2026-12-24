import path from 'node:path';
import fs from 'node:fs/promises';
import { isErrnoException, isNotFound } from '../local/fs';
import { WorkspaceImportError } from '../shared/errors';
import { WORKSPACE_DB_FILE } from './registry';

// The file work behind importing a workspace folder: checking what was picked, and copying it in.

// Left behind in a folder by SQLite or by Workspace.open, and never copied by import: the shared
// memory index is rebuilt on open, and the backup is of the other computer's last open. The WAL
// (db.sqlite-wal) is copied, as it can hold committed writes not yet in db.sqlite.
export const NOT_IMPORTED = new Set([`${WORKSPACE_DB_FILE}-shm`, `${WORKSPACE_DB_FILE}.backup`]);

export function notAWorkspace(folder: string): WorkspaceImportError {
  return new WorkspaceImportError(
    'not_a_workspace',
    `${path.basename(folder)} is not a DevBrain workspace folder: it has no workspace database`,
  );
}

// a permission error reading the folder or its files; anything else is thrown as it is
export function unreadable(error: unknown, folder: string): unknown {
  if (isErrnoException(error) && (error.code === 'EACCES' || error.code === 'EPERM')) {
    return new WorkspaceImportError(
      'unreadable',
      `DevBrain doesn't have permission to read ${path.basename(folder)}`,
    );
  }
  return error;
}

// The folder's real path, symlinks resolved, so two paths to one folder compare equal. Throws
// WorkspaceImportError for nothing there (`not_a_workspace`), a file, or a folder that can't be
// read (`unreadable`).
export async function realFolder(folderPath: string): Promise<string> {
  let real: string;
  try {
    real = await fs.realpath(folderPath);
    if (!(await fs.stat(real)).isDirectory()) throw notAWorkspace(folderPath);
    await fs.access(real, fs.constants.R_OK | fs.constants.X_OK);
  } catch (error) {
    if (isNotFound(error)) {
      throw new WorkspaceImportError('not_a_workspace', `There is no folder at ${folderPath}`);
    }
    throw unreadable(error, folderPath);
  }
  return real;
}

// the folder's database must be a file this process can read
export async function assertReadableFile(filePath: string, folder: string): Promise<void> {
  try {
    if (!(await fs.stat(filePath)).isFile()) throw notAWorkspace(folder);
    await fs.access(filePath, fs.constants.R_OK);
  } catch (error) {
    if (isNotFound(error)) throw notAWorkspace(folder);
    throw unreadable(error, folder);
  }
}

// Copies the whole folder (database, WAL, notes) except what NOT_IMPORTED lists. Never overwrites:
// `destination` must not exist yet.
export async function copyWorkspaceFolder(source: string, destination: string): Promise<void> {
  try {
    await fs.cp(source, destination, {
      recursive: true,
      errorOnExist: true,
      force: false,
      filter: (from) => path.dirname(from) !== source || !NOT_IMPORTED.has(path.basename(from)),
    });
  } catch (error) {
    throw unreadable(error, source);
  }
}
