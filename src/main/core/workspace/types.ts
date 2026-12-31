import type { WorkspaceId } from '@common/ids';
import type { WorkspaceInfo } from '@common/types';
import type { SecretCipher } from '../integrations/credentials';
import type { OpenExternal } from '../integrations/oauth/types';
import type { FetchFn } from '../integrations/providers/provider';
import type { ProviderRegistry } from '../integrations/providers/registry';
import type { OpenWorkspace } from '../scope';
import type { Logger } from '../shared/logger';

export interface CreateWorkspaceOptions {
  name: string;
  color: string;
}

// what updateWorkspace changes; a field left out keeps its value
export type UpdateWorkspaceOptions = Partial<CreateWorkspaceOptions>;

// What a workspace is built with, from outside core: an argument of what opens, creates or imports
// one (`openWorkspace(app, workspaceOptions, id)`), and never on the app's scope, which most commands
// take to read a setting: what reaches the keychain or the network is in a signature. The main
// process passes the migrations folder, safeStorage, net.fetch and shell.openExternal; tests pass
// fakes. All but the migrations folder are optional, so callers that never connect anything pass
// none of them.
export interface WorkspaceOptions {
  // the folder of drizzle migrations run when a workspace's database is created or opened
  migrationsPath: string;
  // defaults to one that is never available, so connecting is refused and nothing is stored
  cipher?: SecretCipher;
  // defaults to the global fetch; only used to build the default provider registry
  fetch?: FetchFn;
  // defaults to the providers the app ships, built over `fetch`
  providers?: ProviderRegistry;
  // Opens the OAuth sign-in page. Core lets only http and https URLs through to it
  // (docs/security/untrusted-content.md). Defaults to one that refuses, so an OAuth connect fails.
  openExternal?: OpenExternal;
  // where sync logs its runs, and sync and integrations a failing change listener; defaults to the
  // console
  logger?: Logger;
}

// A workspace was registered (created here, or imported from a folder) or renamed/recoloured, or
// the open workspace changed. Opening sends `opening` first, before anything closes, then
// `opened` once the workspace is current, or `openFailed` when it could not be opened. Opening one
// while another is open sends `closed` for the old one in between, once it has closed, in the
// order the transitions ran: opening, closed, opened. The app shows its splash from `opening` on.
// Sent on the app's changes. `opened` carries the open workspace, so the IPC layer can follow its changes.
export type WorkspaceChange =
  | { type: 'created'; workspace: WorkspaceInfo }
  | { type: 'imported'; workspace: WorkspaceInfo }
  | { type: 'updated'; workspace: WorkspaceInfo }
  | { type: 'opening'; workspaceId: WorkspaceId }
  | { type: 'opened'; workspace: OpenWorkspace }
  | { type: 'openFailed'; workspaceId: WorkspaceId }
  | { type: 'closed'; workspaceId: WorkspaceId };
