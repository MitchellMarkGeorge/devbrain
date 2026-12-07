import type { SecretCipher } from '../integrations/credentials';
import type { OpenExternal } from '../integrations/oauth/types';
import type { FetchFn } from '../integrations/providers/provider';
import type { ProviderRegistry } from '../integrations/providers/registry';
import type { Logger } from '../shared/logger';
import type { TaskDefaults } from '../tasks/defaults';

export interface CreateWorkspaceOptions {
  name: string;
  color: string;
}

// what WorkspaceService.update changes; a field left out keeps its value
export type UpdateWorkspaceOptions = Partial<CreateWorkspaceOptions>;

// how WorkspaceService.delete deletes a workspace: to the OS trash unless `permanently`, and the
// open one unless `permanently` (after a failed trash) or `unopenable` (one that can't be opened)
export interface DeleteWorkspaceOptions {
  permanently?: boolean;
  unopenable?: boolean;
}

// What a workspace needs from outside core. The main process passes the migrations folder,
// safeStorage, net.fetch, shell.openExternal (feature 14) and shell.trashItem; tests pass fakes. All but the
// migrations folder are optional, so callers that never connect anything pass none of them.
export interface WorkspaceOptions {
  // the folder of drizzle migrations run when a workspace's database is created or opened
  migrationsPath: string;
  // defaults to one that is never available, so connecting is refused and nothing is stored
  cipher?: SecretCipher;
  // defaults to the global fetch; only used to build the default provider registry
  fetch?: FetchFn;
  // defaults to the providers the app ships, built over `fetch`
  providers?: ProviderRegistry;
  // Opens the OAuth sign-in page, and links through Workspace.openUrl. Core lets only http and
  // https URLs through to it (docs/security/untrusted-content.md). Defaults to one that refuses,
  // so an OAuth connect fails.
  openExternal?: OpenExternal;
  // Moves a folder to the OS trash: how WorkspaceService.delete deletes a workspace, so it can be
  // put back. Rejects, leaving the folder where it was, where there is no trash. Defaults to one
  // that always rejects, so a delete asks to delete permanently.
  trash?: (folder: string) => Promise<void>;
  // where sync logs its runs, and sync and integrations a failing change listener; defaults to the
  // console
  logger?: Logger;
  // The task settings an import fills missing values from, read at each import. DevBrain passes
  // its settings; defaults to a due date of today and low priority.
  taskDefaults?: () => TaskDefaults;
}
