import type { WorkspaceId } from '@common/ids';
import type { Page, WorkspaceInfo } from '@common/types';
import type { AppScope, OpenWorkspace } from '../scope';
import { NotFoundError } from '../shared/errors';
import { paginateArray, type PageOptions } from '../shared/pagination';
import { describeWorkspace, readRegistry } from './registry';

/** The registered workspaces, oldest first, open or not. */
export function listWorkspaces(
  app: Pick<AppScope, 'rootPath'>,
  page: PageOptions = {},
): Page<WorkspaceInfo> {
  const sorted = describeAll(app).sort(
    (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return paginateArray(
    sorted,
    'created',
    (w) => w.createdAt,
    (w) => w.id,
    page,
  );
}

/** A registered workspace, open or not. Throws NotFoundError for an unknown id. */
export function getWorkspace(
  { rootPath }: Pick<AppScope, 'rootPath'>,
  id: WorkspaceId,
): WorkspaceInfo {
  const entry = readRegistry(rootPath)[id];
  if (!entry) throw new NotFoundError(id);
  return describeWorkspace(entry);
}

export function getWorkspaceByName(
  app: Pick<AppScope, 'rootPath'>,
  name: string,
): WorkspaceInfo | null {
  return describeAll(app).find((info) => info.name === name) ?? null;
}

/**
 * The open workspace, or null: `app.open` holds one at most, as opening one closes the one before.
 * For what follows whichever is open (the menu, a sync on focus). Work for a workspace it knows the
 * id of looks it up with `app.open.get(id)`.
 */
export function currentWorkspace({ open }: Pick<AppScope, 'open'>): OpenWorkspace | null {
  const [workspace = null] = open.values();
  return workspace;
}

// every registered workspace with its manifest's details; reads one small file per workspace
function describeAll({ rootPath }: Pick<AppScope, 'rootPath'>): WorkspaceInfo[] {
  return Object.values(readRegistry(rootPath)).map(describeWorkspace);
}
