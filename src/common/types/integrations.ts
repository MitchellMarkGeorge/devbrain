import type { ExternalSourceId, IntegrationId, TaskId } from '../ids';

// The integration types the renderer needs, to show connections, their sources, their sync status
// and the badge on a synced row.

// string values, as they are stored in the integration tables' text columns

export enum Provider {
  LINEAR = 'linear',
  GOOGLE_CALENDAR = 'google_calendar',
}

/**
 * What an integration brings in, which groups it on Settings › Integrations, in this order:
 * Calendars, Issues & tasks, Code, Messages.
 */
export const INTEGRATION_KINDS = ['calendars', 'issues', 'code', 'messages'] as const;
export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];

export const INTEGRATION_KIND_LABELS: Record<IntegrationKind, string> = {
  calendars: 'Calendars',
  issues: 'Issues & tasks',
  code: 'Code',
  messages: 'Messages',
};

/** A provider as the app names it, and what it brings, as its row and page say. */
export interface ProviderInfo {
  /** "Google Calendar" */
  name: string;
  /** who signs the account in: "Google rejected the saved sign-in" */
  vendor: string;
  kind: IntegrationKind;
  /** what it brings in, in a line: under its name before it's connected, and on its page */
  blurb: string;
}

export const PROVIDER_INFO: Record<Provider, ProviderInfo> = {
  [Provider.GOOGLE_CALENDAR]: {
    name: 'Google Calendar',
    vendor: 'Google',
    kind: 'calendars',
    blurb: 'Your meetings beside your tasks, with a note for each.',
  },
  [Provider.LINEAR]: {
    name: 'Linear',
    vendor: 'Linear',
    kind: 'issues',
    blurb: 'Issues assigned to you, as tasks with their projects.',
  },
};

/** An integration still to come: listed on Settings › Integrations as "Coming later". */
export interface PlannedIntegration {
  /** its id, as a provider's slug: `github` */
  id: string;
  name: string;
  kind: IntegrationKind;
  blurb: string;
}

export const PLANNED_INTEGRATIONS: readonly PlannedIntegration[] = [
  {
    id: 'github',
    name: 'GitHub',
    kind: 'code',
    blurb: 'Pull requests and branches for the tasks they belong to.',
  },
];

export enum SourceType {
  TASKS = 'tasks',
  EVENTS = 'events',
  // reserved in the schema only; no provider serves it in v1
  VERSION_CONTROL = 'version_control',
}

export enum AuthType {
  OAUTH = 'oauth',
  API_KEY = 'api_key',
}

export enum IntegrationStatus {
  CONNECTED = 'connected',
  DISABLED = 'disabled',
  NEEDS_REAUTH = 'needs_reauth',
}

export enum LinkState {
  // provider-owned and read-only
  SYNCED = 'synced',
  // a local copy that remembers where it came from, ignored by sync
  DETACHED = 'detached',
  // left scope (archived, or hidden for events), restored if it returns
  REMOVED = 'removed',
}

// How a provider can be connected in this build, most recommended first. Linear offers OAuth only
// when the build has its client id; an API key always.
export interface ProviderAuth {
  provider: Provider;
  authMethods: AuthType[];
}

// what the rest of the app sees of a connection: never the credentials
export interface Integration {
  id: IntegrationId;
  provider: Provider;
  authType: AuthType;
  accountLabel: string;
  status: IntegrationStatus;
  sources: ExternalSource[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ExternalSource {
  id: ExternalSourceId;
  sourceType: SourceType;
  enabled: boolean;
  initialSyncCompleted: boolean;
  lastSyncedAt: Date | null;
  lastError: string | null;
  // after a rate-limited run, the provider's stated retry time; null otherwise
  retryAt: Date | null;
}

// the `external` field on Task, Project and Event read models
export interface ExternalRef {
  provider: Provider;
  state: LinkState;
  key: string | null; // ENG-123
  url: string;
  statusLabel: string | null; // "In Review"
  priorityLabel: string | null; // "Urgent"
  lastSyncedAt: Date;
}

// one source's sync state, for a status indicator and the settings page (sync.status)
export interface SourceSyncStatus {
  sourceId: ExternalSourceId;
  integrationId: IntegrationId;
  provider: Provider;
  sourceType: SourceType;
  // the integration's status; a source syncs only while it is connected
  status: IntegrationStatus;
  enabled: boolean;
  // a run is in flight
  running: boolean;
  lastSyncedAt: Date | null;
  lastError: string | null;
  retryAt: Date | null;
}

// the entity types a write touched, so the renderer refetches only those queries; the values are
// the ChangedEntity names they refetch
// What a sync write changed, by the entity the renderer refetches for (the ChangeTracker records
// them as they are). NOTE is a note whose event link sync moved to keep it on its occurrence: sync
// never writes a note otherwise.
export enum SyncEntityType {
  TASK = 'task',
  PROJECT = 'project',
  EVENT = 'event',
  CALENDAR = 'calendar',
  NOTE = 'note',
}

export interface EntityCounts {
  tasks: number;
  projects: number;
  events: number;
}

// counts of mirrored items, synced or removed: detached ones are already local and never touched
export interface DisconnectCounts {
  // deleted with their links
  deleted: EntityCounts;
  // kept as local copies: synced ones are detached, removed (archived or hidden) ones stay so
  kept: EntityCounts;
}

// Tasks a disconnect kept as local copies that came back to an account connected again: the next
// sync matched them to its tasks source, and they stay detached until reattached (or left local)
export interface KeptCopies {
  tasks: number;
}

// what reattaching an account's kept copies did
export interface ReattachKeptResult {
  // tasks synced again, subtasks included
  reattached: number;
  // the kept tasks, each with its subtasks, that stay local copies, and why
  failed: { taskId: TaskId; message: string }[];
}

export interface DisconnectResult extends DisconnectCounts {
  changed: SyncEntityType[];
  // whether the provider confirmed the grant revoked; false for an API key, which has nothing to
  // revoke, and when revoking failed or timed out
  revoked: boolean;
}
