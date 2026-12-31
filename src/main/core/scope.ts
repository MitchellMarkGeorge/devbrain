import type { WorkspaceInfo } from '@common/types';
import type { ArchiveChange } from './archive/types';
import type { CalendarChange } from './calendars/types';
import type { EventChange } from './events/types';
import type { FavoriteChange } from './favorites/types';
import type { IntegrationAccess } from './integrations/access';
import type { IntegrationChange, TaskLinkChange } from './integrations/types';
import type { MentionChange } from './mentions/types';
import type { NoteChange } from './notes/types';
import type { ProjectChange } from './projects/types';
import type { RecentChange } from './recents/types';
import type { SettingsStore } from './settings/store';
import type { SettingsChange } from './settings/types';
import type { ChangeListeners } from './shared/changes';
import type { Db } from './shared/db';
import type { Jobs } from './shared/jobs';
import type { Logger } from './shared/logger';
import type { SyncChange } from './sync/types';
import type { TaskChange } from './tasks/types';
import type { TimeBlockChange } from './time-blocks/types';

/**
 * What changed in the app outside any workspace, with the area it came from: `Change`'s counterpart
 * on `AppScope.changes`.
 */
export type AppChange = { area: 'settings' } & SettingsChange;

/**
 * The reusable things every part of the app works with, whichever workspace is open. A function
 * takes the slice of it that it uses, as with WorkspaceScope. Built by DevBrain, one for as long as
 * the app runs (docs/core/redesign.md, "Scopes").
 */
export interface AppScope {
  // the DevBrain folder
  rootPath: string;
  // the open settings.json, read with getSetting and written with setSetting (core/settings)
  settingsFile: SettingsStore;
  changes: ChangeListeners<AppChange>;
  logger: Logger;
}

/**
 * What an area's functions changed in a workspace, each with the area it came from. One stream for
 * the whole workspace (`WorkspaceScope.changes`): an area that becomes functions adds its changes
 * here, and stops having an `onChange` of its own (docs/core/redesign.md, "Changes").
 */
export type Change =
  | ({ area: 'archive' } & ArchiveChange)
  | ({ area: 'calendar' } & CalendarChange)
  | ({ area: 'event' } & EventChange)
  | ({ area: 'favorite' } & FavoriteChange)
  | ({ area: 'integration' } & IntegrationChange)
  | ({ area: 'mention' } & MentionChange)
  | ({ area: 'note' } & NoteChange)
  | ({ area: 'project' } & ProjectChange)
  | ({ area: 'recent' } & RecentChange)
  | ({ area: 'sync' } & SyncChange)
  | ({ area: 'task' } & TaskChange)
  | ({ area: 'taskLink' } & TaskLinkChange)
  | ({ area: 'timeBlock' } & TimeBlockChange);

/**
 * The reusable things a workspace's functions work with: an area's queries take its `db`, and its
 * commands the slice of the scope they use (`Pick<WorkspaceScope, 'db' | 'changes'>`), so a
 * signature says what a function can reach and a test builds only that. Nothing goes here that
 * only one area reads, but `integrations`, which is here so a signature says that too. Built by Workspace, one per open workspace (docs/core/redesign.md,
 * "Scopes").
 */
export interface WorkspaceScope {
  // the app's scope, for its settings: `getSetting(ws.app, …)`
  app: AppScope;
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
  // the current time; a test fixes it
  now: () => Date;
  // what the integrations area connects through; nothing else reads it (ESLint enforces it), so
  // everything that reaches a provider goes through the gate (integrations/gate.ts)
  integrations: IntegrationAccess;
}
