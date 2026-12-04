import { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from './db';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import {
  LinkState,
  type EventSummary,
  type NoteSummary,
  type ProjectSummary,
  type TaskSummary,
  type InstanceStart,
} from '@common/types';
import { drawnStart, instanceStartKey, ownInstanceStart } from '@common/instance-starts';
import { originalStartOf, startIn, type StartColumns } from './instance-starts';
import { hasLinkInState } from '../integrations/refs';

// The lookups behind the summaries (@common/types/shared): the few fields a list row shows of
// another entity it points at, as a pill. Each lookup takes the ids of a
// whole page and makes one query, never one per row. Archived rows are left out, as every list
// leaves them out; events are never archived.

/** the distinct non-null ids in `values` */
export function uniqueIds<T>(values: (T | null)[]): T[] {
  return [...new Set(values.filter((value): value is T => value !== null))];
}

export function projectSummaries(db: Db, ids: ProjectId[]): Map<ProjectId, ProjectSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: projects.id, title: projects.title, color: projects.color })
    .from(projects)
    .where(and(inArray(projects.id, ids), isNull(projects.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

/** A note's or task's event link, as its read model has it. */
interface EventLinkColumns {
  linkedEventId: EventId | null;
  linkedEventOriginalStart: InstanceStart | null;
}

/**
 * The summaries of the instances a page's note or task links name (docs/calendar/occurrence-links.md),
 * as a lookup by row. A link to a one-off is the event as it is now. A link to an occurrence of a series
 * is that occurrence: its override when it has one (its own id, title and start), else the series
 * at the occurrence's original start; `originalStart` names it either way. `cancelled` when sync
 * removed the event or the override (its link `removed`), or the series cancelled the occurrence. Three
 * queries for the page, whatever its size.
 */
export function eventLinkSummaries(
  db: Db,
  rows: EventLinkColumns[],
): (row: EventLinkColumns) => EventSummary | undefined {
  const linkedIds = uniqueIds(rows.map((row) => row.linkedEventId));
  if (linkedIds.length === 0) return () => undefined;
  const summaryColumns = {
    id: events.id,
    title: events.title,
    startAt: events.startAt,
    allDay: events.allDay,
    startDate: events.startDate,
    color: sql<string | null>`coalesce(${events.color}, ${calendars.color})`,
    removed: sql<boolean>`${hasLinkInState('event', events.id, LinkState.REMOVED)}`.mapWith(
      Boolean,
    ),
  };

  // the events the links name by id: one-offs and series (a link never names an override)
  const linkedEvents = new Map(
    db
      .select({ ...summaryColumns, recurrenceRule: events.recurrenceRule })
      .from(events)
      .innerJoin(calendars, eq(events.calendarId, calendars.id))
      .where(inArray(events.id, linkedIds))
      .all()
      .map((event) => [event.id, event]),
  );

  // an occurrence of a series, by its series and original start
  const occurrenceKey = (seriesId: EventId, originalStart: InstanceStart) =>
    `${seriesId}@${instanceStartKey(originalStart)}`;
  // the series the links name, and the original starts of the occurrences they link
  const linkedSeriesIds = linkedIds.filter((id) => linkedEvents.get(id)?.recurrenceRule != null);
  const linkedStarts = [
    ...new Map(
      rows
        .filter((row) => row.linkedEventOriginalStart !== null)
        .map((row) => [
          instanceStartKey(row.linkedEventOriginalStart!),
          row.linkedEventOriginalStart!,
        ]),
    ).values(),
  ];
  const linkedOccurrences = (seriesId: SQLiteColumn, originalStart: StartColumns) =>
    and(inArray(seriesId, linkedSeriesIds), startIn(originalStart, linkedStarts));

  // the linked occurrences that have an override (only those linked: the series' other
  // overrides aren't read)
  const overrides = new Map(
    linkedSeriesIds.length === 0
      ? []
      : db
          .select({
            ...summaryColumns,
            seriesId: events.seriesId,
            originalStartInstant: events.originalStartInstant,
            originalStartDate: events.originalStartDate,
          })
          .from(events)
          .innerJoin(calendars, eq(events.calendarId, calendars.id))
          .where(
            linkedOccurrences(events.seriesId, {
              instant: events.originalStartInstant,
              date: events.originalStartDate,
            }),
          )
          .all()
          .map((edited) => [occurrenceKey(edited.seriesId!, originalStartOf(edited)!), edited]),
  );
  // the linked occurrences their series cancelled (sync keeps links to them)
  const cancelledOccurrences = new Set(
    linkedSeriesIds.length === 0
      ? []
      : db
          .select()
          .from(eventExceptions)
          .where(
            linkedOccurrences(eventExceptions.seriesId, {
              instant: eventExceptions.originalStartInstant,
              date: eventExceptions.originalStartDate,
            }),
          )
          .all()
          .map((cancelled) => occurrenceKey(cancelled.seriesId, originalStartOf(cancelled)!)),
  );

  return ({ linkedEventId, linkedEventOriginalStart }) => {
    const linked = linkedEventId && linkedEvents.get(linkedEventId);
    if (!linked) return undefined;
    const { id, title, color, removed } = linked;
    if (linked.recurrenceRule === null || linkedEventOriginalStart === null) {
      // a one-off: as it is now, named by no occurrence
      return {
        id,
        title,
        startAt: drawnStartOf(linked),
        color,
        originalStart: null,
        cancelled: removed,
      };
    }
    const occurrence = occurrenceKey(linked.id, linkedEventOriginalStart);
    const edited = overrides.get(occurrence);
    if (edited) {
      return {
        id: edited.id,
        title: edited.title,
        startAt: drawnStartOf(edited),
        color: edited.color,
        originalStart: linkedEventOriginalStart,
        cancelled: edited.removed,
      };
    }
    // an occurrence without an override: the series at the occurrence's slot (an all-day one's
    // day from its start here)
    return {
      id,
      title,
      startAt: drawnStart(linkedEventOriginalStart),
      color,
      originalStart: linkedEventOriginalStart,
      cancelled: removed || cancelledOccurrences.has(occurrence),
    };
  };
}

// where an event starts here: an all-day one at the start of its first day (its stored `startAt`
// is that day's midnight in the zone it was written in), a timed one at `startAt`
function drawnStartOf(event: { startAt: Date; allDay: boolean; startDate: string | null }): Date {
  return drawnStart(ownInstanceStart(event));
}

export function noteSummaries(db: Db, ids: NoteId[]): Map<NoteId, NoteSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: notes.id, title: notes.title })
    .from(notes)
    .where(and(inArray(notes.id, ids), isNull(notes.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

export function taskSummaries(db: Db, ids: TaskId[]): Map<TaskId, TaskSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: tasks.id, title: tasks.title, status: tasks.status })
    .from(tasks)
    .where(and(inArray(tasks.id, ids), isNull(tasks.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}
