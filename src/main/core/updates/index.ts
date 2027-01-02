// The updates area: what the IPC layer and the runtime import.
export { getUpdateState, type UpdateRead } from './queries';
export {
  checkForUpdates,
  installUpdate,
  openDownloadPage,
  type CheckForUpdatesOptions,
} from './commands';
export { createUpdateScope, noUpdates } from './scope';
export type { UpdateChange, UpdateCheck, Updater, UpdateScope, UpdateScopeOptions } from './types';
