import { z } from 'zod';
import type {
  DateString,
  EventKind,
  EventResponse,
  EventStatus,
  OriginalStart,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import {
  eventLinkMetadataSchema,
  projectLinkMetadataSchema,
  taskLinkMetadataSchema,
} from './link-metadata';

// Normalised items: what a provider adapter returns. Adapters map into these; SyncWriter only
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
  // instants; for an all-day event, its dates' local midnights, which SyncWriter does not store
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
