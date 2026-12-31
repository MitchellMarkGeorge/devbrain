// The workspace area: what other areas, the IPC layer and the runtime import. connection.ts stays
// inside it: only opening and closing touch a workspace's database file.
export { currentWorkspace, getWorkspace, getWorkspaceByName, listWorkspaces } from './queries';
export {
  closeWorkspace,
  createWorkspace,
  deleteWorkspace,
  openIfNoneOpen,
  openWorkspace,
  setLastPage,
  setWorkspaceSetting,
  updateWorkspace,
} from './commands';
export { importWorkspace } from './import';
export type {
  CreateWorkspaceOptions,
  UpdateWorkspaceOptions,
  WorkspaceChange,
  WorkspaceOptions,
} from './types';
