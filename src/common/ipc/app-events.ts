import type { ChangedEntity } from './changes';
import type { ExternalSourceId, IntegrationId, WorkspaceId } from '../ids';

// The events main pushes to the renderer, by name. Each is a delta: it says what changed, and the
// renderer refetches what it shows rather than applying a snapshot.
export interface AppEvents {
  // rows changed outside any mutation's response
  'db.changes': { entities: ChangedEntity[] };
  // after each page a sync run commits
  'sync.progress': {
    sourceId: ExternalSourceId;
    phase: SyncPhase;
    // inserted, updated and removed so far in this run
    itemsApplied: number;
  };
  'integrations.changed': { integrationId: IntegrationId; type: IntegrationChangeType };
  // a source's sync status or settings changed
  'sources.changed': { sourceId: ExternalSourceId };
  // Which workspace is open (null while none is), and which is opening (null when none is). From
  // `opening` set until `id` is it, the app shows its splash; with neither, it shows the picker.
  // A switch sends three: the new one opening, then the old one closed, then the new one open.
  'workspace.changed': { id: WorkspaceId | null; opening: WorkspaceId | null };
  // An app menu item that runs one of the window's commands (New Task, Find…, Go to › Tasks,
  // Export › Tasks as CSV…), sent to the window it was picked in. `command` is the id of a command
  // in the window's registry, so the menu does what the keys and buttons do; `workspaceId` is the
  // workspace open in main when it was picked, and a window showing another drops it.
  'app.command': { command: MenuCommandId; workspaceId: WorkspaceId };
  // A reminder's notification was clicked (src/main/runtime/reminders.ts): the window opens what it
  // was about, or the calendar for one about several items (`target` null). `workspaceId` is the
  // workspace the reminder came from; a window showing another drops it.
  'reminder.open': { workspaceId: WorkspaceId; target: ReminderTarget | null };
}

// What a reminder's notification opens: an event (a series, with the meeting's `originalStart`) or
// time scheduled for a task (`tbk_…`), in its sheet on the calendar. Times are ISO strings.
export interface ReminderTarget {
  id: string;
  startAt: string;
  originalStart: string | null;
}

export type AppEventName = keyof AppEvents;

// core's SyncMode values
export type SyncPhase = 'initial' | 'incremental' | 'reconcile';

// core's IntegrationChange types
export type IntegrationChangeType =
  | 'connected'
  | 'status_changed'
  | 'source_changed'
  | 'disconnected';

// The pages the menu's Go to submenu opens, as the keyboard layer's `nav.<page>` commands name them
export type MenuPage =
  | 'home'
  | 'focus'
  | 'tasks'
  | 'projects'
  | 'notes'
  | 'calendar'
  | 'integrations'
  | 'settings'
  | 'trash';

// The window's commands the app menu runs: the keyboard layer's app-wide commands
// (src/renderer/keyboard/default-keymap.ts), and import and export (the Settings page's flow,
// registered by the workspace layout)
export type MenuCommandId =
  | 'task.new'
  | 'note.new'
  | 'search.open'
  | `nav.${MenuPage}`
  | 'transfer.importTasks'
  | 'transfer.importNotes'
  | 'transfer.exportTasksCsv'
  | 'transfer.exportTasksJson'
  | 'transfer.exportNotes';
