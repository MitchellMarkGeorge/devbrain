import type { WorkspaceInfo } from '@common/types';
import type { CalendarChange } from './calendars/types';
import type { FavoriteChange } from './favorites/types';
import type { MentionChange } from './mentions/types';
import type { RecentChange } from './recents/types';
import type { ChangeListeners } from './shared/changes';
import type { Db } from './shared/db';
import type { Jobs } from './shared/jobs';
import type { Logger } from './shared/logger';
import type { TimeBlockChange } from './time-blocks/types';

/**
 * What an area's functions changed in a workspace, each with the area it came from. One stream for
 * the whole workspace (`WorkspaceScope.changes`): an area that becomes functions adds its changes
 * here, and stops having an `onChange` of its own (docs/core/redesign.md, "Changes").
 */
export type Change =
  | ({ area: 'calendar' } & CalendarChange)
  | ({ area: 'favorite' } & FavoriteChange)
  | ({ area: 'mention' } & MentionChange)
  | ({ area: 'recent' } & RecentChange)
  | ({ area: 'timeBlock' } & TimeBlockChange);

/**
 * The reusable things a workspace's functions work with: an area's queries take its `db`, and its
 * commands the slice of the scope they use (`Pick<WorkspaceScope, 'db' | 'changes'>`), so a
 * signature says what a function can reach and a test builds only that. Nothing goes here that
 * only one area reads. Built by Workspace, one per open workspace (docs/core/redesign.md,
 * "Scopes").
 */
export interface WorkspaceScope {
  info: WorkspaceInfo;
  // the open connection, or a transaction when one command runs inside another's
  db: Db;
  // the folder of the workspace's note files
  notesPath: string;
  // A listener only reports (the IPC layer's ChangeTracker) or starts work of its own (the sync
  // scheduler); it never writes rows the command's caller relies on.
  changes: ChangeListeners<Change>;
  // starts work that outlives the call, which closing the workspace waits for
  jobs: Jobs;
  logger: Logger;
}
