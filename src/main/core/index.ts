export { DevBrain } from './devbrain';
export type { Workspace } from './workspace/workspace';
export type { AppChange, AppScope, Change, WorkspaceScope } from './scope';
export type {
  CreateWorkspaceOptions,
  UpdateWorkspaceOptions,
  WorkspaceOptions,
} from './workspace/types';
export type { OpenSettingsStore, SettingsChange, SettingsStore } from './settings';
export type { Logger } from './shared/logger';
export { InvalidCursorError } from './shared/pagination';
export type { PageOptions } from './shared/pagination';

import { DevBrain, type OpenDevBrainOptions } from './devbrain';

export type { OpenDevBrainOptions } from './devbrain';

// opens, or with `createIfMissing` creates, the DevBrain folder at `path`; see DevBrain.open
export function openDevBrain(options: OpenDevBrainOptions): Promise<DevBrain> {
  return DevBrain.open(options);
}
