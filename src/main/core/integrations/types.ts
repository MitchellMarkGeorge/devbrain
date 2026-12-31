import { z } from 'zod';
import type { ExternalSourceId, IntegrationId, TaskId } from '@common/ids';
import type {
  AuthType,
  DateString,
  EventKind,
  EventResponse,
  EventStatus,
  IntegrationStatus,
  OriginalStart,
  ProjectStatus,
  SourceType,
  SyncEntityType,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import {
  eventLinkMetadataSchema,
  projectLinkMetadataSchema,
  taskLinkMetadataSchema,
} from './schema';
import type { DisconnectedItems } from './disconnect';

// Normalised items: what a provider adapter returns. Adapters map into these; sync's writes only
// ever sees these.

export interface ExternalTask {
  externalId: string; // provider's stable id
  key: string | null; // "ENG-123"
  url: string;
  title: string;
  description: string | null; // Markdown
  status: TaskStatus; // already mapped
  priority: TaskPriority; // already mapped
  statusLabel: string | null; // "In Review"
  priorityLabel: string | null; // "Urgent"
  startDate: DateString | null; // YYYY-MM-DD
  dueDate: DateString | null; // YYYY-MM-DD
  completedAt: Date | null; // set only when status is COMPLETED
  createdAt: Date;
  updatedAt: Date; // drives the unchanged check
  parentExternalId: string | null;
  parentKey: string | null; // kept for display when the parent is not mirrored
  parentTitle: string | null;
  projectExternalId: string | null;
  assignedToViewer: boolean; // false in a lookup result means "remove"
  // Put away by the provider but kept, and not deleted: Linear's archived issues. Sync takes an
  // open hidden task out (to the trash, its link removed) and keeps a closed one as the user's
  // record (keepsTask in core/sync/presence.ts). A deleted task is never listed as hidden: a
  // provider reports its id as trashed or gone instead
  hidden: boolean;
}

export interface ExternalProject {
  externalId: string;
  url: string;
  title: string;
  description: string | null;
  status: ProjectStatus; // already mapped
  statusLabel: string | null;
  startDate: DateString | null; // YYYY-MM-DD
  dueDate: DateString | null; // YYYY-MM-DD
  color: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExternalEvent {
  externalId: string; // "<calendarId>:<eventId>"; Google event ids are unique per calendar only
  calendarId: string; // the provider's calendar id
  url: string;
  title: string;
  description: string | null; // Markdown, converted from HTML
  // instants; for an all-day event, its dates' local midnights, which sync does not store
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  // set exactly when allDay is: YYYY-MM-DD, end exclusive
  startDate: DateString | null;
  endDate: DateString | null;
  timeZone: string | null; // IANA zone the event, or its series, is in
  location: string | null;
  recurrenceRule: string | null; // RFC 5545 lines joined with \n, as the provider sent them
  recurringEventExternalId: string | null; // set on an occurrence of a series
  // the occurrence this one replaces, by its original start: a day for an all-day series' (Google's
  // originalStartTime.date), an instant for a timed one's
  originalStartAt: OriginalStart | null;
  meetingUrl: string | null;
  color: string | null; // the event's own colour; null means its calendar's
  status: EventStatus;
  response: EventResponse | null;
  kind: EventKind;
  cancelled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// a calendar the account can read, as the provider lists it
export interface ExternalCalendar {
  id: string;
  name: string;
  // the account's own calendar, selected when the source's calendars are first listed
  primary: boolean;
  color: string | null;
  timeZone: string | null;
}

// JSON stored in external_links.metadata, by entity type
export type TaskLinkMetadata = z.infer<typeof taskLinkMetadataSchema>;
export type ProjectLinkMetadata = z.infer<typeof projectLinkMetadataSchema>;
export type EventLinkMetadata = z.infer<typeof eventLinkMetadataSchema>;
export type LinkMetadata = TaskLinkMetadata | ProjectLinkMetadata | EventLinkMetadata;

// ---- what the area's functions take and send

// What the commands and the sign-ins send on the workspace's changes: the scheduler starts and stops
// syncs from these, and the IPC layer forwards them to the renderer. Ids and flags only, never
// credentials.
export type IntegrationChange =
  | {
      type: 'connected';
      integrationId: IntegrationId;
      // every source the connection got; the scheduler starts the enabled ones
      sources: { sourceId: ExternalSourceId; sourceType: SourceType; enabled: boolean }[];
    }
  | {
      type: 'status_changed';
      integrationId: IntegrationId;
      status: IntegrationStatus;
      // the status before; the same as `status` when a reconnect replaced a connected
      // integration's credentials. Connected from disabled is enabling, connected from anything
      // else a reconnect
      previous: IntegrationStatus;
    }
  | {
      type: 'source_changed';
      integrationId: IntegrationId;
      sourceId: ExternalSourceId;
      enabled: boolean;
    }
  // The integration is gone, with its sources, the items it deleted and the entity types whose rows
  // changed. Sent as the last step of the removal, inside its transaction, so anything asynchronous
  // a listener starts runs after the commit
  | {
      type: 'disconnected';
      integrationId: IntegrationId;
      // already deleted, so they can't be looked up from here
      sourceIds: ExternalSourceId[];
      deleted: DisconnectedItems;
      changed: SyncEntityType[];
    };

// What detaching and reattaching send (detach.ts): the IPC layer forwards it, so the renderer refetches
// the tasks, and the projects too when a reattach wrote one. Ids only, never credentials.
export type TaskLinkChange =
  | {
      type: 'detached' | 'reattached';
      // the task asked for
      taskId: TaskId;
      // every task whose link changed state: the task and the part of its subtree that moved with it
      taskIds: TaskId[];
      changed: SyncEntityType[];
    }
  // the user chose to keep an account's kept copies local, or the provider refused them for good, so
  // they are no longer offered for reattaching (the tasks themselves are unchanged)
  | { type: 'kept_local'; integrationId: IntegrationId; taskIds: TaskId[] };

// what a reconnect authenticates with: a new API key, or the provider's OAuth flow run again
export type ReconnectWith = { type: AuthType.API_KEY; apiKey: string } | { type: AuthType.OAUTH };

export interface DisconnectOptions {
  // true keeps every synced item as a detached local copy; false (the default choice in the
  // dialog) deletes those nothing of the user's points at
  keepLocalCopies: boolean;
}

export interface ConnectOptions {
  // The source types to switch on, from those the provider supports; defaults to all of them.
  // Every supported type still gets a source, created disabled when left out, so turning it on
  // later is setSourceEnabled and needs no reconnect. An empty list connects without syncing.
  enableSources?: SourceType[];
}

export interface EnableOptions {
  // the source types to switch back on when a disabled integration is enabled; defaults to all
  enableSources?: SourceType[];
}
