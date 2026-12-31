import path from 'node:path';
import fs from 'node:fs/promises';
import { generateId, type IntegrationId, type WorkspaceId } from '@common/ids';
import { hexColorSchema } from '@common/color';
import {
  defaultWorkspaceSettings,
  lastPageSchema,
  workspaceIdOfPage,
  workspaceSettingsSchema,
  type WorkspaceInfo,
  type WorkspaceSettings,
} from '@common/types';
import { disconnect, listIntegrations } from '../integrations';
import { directoryExists, isNotFound } from '../local/utils';
import type { AppScope, OpenWorkspace } from '../scope';
import type { DotPathValue, DotPaths } from '../settings/types';
import {
  InvalidInputError,
  WorkspaceDataMissingError,
  WorkspaceNotOpenError,
} from '../shared/errors';
import { connectNewWorkspace, connectWorkspace, startIndexes } from './connection';
import { hasUnreadableManifest, writeManifest } from './manifest';
import { inWorkspaceOrder } from './order';
import { currentWorkspace, getWorkspace } from './queries';
import { readRegistry, registryEntry, writeRegistry } from './registry';
import type { CreateWorkspaceOptions, UpdateWorkspaceOptions, WorkspaceOptions } from './types';

// what a write to a workspace's folder or registry entry works with
type WorkspaceWrite = Pick<AppScope, 'rootPath' | 'open' | 'changes'>;
// what closing the open workspace works with
type WorkspaceClose = Pick<AppScope, 'open' | 'changes'>;

/**
 * Registers a new workspace and creates its database, running migrations, then closes it.
 * Creating never opens a workspace: open it to use it. Returns its info.
 */
export async function createWorkspace(
  app: AppScope,
  workspaceOptions: WorkspaceOptions,
  options: CreateWorkspaceOptions,
): Promise<WorkspaceInfo> {
  const id = generateId('workspace');
  const workspacePath = path.join(app.rootPath, 'workspaces', id);

  // create workspace path with workspace id
  await fs.mkdir(workspacePath, { recursive: true });

  const workspaceInfo: WorkspaceInfo = {
    id,
    name: options.name,
    color: options.color,
    path: workspacePath,
    createdAt: app.now().getTime(),
    lastOpenedAt: null,
    lastPage: null,
    settings: defaultWorkspaceSettings(),
  };

  // The database first, then the registry: a workspace is registered only once it can be opened.
  // If any step fails, nothing is registered, and the half-made directory goes too, or
  // recoverRegistry would register it again from the directories it finds.
  try {
    // create workspace db file and run migrations, then close it until it is opened
    const workspace = await connectNewWorkspace(app, workspaceOptions, workspaceInfo);
    await workspace.close();
    // the name and colour are kept in the folder, so they travel with it (manifest.ts)
    writeManifest(workspacePath, workspaceInfo);
    const workspaces = readRegistry(app.rootPath);
    workspaces[id] = registryEntry(workspaceInfo);
    writeRegistry(app.rootPath, workspaces);
  } catch (error) {
    await fs.rm(workspacePath, { recursive: true, force: true });
    throw error;
  }
  app.changes.emit({ area: 'workspace', type: 'created', workspace: workspaceInfo });
  return workspaceInfo;
}

/**
 * Renames or recolours a workspace, open or not, and returns its updated info. The name is
 * trimmed and must not be empty; the colour must be #rrggbb. Any colour is accepted, not only the
 * six the settings screen offers: workspaces created or recovered before keep theirs. When this
 * is the open workspace, its `info` changes too. The two are stored in the workspace's folder
 * (manifest.ts), so a copy taken from now on carries them. Writes nothing and sends nothing when
 * neither value changes.
 *
 * Throws InvalidInputError for an empty name or an invalid colour, NotFoundError for an unknown
 * id, and WorkspaceDataMissingError when the workspace's folder is gone.
 */
export function updateWorkspace(
  app: WorkspaceWrite & Pick<AppScope, 'jobs'>,
  id: WorkspaceId,
  options: UpdateWorkspaceOptions,
): Promise<WorkspaceInfo> {
  return inWorkspaceOrder(app, async () => writeDetails(app, id, options));
}

function writeDetails(
  app: WorkspaceWrite,
  id: WorkspaceId,
  { name, color }: UpdateWorkspaceOptions,
): WorkspaceInfo {
  const trimmedName = name?.trim();
  if (trimmedName === '') throw new InvalidInputError('A workspace name cannot be empty');
  if (color !== undefined && !hexColorSchema.safeParse(color).success) {
    throw new InvalidInputError(`Not a #rrggbb color: ${color}`);
  }
  const info = getWorkspace(app, id);
  const updated: WorkspaceInfo = {
    ...info,
    name: trimmedName ?? info.name,
    color: color ?? info.color,
  };
  if (updated.name === info.name && updated.color === info.color) return info;

  try {
    writeManifest(updated.path, updated);
  } catch (error) {
    if (!isNotFound(error)) throw error;
    throw new WorkspaceDataMissingError(id, 'Workspace directory not found');
  }
  // an entry from before manifests drops its copy of the details now, rather than at the
  // next start (moveDetailsToManifests)
  const workspaces = readRegistry(app.rootPath);
  const entry = workspaces[id];
  if (
    entry &&
    (entry.name !== undefined || entry.color !== undefined || entry.createdAt !== undefined)
  ) {
    workspaces[id] = registryEntry(entry);
    writeRegistry(app.rootPath, workspaces);
  }
  const open = app.open.get(id);
  if (open) Object.assign(open.scope.info, { name: updated.name, color: updated.color });
  app.changes.emit({ area: 'workspace', type: 'updated', workspace: updated });
  return updated;
}

/**
 * Remembers the page the app was on in a workspace, for "Reopen last page", in its folder's
 * manifest (manifest.ts), so it moves with the folder. Main calls it as the workspace closes,
 * with the page from the window's URL (runtime/last-page.ts). Synchronous and unqueued, so it can
 * run inside the `closed` change of a close the queue is running. Sends no change: the page is
 * read when a workspace opens. Writes nothing when the page is unchanged.
 *
 * The page names its workspace (`/app/wsp_…/tasks`), and must name this one.
 *
 * Throws InvalidInputError for a page outside the app or of another workspace, NotFoundError
 * for an unknown id, and WorkspaceDataMissingError when the workspace's folder is gone.
 */
export function setLastPage(
  app: Pick<AppScope, 'rootPath' | 'open'>,
  id: WorkspaceId,
  page: string,
): void {
  if (!lastPageSchema.safeParse(page).success) {
    throw new InvalidInputError('Not a page in the app');
  }
  if (workspaceIdOfPage(page) !== id) {
    throw new InvalidInputError('Not a page of this workspace');
  }
  const info = getWorkspace(app, id);
  if (info.lastPage === page) return;
  // Called on every close, not by the user: a manifest this version can't read (a newer
  // DevBrain's, or a damaged one the user may yet mend) is left as it is, and the page not kept
  if (hasUnreadableManifest(info.path)) return;
  try {
    writeManifest(info.path, { ...info, lastPage: page });
  } catch (error) {
    if (!isNotFound(error)) throw error;
    throw new WorkspaceDataMissingError(id, 'Workspace directory not found');
  }
  const open = app.open.get(id);
  if (open) open.scope.info.lastPage = page;
}

/**
 * Writes one of a workspace's own settings, or one group of them ('calendar'), by its dot path
 * ('calendar.showTasks'), in its folder's manifest (manifest.ts), leaving the others as they are.
 * The workspace's counterpart of the app's setSetting. When this is the open workspace, its `info`
 * changes too. Synchronous, as a settings write is. Writes nothing and sends nothing when the
 * value is unchanged.
 *
 * Throws InvalidInputError when the settings with the value are not what the schema takes,
 * NotFoundError for an unknown id, and WorkspaceDataMissingError when the workspace's folder is
 * gone.
 */
export function setWorkspaceSetting<P extends DotPaths<WorkspaceSettings>>(
  app: WorkspaceWrite,
  id: WorkspaceId,
  path: P,
  value: DotPathValue<WorkspaceSettings, P>,
): WorkspaceInfo {
  const info = getWorkspace(app, id);
  const parsed = workspaceSettingsSchema.safeParse(
    withValueAt(info.settings, path.split('.'), value),
  );
  if (!parsed.success) throw new InvalidInputError(`Not a value for ${path}`);
  const updated: WorkspaceInfo = { ...info, settings: parsed.data };
  if (JSON.stringify(updated.settings) === JSON.stringify(info.settings)) return info;
  try {
    writeManifest(updated.path, updated);
  } catch (error) {
    if (!isNotFound(error)) throw error;
    throw new WorkspaceDataMissingError(id, 'Workspace directory not found');
  }
  const open = app.open.get(id);
  if (open) open.scope.info.settings = updated.settings;
  app.changes.emit({ area: 'workspace', type: 'updated', workspace: updated });
  return updated;
}

/**
 * Deletes the open workspace: disconnects its integrations, which revokes their grants at the
 * providers and needs the database open, then closes it and removes its directory and registry
 * entry. Throws NotFoundError for an unknown id, and WorkspaceNotOpenError for a workspace that
 * isn't the open one: open it first.
 */
export function deleteWorkspace(
  app: WorkspaceWrite & Pick<AppScope, 'jobs'>,
  id: WorkspaceId,
): Promise<void> {
  return inWorkspaceOrder(app, () => deleteOpen(app, id));
}

async function deleteOpen(app: WorkspaceWrite, id: WorkspaceId): Promise<void> {
  // throws NotFoundError when the id is not in the registry
  const workspaceInfo = getWorkspace(app, id);
  const workspace = app.open.get(id);
  if (!workspace) throw new WorkspaceNotOpenError(id);

  // throw error if there is no workspace directory to delete
  if (!(await directoryExists(workspaceInfo.path))) {
    throw new WorkspaceDataMissingError(id, 'Workspace directory not found');
  }

  // disconnect its integrations while its database is open, then close it
  await disconnectAll(workspace);
  await closeCurrent(app);

  // delete worksapce directory and all its conents (db file and notes)
  await fs.rm(workspaceInfo.path, { recursive: true, force: true });

  const workspaces = readRegistry(app.rootPath);

  // remove workspace from workspaces file
  delete workspaces[id];
  writeRegistry(app.rootPath, workspaces);
}

/**
 * Disconnects every integration of a workspace about to be deleted, so each revokes its grant at
 * its provider. Keeping local copies is the least work, as the database goes next anyway. Best
 * effort: an integration that fails to disconnect does not stop the delete.
 */
async function disconnectAll({ scope }: OpenWorkspace): Promise<void> {
  let integrations: { id: IntegrationId }[];
  try {
    integrations = listIntegrations(scope.db);
  } catch {
    return;
  }
  for (const { id } of integrations) {
    try {
      await disconnect(scope, id, { keepLocalCopies: true });
    } catch {
      // the delete goes ahead
    }
  }
}

// TODO: opening a workspace again after it has been opened should be as cheap as possible;
// if possible, workspaces should be "cached" here

/**
 * Opens a workspace, closing the one open before it, and starts its sync and its index builds. Once
 * the workspace is known to exist it sends `opening`; then `closed` for the one before, once it has
 * closed, and `opened` once this one is in `app.open`, or `openFailed` when it could not be opened,
 * which leaves none open.
 *
 * Throws NotFoundError for an unknown id, WorkspaceDataMissingError when its folder or its database
 * is gone, WorkspaceTooNewError for a database from a newer DevBrain, and WorkspaceMigrationError.
 */
export function openWorkspace(
  app: AppScope,
  workspaceOptions: WorkspaceOptions,
  id: WorkspaceId,
): Promise<OpenWorkspace> {
  return inWorkspaceOrder(app, () => openNow(app, workspaceOptions, id));
}

/**
 * Returns the open workspace, or, while none is open, opens the one `chooseId` picks: null when it
 * picks none. Queued with the other transitions, so a second call waits for the first and finds
 * its workspace open rather than opening it again. Throws what openWorkspace throws.
 */
export function openIfNoneOpen(
  app: AppScope,
  workspaceOptions: WorkspaceOptions,
  chooseId: () => WorkspaceId | null,
): Promise<OpenWorkspace | null> {
  return inWorkspaceOrder(app, async () => {
    const current = currentWorkspace(app);
    if (current) return current;
    const id = chooseId();
    return id === null ? null : openNow(app, workspaceOptions, id);
  });
}

async function openNow(
  app: AppScope,
  workspaceOptions: WorkspaceOptions,
  id: WorkspaceId,
): Promise<OpenWorkspace> {
  // 1. get info from the registry (throws NotFoundError when absent)
  const workspaceInfo = getWorkspace(app, id);

  // 2. make sure the workspace directory exists
  if (!(await directoryExists(workspaceInfo.path))) {
    throw new WorkspaceDataMissingError(id, 'No workspace data found');
  }

  // from here the open changes what is open: listeners show it as opening until `opened`, or
  // `openFailed` once nothing is open
  app.changes.emit({ area: 'workspace', type: 'opening', workspaceId: id });
  let workspace: OpenWorkspace;
  try {
    // 3. close the workspace open now, if any: only one syncs at a time, and its runs settle
    // first
    await closeCurrent(app);

    // 4. back up, open and migrate its database
    workspace = await connectWorkspace(app, workspaceOptions, workspaceInfo);

    try {
      const workspaces = readRegistry(app.rootPath);
      workspaces[id] = {
        ...(workspaces[id] ?? registryEntry(workspaceInfo)),
        lastOpenedAt: app.now().getTime(),
      };
      writeRegistry(app.rootPath, workspaces);
      workspace.sync.start();
      workspace.reminders.start();
      startIndexes(workspace.scope);
      app.open.set(workspace.scope.info.id, workspace);
    } catch (error) {
      await workspace.close();
      throw error;
    }
  } catch (error) {
    app.changes.emit({ area: 'workspace', type: 'openFailed', workspaceId: id });
    throw error;
  }
  app.changes.emit({ area: 'workspace', type: 'opened', workspace });
  return workspace;
}

/**
 * Closes the open workspace, if any, once its sync runs have settled, so nothing writes to its
 * database after this resolves. closeApp calls it on quit.
 */
export function closeWorkspace(app: WorkspaceClose & Pick<AppScope, 'jobs'>): Promise<void> {
  return inWorkspaceOrder(app, () => closeCurrent(app));
}

// Closes the current workspace, waiting for its sync runs to settle. Sends `closed` even when
// closing fails: the workspace is no longer current either way.
async function closeCurrent(app: WorkspaceClose): Promise<void> {
  const current = currentWorkspace(app);
  if (!current) return;
  app.open.delete(current.scope.info.id);
  try {
    await current.close();
  } finally {
    app.changes.emit({ area: 'workspace', type: 'closed', workspaceId: current.scope.info.id });
  }
}

// `node` with the value at `keys` replaced, every object on the way copied
function withValueAt(node: unknown, keys: string[], value: unknown): unknown {
  if (keys.length === 0) return value;
  const [key, ...rest] = keys;
  const record = (node ?? {}) as Record<string, unknown>;
  return { ...record, [key]: withValueAt(record[key], rest, value) };
}
