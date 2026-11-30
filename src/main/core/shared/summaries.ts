import { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  LinkState,
  type EventSummary,
  type NoteSummary,
  type ProjectSummary,
  type TaskSummary,
} from '@common/types';
import { hasLinkInState } from '../integrations/refs';

// The lookups behind the summaries (@common/types/shared): the few fields a list row shows of
// another entity it points at, as a pill. Each lookup takes the ids of a
// whole page and makes one query, never one per row. Archived rows are left out, as every list
// leaves them out; events are never archived.

/** the distinct non-null ids in `values` */
export function uniqueIds<T>(values: (T | null)[]): T[] {
  return [...new Set(values.filter((value): value is T => value !== null))];
}

export function projectSummaries(
  db: BetterSQLite3Database,
  ids: ProjectId[],
): Map<ProjectId, ProjectSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: projects.id, title: projects.title, color: projects.color })
    .from(projects)
    .where(and(inArray(projects.id, ids), isNull(projects.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

/** A note's or task's event link, as the two columns it is stored in. */
interface EventLinkColumns {
  linkedEventId: EventId | null;
  linkedEventOriginalStart: Date | null;
}

/**
 * The summaries of the instances a page's note or task links name (docs/calendar/meeting-links.md),
 * as a lookup by row. A link to a one-off is the event as it is now. A link to a meeting of a series
 * is that meeting: its row when it has one (its own id, title and start), else the series at the
 * meeting's original start; `originalStart` names it either way. `cancelled` when sync removed the
 * event or row (its link `removed`), or the series cancelled the meeting. Three queries for the
 * page, whatever its size.
 */
export function eventLinkSummaries(
  db: BetterSQLite3Database,
  rows: EventLinkColumns[],
): (row: EventLinkColumns) => EventSummary | undefined {
  const ids = uniqueIds(rows.map((row) => row.linkedEventId));
  if (ids.length === 0) return () => undefined;
  const summary = {
    id: events.id,
    title: events.title,
    startAt: events.startAt,
    color: sql<string | null>`coalesce(${events.color}, ${calendars.color})`,
    removed: sql<boolean>`${hasLinkInState('event', events.id, LinkState.REMOVED)}`.mapWith(
      Boolean,
    ),
  };
  const found = new Map(
    db
      .select({ ...summary, recurrenceRule: events.recurrenceRule })
      .from(events)
      .innerJoin(calendars, eq(events.calendarId, calendars.id))
      .where(inArray(events.id, ids))
      .all()
      .map((row) => [row.id, row]),
  );
  const seriesIds = ids.filter((id) => found.get(id)?.recurrenceRule != null);
  const key = (seriesId: EventId, at: Date) => `${seriesId}@${at.getTime()}`;
  // the meetings linked to that have a row, and those cancelled, by series and original start
  const meetingRows = new Map(
    seriesIds.length === 0
      ? []
      : db
          .select({
            ...summary,
            seriesId: events.seriesId,
            originalStartAt: events.originalStartAt,
          })
          .from(events)
          .innerJoin(calendars, eq(events.calendarId, calendars.id))
          .where(inArray(events.seriesId, seriesIds))
          .all()
          .map((row) => [key(row.seriesId!, row.originalStartAt!), row]),
  );
  const cancelled = new Set(
    seriesIds.length === 0
      ? []
      : db
          .select()
          .from(eventExceptions)
          .where(inArray(eventExceptions.seriesId, seriesIds))
          .all()
          .map((row) => key(row.seriesId, row.originalStartAt)),
  );

  return ({ linkedEventId, linkedEventOriginalStart }) => {
    const event = linkedEventId && found.get(linkedEventId);
    if (!event) return undefined;
    const { id, title, startAt, color, removed } = event;
    if (event.recurrenceRule === null || linkedEventOriginalStart === null) {
      return { id, title, startAt, color, originalStart: null, cancelled: removed };
    }
    const at = key(event.id, linkedEventOriginalStart);
    const row = meetingRows.get(at);
    if (row) {
      return {
        id: row.id,
        title: row.title,
        startAt: row.startAt,
        color: row.color,
        originalStart: linkedEventOriginalStart,
        cancelled: row.removed,
      };
    }
    return {
      id,
      title,
      startAt: linkedEventOriginalStart,
      color,
      originalStart: linkedEventOriginalStart,
      cancelled: removed || cancelled.has(at),
    };
  };
}

export function noteSummaries(db: BetterSQLite3Database, ids: NoteId[]): Map<NoteId, NoteSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: notes.id, title: notes.title })
    .from(notes)
    .where(and(inArray(notes.id, ids), isNull(notes.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

export function taskSummaries(db: BetterSQLite3Database, ids: TaskId[]): Map<TaskId, TaskSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: tasks.id, title: tasks.title, status: tasks.status })
    .from(tasks)
    .where(and(inArray(tasks.id, ids), isNull(tasks.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}
