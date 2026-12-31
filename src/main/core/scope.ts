import type { WorkspaceId } from '@common/ids';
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
import type { ReminderService } from './reminders/service';
import type { ReminderChange } from './reminders/types';
import type { SettingsStore } from './settings/store';
import type { SettingsChange } from './settings/types';
import type { ChangeListeners } from './shared/changes';
import type { Db } from './shared/db';
import type { Jobs } from './shared/jobs';
import type { Logger } from './shared/logger';
import type { SyncScheduler } from './sync/scheduler';
import type { SyncChange } from './sync/types';
import type { TaskChange } from './tasks/types';
import type { TimeBlockChange } from './time-blocks/types';
import type { WorkspaceChange } from './workspace/types';

/**
 * What changed in the app outside any workspace, with the area it came from: `Change`'s counterpart
 * on `AppScope.changes`.
 */
export type AppChange =
  | ({ area: 'settings' } & SettingsChange)
  | ({ area: 'workspace' } & WorkspaceChange);

/**
 * The reusable things every part of the app works with, whichever workspace is open. A function
 * takes the slice of it that it uses, as with WorkspaceScope. Built by openApp, one for as long as
 * the app runs (docs/core/redesign.md, "Scopes"). It holds nothing that reaches the network or the
 * keychain, as most commands can read it: what a workspace is built with is an argument
 * (WorkspaceOptions).
 */
export interface AppScope {
  // The DevBrain folder this was opened on: the data folder. Kept apart from the devBrainPath
  // setting, which the renderer can write, so what main opens in the file manager is never input.
  rootPath: string;
  // the open settings.json, read with getSetting and written with setSetting (core/settings)
  settingsFile: SettingsStore;
  changes: ChangeListeners<AppChange>;
  logger: Logger;
  // The workspaces open now, by id: one at most, as opening one closes the one before. Only
  // opening and closing write it (workspace/commands.ts).
  open: Map<WorkspaceId, OpenWorkspace>;
  // app-level work: opening, closing and deleting a workspace run one at a time
  // (workspace/order.ts). Never shut down, as the app can close its workspace and open another.
  jobs: Jobs;
  // the current time, for what the app stamps outside any workspace, and each workspace's `now`
  now: () => Date;
}

/**
 * What an area's functions changed in a workspace, each with the area it came from. One stream for
 * the whole workspace (`WorkspaceScope.changes`): an area adds its changes here, and has no
 * listeners of its own (docs/core/redesign.md, "Changes").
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
  | ({ area: 'reminder' } & ReminderChange)
  | ({ area: 'sync' } & SyncChange)
  | ({ area: 'task' } & TaskChange)
  | ({ area: 'taskLink' } & TaskLinkChange)
  | ({ area: 'timeBlock' } & TimeBlockChange);

/**
 * The reusable things a workspace's functions work with: an area's queries take its `db`, and its
 * commands the slice of the scope they use (`Pick<WorkspaceScope, 'db' | 'changes'>`), so a
 * signature says what a function can reach and a test builds only that. Nothing goes here that
 * only one area reads, but `integrations`, which is here so a signature says that too. Built with its
 * OpenWorkspace (workspace/connection.ts), one per open workspace (docs/core/redesign.md, "Scopes").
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
  // what the integrations area connects through; nothing else reads it, so everything
  // that reaches a provider goes through the gate (integrations/gate.ts)
  integrations: IntegrationAccess;
}

/**
 * An open workspace: the scope core's functions work with, the scheduler that syncs its sources,
 * and its reminders, the two with state of their own. Everything else is a function over the scope, and everything that outlives its call is
 * one of the scope's jobs. Its SQLite connection is in neither: only what opened it holds that
 * (workspace/connection.ts), and `close` is over it.
 */
export interface OpenWorkspace {
  // What core's functions work with: `listCalendars(scope.db)`, `setCalendarVisible(scope, …)`. What
  // they change comes on `scope.changes`.
  scope: WorkspaceScope;
  // syncNow and getStatus for the app; trigger for focus and resume. Started by openWorkspace,
  // stopped by `close`
  sync: SyncScheduler;
  // finds what is about to start on its calendar each minute, and sends it on the scope's changes
  // for the app to show; started by openWorkspace, stopped by `close`
  reminders: ReminderService;
  // Stops its sync and its reminders, waits for its jobs and closes its database; every call shares one promise. For
  // the workspace area alone: anything else closes the open workspace with closeWorkspace, which
  // takes it off `app.open` and says so.
  close: () => Promise<void>;
}
