import type { EntityType, EventId, Id, NoteId, ProjectId, TaskId } from '../ids';
import type { TaskStatus } from './tasks';

// The fields every entity read model has
export interface Model<T extends Id<EntityType>> {
  id: T;
  updatedAt: Date;
  createdAt: Date;
  favoritedAt: Date | null;
  viewedAt: Date | null;
}

export interface Archivable {
  archivedAt: Date | null;
}

export interface Completeable {
  completedAt: Date | null;
}

// A page of a list. Core's shared/pagination reads and writes the cursors.
export interface Page<T> {
  items: T[];
  /** pass as `cursor` to get the next page, null when there are no more items */
  nextCursor: string | null;
}

// The few fields a list row shows of another entity it points at, as a pill: a task's or note's
// project, a task's parent, and what a task or note is linked to. Core's shared/summaries loads
// them; archived rows are left out, as every list leaves them out.

export interface ProjectSummary {
  id: ProjectId;
  title: string;
  color: string | null;
}

/**
 * An event as a row shows it. As a note's or task's `link` it is the instance the link names
 * (docs/calendar/meeting-links.md): for a meeting of a series, that meeting.
 */
export interface EventSummary {
  // the event to open: a one-off, a series, or the row of a meeting that has one
  id: EventId;
  // the instance's own title (an edited meeting's), else the event's
  title: string;
  // where the instance starts now: a meeting's slot in its series, or its row's start
  startAt: Date;
  // the event's own colour, or else its calendar's
  color: string | null;
  // for a meeting of a series: its original start, which names it (EventRef); null for a one-off
  // and for an event summarised on its own (a mention's source)
  originalStart: Date | null;
  // it is not on the calendar any more but kept for what links to it: sync removed it (its link
  // `removed`: cancelled or deleted in Google, or its calendar unticked), or the meeting was
  // cancelled in its series
  cancelled: boolean;
}

export interface NoteSummary {
  id: NoteId;
  title: string;
}

export interface TaskSummary {
  id: TaskId;
  title: string;
  status: TaskStatus;
}

// A filter that takes one value or several, several meaning "any of these": a list page's filter
// can hold more than one (High and Medium priority).
export type OneOrMany<T> = T | readonly T[];

/** A `OneOrMany` as a list. */
export function listOf<T>(value: OneOrMany<T>): readonly T[] {
  return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}
