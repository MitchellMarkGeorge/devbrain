import type { CalendarId, EntityType, EventId, Id, NoteId, ProjectId, TaskId } from '../ids';
import type { TaskStatus } from './tasks';
import type { OriginalStart } from './events';

/**
 * A calendar day as an ISO 8601 date, YYYY-MM-DD: a task's or project's start and due dates, an
 * all-day event's dates, the days the task and project filters take. It names the same day in any
 * time zone, where a Date (an instant) moves with the zone. Compares as text in date order. Turn
 * one into a Date, or a Date into one, with the helpers in src/common/dates.ts, never with
 * `new Date(day)` (UTC midnight, the day before west of UTC) or `toISOString()`.
 *
 * Branded, so a string becomes one only through those helpers: `toDateString`,
 * `addDaysToDateString`, `todayString`, `periodBefore`, or the parsers `isDateString` and
 * `dateStringSchema` (IPC inputs, imports, URL params). The database's day columns give it too.
 */
export type DateString = string & { readonly __brand: 'DateString' };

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

// an event's calendar, as the event shows it: its name, and its colour, which an event with no
// colour of its own is drawn in
export interface CalendarSummary {
  id: CalendarId;
  name: string;
  color: string | null;
}

/**
 * An event as a row shows it. As a note's or task's `link` it is the instance the link names
 * (docs/calendar/occurrence-links.md): for an occurrence of a series, that occurrence.
 */
export interface EventSummary {
  // the event to open: a one-off, a series, or an override
  id: EventId;
  // the instance's own title (an override's), else the event's
  title: string;
  // where the instance starts now: an occurrence's slot in its series, or its row's start
  startAt: Date;
  // the event's own colour, or else its calendar's
  color: string | null;
  // for an occurrence of a series: its original start, which names it (EventRef); null for a one-off
  // and for an event summarised on its own (a mention's source)
  originalStart: OriginalStart | null;
  // it is not on the calendar any more but kept for what links to it: sync removed it (its link
  // `removed`: cancelled or deleted in Google, or its calendar unticked), or the occurrence was
  // cancelled in its series
  cancelled: boolean;
  // with `cancelled`: an occurrence its series no longer has because its time or its rule changed
  // (EventInstance.notInSeries), drawn as no longer in the series rather than as cancelled
  notInSeries?: boolean;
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
