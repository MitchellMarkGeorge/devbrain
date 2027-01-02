import type { IpcMainInvokeEvent } from 'electron';
import type { WorkspaceId } from '@common/ids';
import type { AppScope, WorkspaceOptions } from '@main/core';
import { noUpdates, type UpdateScope } from '@main/core/updates';
import { noDesktop, type Desktop } from './desktop';

// where the logging middleware writes each call
export interface IpcLogger {
  debug(...params: unknown[]): void;
}

// What every resolver gets, built per call. A route that needs DevBrain or a workspace starts from
// a base procedure (procedures.ts) whose middleware narrows these to non-null.
export interface AppContext {
  // the call's own event
  event: IpcMainInvokeEvent;
  // the app's scope; null when DevBrain could not be loaded (loadCore() in src/main/index.ts
  // returned null)
  app: AppScope | null;
  // What a workspace is built with: the keychain, the network, the migrations. Only the routes that
  // open, create or import one see it (workspaceBuildingProcedure); the other base procedures take it
  // away.
  workspaceOptions: WorkspaceOptions;
  // the workspace the call names, open or not; wsProcedure's middleware looks it up
  workspaceId: WorkspaceId | null;
  // the file manager and the system dialogs, modal to the window that called
  desktop: Desktop;
  // what finding and installing newer versions of DevBrain works with (core/updates); there
  // whether or not DevBrain loaded
  updates: UpdateScope;
  log: IpcLogger;
}

export interface CreateContextOptions {
  event: IpcMainInvokeEvent;
  workspaceId: WorkspaceId | null;
  // null when DevBrain could not be loaded
  app: AppScope | null;
  workspaceOptions: WorkspaceOptions;
  // none when not given: every call to it fails
  desktop?: Desktop;
  // one that never looks when not given
  updates?: UpdateScope;
  log: IpcLogger;
}

const NO_UPDATES = noUpdates('0.0.0');

// Builds a call's context. attachRouter passes the event and the workspace the call names; whoever
// attaches the router adds the app's scope, what workspaces are built with and the logger
export function createContext(options: CreateContextOptions): AppContext {
  return {
    event: options.event,
    app: options.app,
    workspaceOptions: options.workspaceOptions,
    workspaceId: options.workspaceId,
    desktop: options.desktop ?? noDesktop,
    updates: options.updates ?? NO_UPDATES,
    log: options.log,
  };
}
