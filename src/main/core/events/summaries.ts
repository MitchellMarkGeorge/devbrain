import { EventId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { LinkState, type EventSummary, type OriginalStart } from '@common/types';
import { originalStartToDate, originalStartKey } from '@common/original-starts';
import type { Db } from '../shared/db';
import { uniqueIds } from '../shared/summaries';
import { hasLinkInState } from '../integrations/external-refs';
import { withAllDayDates } from './model';

// What a note or a task shows of the event it is linked to (EventSummary, @common/types/shared).

/** A note's or task's event link, as its read model has it. */
interface EventLinkColumns {
  linkedEventId: EventId | null;
  linkedEventOriginalStart: OriginalStart | null;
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
    endAt: events.endAt,
    allDay: events.allDay,
    startDate: events.startDate,
    endDate: events.endDate,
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
      .map(withAllDayDates)
      .map((event) => [event.id, event]),
  );

  // an occurrence of a series, by its series and original start
  const occurrenceKey = (seriesId: EventId, originalStart: OriginalStart) =>
    `${seriesId}@${originalStartKey(originalStart)}`;
  // the series the links name, and the original starts of the occurrences they link
  const linkedSeriesIds = linkedIds.filter((id) => linkedEvents.get(id)?.recurrenceRule != null);
  const linkedStarts = [
    ...new Map(
      rows
        .filter((row) => row.linkedEventOriginalStart !== null)
        .map((row) => [
          originalStartKey(row.linkedEventOriginalStart!),
          row.linkedEventOriginalStart!,
        ]),
    ).values(),
  ];
  const linkedOccurrences = (seriesId: SQLiteColumn, originalStart: SQLiteColumn) =>
    and(inArray(seriesId, linkedSeriesIds), inArray(originalStart, linkedStarts));

  // the linked occurrences that have an override (only those linked: the series' other
  // overrides aren't read)
  const overrides = new Map(
    linkedSeriesIds.length === 0
      ? []
      : db
          .select({
            ...summaryColumns,
            seriesId: events.seriesId,
            originalStartAt: events.originalStartAt,
          })
          .from(events)
          .innerJoin(calendars, eq(events.calendarId, calendars.id))
          .where(linkedOccurrences(events.seriesId, events.originalStartAt))
          .all()
          .map(withAllDayDates)
          .map((edited) => [occurrenceKey(edited.seriesId!, edited.originalStartAt!), edited]),
  );
  // the linked occurrences their series cancelled (sync keeps links to them)
  const cancelledOccurrences = new Set(
    linkedSeriesIds.length === 0
      ? []
      : db
          .select()
          .from(eventExceptions)
          .where(linkedOccurrences(eventExceptions.seriesId, eventExceptions.originalStartAt))
          .all()
          .map((cancelled) => occurrenceKey(cancelled.seriesId, cancelled.originalStartAt)),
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
        startAt: linked.startAt,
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
        startAt: edited.startAt,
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
      startAt: originalStartToDate(linkedEventOriginalStart),
      color,
      originalStart: linkedEventOriginalStart,
      cancelled: removed || cancelledOccurrences.has(occurrence),
    };
  };
}
