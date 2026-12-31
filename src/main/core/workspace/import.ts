import path from 'node:path';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { generateId, isId } from '@common/ids';
import { defaultWorkspaceSettings, type WorkspaceInfo } from '@common/types';
import { markUnreadableNeedsReauth } from '../integrations';
import { isErrnoException, isNotFound } from '../local/utils';
import type { AppScope } from '../scope';
import { FileExistsError, InvalidInputError, WorkspaceImportError } from '../shared/errors';
import { connectWorkspace, isWorkspaceDatabase } from './connection';
import { readManifest, writeManifest, type WorkspaceManifest } from './manifest';
import { inWorkspaceOrder } from './order';
import {
  describeWorkspace,
  readRegistry,
  RECOVERED_COLOR,
  registryEntry,
  WORKSPACE_DB_FILE,
  writeRegistry,
} from './registry';
import type { WorkspaceOptions } from './types';

// Left behind in a folder by SQLite or by connectWorkspace, and never copied by import: the shared
// memory index is rebuilt on open, and the backup is of the other computer's last open. The WAL
// (db.sqlite-wal) is copied, as it can hold committed writes not yet in db.sqlite.
const NOT_IMPORTED = new Set([`${WORKSPACE_DB_FILE}-shm`, `${WORKSPACE_DB_FILE}.backup`]);

/**
 * Adds an existing workspace folder to the list, such as one copied or synced from another
 * computer, and returns its info. It is not opened: open it next to use it.
 *
 * The folder is copied into this DevBrain folder (`workspaces/<id>`) and the copy is what gets
 * registered, so the chosen folder is never changed: not migrated, not written to by sync, and
 * not removed by a later delete. A folder already at that place (one dropped into `workspaces/`
 * by hand) is registered where it is.
 *
 * The id, name and colour come from the folder's manifest (manifest.ts); without one the id is
 * the folder's name when that is a workspace id, else a new one, the name is the folder's name
 * and the colour grey. The copy's database is opened once, which migrates an older one (with the
 * usual backup and restore), and integrations whose credentials can't be decrypted here move to
 * needs_reauth. Then the copy gets a manifest and the registry an entry.
 *
 * Throws InvalidInputError for a relative path; WorkspaceImportError for a folder that is not a
 * workspace (`not_a_workspace`), one already in the list by id or by folder (`already_added`),
 * or one that can't be read (`unreadable`); FileExistsError when `workspaces/<id>` is already
 * taken by an unregistered folder; and what opening throws: WorkspaceTooNewError for a database
 * from a newer DevBrain, WorkspaceMigrationError. On any failure nothing is registered and the
 * copy is removed.
 */
export function importWorkspace(
  app: AppScope,
  workspaceOptions: WorkspaceOptions,
  folderPath: string,
): Promise<WorkspaceInfo> {
  return inWorkspaceOrder(app, () => importFolder(app, workspaceOptions, folderPath));
}

async function importFolder(
  app: AppScope,
  workspaceOptions: WorkspaceOptions,
  folderPath: string,
): Promise<WorkspaceInfo> {
  if (!path.isAbsolute(folderPath)) {
    throw new InvalidInputError(`The folder path must be absolute: ${folderPath}`);
  }
  const source = await realFolder(folderPath);
  const dbPath = path.join(source, WORKSPACE_DB_FILE);
  await assertReadableFile(dbPath, source);

  let manifest: WorkspaceManifest | null;
  try {
    manifest = readManifest(source);
  } catch (error) {
    throw unreadable(error, source);
  }
  const folderName = path.basename(source);
  const id = manifest?.id ?? (isId('workspace', folderName) ? folderName : generateId('workspace'));

  const registry = readRegistry(app.rootPath);
  const sameId = registry[id];
  if (sameId) {
    throw new WorkspaceImportError(
      'already_added',
      `This workspace is already in your list as "${describeWorkspace(sameId).name}"`,
      id,
    );
  }
  for (const info of Object.values(registry).map(describeWorkspace)) {
    if ((await realFolder(info.path).catch(() => info.path)) === source) {
      throw new WorkspaceImportError(
        'already_added',
        `This folder is already in your list as "${info.name}"`,
        info.id,
      );
    }
  }

  const workspacesPath = path.join(app.rootPath, 'workspaces');
  const destination = path.join(await realFolder(workspacesPath).catch(() => workspacesPath), id);
  const inPlace = destination === source;
  if (!inPlace) {
    // checked before the copy, so a folder that never was a workspace is never copied
    if (!isWorkspaceDatabase(dbPath, workspaceOptions.migrationsPath)) throw notAWorkspace(source);
    if (fsSync.existsSync(destination)) throw new FileExistsError(destination);
  }

  const info: WorkspaceInfo = {
    id,
    name: manifest?.name ?? folderName,
    color: manifest?.color ?? RECOVERED_COLOR,
    path: destination,
    createdAt: manifest?.createdAt ?? app.now().getTime(),
    lastOpenedAt: null,
    // the page it was on where it came from
    lastPage: manifest?.lastPage ?? null,
    // and its own settings
    settings: manifest?.settings ?? defaultWorkspaceSettings(),
  };

  try {
    if (!inPlace) await copyWorkspaceFolder(source, destination);
    else if (!isWorkspaceDatabase(dbPath, workspaceOptions.migrationsPath))
      throw notAWorkspace(source);
    // Migrates an older database, and refuses one from a newer DevBrain. Opened on the side, not
    // through openWorkspace: the open workspace stays open and nothing sends opened or closed,
    // and as the ChangeTracker listens only to the open workspace's changes, what changes in this
    // copy (needs_reauth below) reaches no window.
    const workspace = await connectWorkspace(app, workspaceOptions, info);
    try {
      await markUnreadableNeedsReauth(workspace.scope);
    } finally {
      await workspace.close();
    }
    writeManifest(destination, info);
    const workspaces = readRegistry(app.rootPath);
    workspaces[id] = registryEntry(info);
    writeRegistry(app.rootPath, workspaces);
  } catch (error) {
    // only ever the copy this made; a folder registered in place is the user's and stays
    if (!inPlace) await fs.rm(destination, { recursive: true, force: true });
    throw error;
  }
  app.changes.emit({ area: 'workspace', type: 'imported', workspace: info });
  return info;
}

function notAWorkspace(folder: string): WorkspaceImportError {
  return new WorkspaceImportError(
    'not_a_workspace',
    `${path.basename(folder)} is not a DevBrain workspace folder: it has no workspace database`,
  );
}

// a permission error reading the folder or its files; anything else is thrown as it is
function unreadable(error: unknown, folder: string): unknown {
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
async function realFolder(folderPath: string): Promise<string> {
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
async function assertReadableFile(filePath: string, folder: string): Promise<void> {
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
async function copyWorkspaceFolder(source: string, destination: string): Promise<void> {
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
