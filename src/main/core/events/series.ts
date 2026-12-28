import { EventId } from '@common/ids';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, eq, gte, inArray, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Db } from '../shared/db';
import { Event, OriginalStart } from '@common/types';
import { compareOriginalStarts, formatOriginalStart } from '@common/original-starts';
import { UpdateEventOptions } from './types';
import { type EventRow, type Timing } from './model';
import { seriesHasStart } from './recurrence';
import {
  addLinkChanges,
  clearRef,
  clearRefs,
  linkedStarts,
  LinkChanges,
  moveRefs,
  noLinkChanges,
  shiftRefs,
} from './refs';
import { lengthFrom, movedStarts } from './timing';

// What an edit of a series does to its occurrences: the overrides and cancellations it keeps,
// moves or drops, and the notes and tasks linked to them
// (docs/calendar/occurrence-links.md, "Keeping refs on their occurrence").

/** What removeOccurrences did, for the caller to send once it commits. */
export interface RemovedOccurrences {
  // overrides deleted
  deletedIds: EventId[];
  // the notes and tasks whose links moved or were cleared
  links: LinkChanges;
}

export function noOccurrencesRemoved(): RemovedOccurrences {
  return { deletedIds: [], links: noLinkChanges() };
}

/**
 * Removes the occurrences of a local series whose original starts `which` takes (all of them when
 * left out), for a write that removes them: a "This and following" delete, the whole series
 * deleted, a series losing its rule, or a split to a one-off. Its overrides there are
 * deleted, and the note and task links to those occurrences are cleared, as deleting a one-off clears
 * them: an occurrence the user removes takes its links with it (docs/calendar/occurrence-links.md,
 * "Keeping refs on their occurrence"). A link names an occurrence by its series and start, or by its row
 * where moveRefs left one; both are cleared. Synchronous, for the write's transaction.
 */
export function removeOccurrences(
  tx: Db,
  seriesId: EventId,
  which: (start: OriginalStart) => boolean = () => true,
): RemovedOccurrences {
  const rowIds = tx
    .select({
      id: events.id,
      originalStartAt: events.originalStartAt,
    })
    .from(events)
    .where(eq(events.seriesId, seriesId))
    .all()
    .filter((row) => which(row.originalStartAt!))
    .map((row) => row.id);
  // before the rows go: the foreign key would clear only the id of a link to a row
  const links = clearRefs(tx, rowIds);
  if (rowIds.length > 0) tx.delete(events).where(inArray(events.id, rowIds)).run();
  for (const start of linkedStarts(tx, seriesId, which)) {
    addLinkChanges(links, clearRef(tx, { eventId: seriesId, originalStart: start }));
  }
  return { deletedIds: rowIds, links };
}

/**
 * A series' original starts from `at` on (`>=`), as SQL on one of its start columns: the "This and
 * following" writes. Original starts are text (schema/utils.ts's originalStart), and each kind sorts
 * in time order as text; a series' starts are all of one kind (days for an all-day series, instants
 * for a timed one), so this compares like with like. The length check keeps a start of the other
 * kind (left by a series that changed kind, which followSeries drops) out of the comparison, so a
 * day is never ordered against an instant.
 */
export function isThisOrFollowing(column: SQLiteColumn, at: OriginalStart): SQL {
  return and(eq(sql`length(${column})`, formatOriginalStart(at).length), gte(column, at))!;
}

// What an override or a series split off takes from its series, besides timing and rule,
// before the edit's updates go over it. Not its id, sync state or links, which belong to the
// series alone.
export function copiedFields(series: Event) {
  return {
    calendarId: series.calendarId,
    title: series.title,
    description: series.description,
    timeZone: series.timeZone,
    location: series.location,
    status: series.status,
    response: series.response,
    kind: series.kind,
    meetingUrl: series.meetingUrl,
    color: series.color,
  };
}

// the fields an edit of a series writes to the overrides it keeps (followSeries): every one it
// gives but its rule, which an override doesn't have, and its timing, which followSeries reads
export function followedFields(rest: Omit<UpdateEventOptions, keyof Timing>): Partial<Event> {
  return Object.fromEntries(
    Object.entries(rest).filter(([key, value]) => key !== 'recurrenceRule' && value !== undefined),
  ) as Partial<Event>;
}

// the original starts of a series' cancelled occurrences, in time order
export function cancelledStarts(tx: Db, seriesId: EventId): OriginalStart[] {
  return tx
    .select({ at: eventExceptions.originalStartAt })
    .from(eventExceptions)
    .where(eq(eventExceptions.seriesId, seriesId))
    .all()
    .map((row) => row.at)
    .sort(compareOriginalStarts);
}

/**
 * What a series keeps of its overrides and cancellations (`exceptions`, those of `from`) after an
 * edit made it `series` (as written: `from` itself for "All events", the new series for "This and
 * following"), as Google Calendar does (checked against its API,
 * docs/calendar/occurrence-links.md, "Overrides follow their series"):
 *
 * 1. Each whose original start `series` has is kept, in `series`: a weekly 1:1 made every other
 *    week keeps the changes on the weeks it still has. A cancellation stays cancelled. An override
 *    takes the edit's fields over its own (`fields`), and, when the edit gave a timing, the series'
 *    length from its own start.
 * 2. The others go: an override's row is deleted, a cancellation dropped. Moving a series to
 *    another time or day leaves none of their starts, so all of them go. The note and task links to
 *    a deleted override name its series and original start, and stay (followLinks moves them); one
 *    that named the row moves there too.
 *
 * Returns the overrides kept, and those deleted with the links moved.
 */
export function followSeries(
  tx: Db,
  from: Pick<Event, 'id'>,
  series: EventRow,
  exceptions: {
    overrides: EventRow[];
    cancelled: OriginalStart[];
    fields: Partial<EventRow>;
    retimed: boolean;
    // Whether the occurrence at a start is still at that start after the edit. A move by a whole
    // repeat (a daily series a day later, a weekly one a week) leaves every old start a start of
    // the series, but of the next meeting: an exception kept there would sit on the wrong one,
    // while the links, which move with their meeting, would land on another. Absent, every start
    // the series has is the same meeting's.
    stays?: (start: OriginalStart) => boolean;
  },
): { keptIds: EventId[]; removed: RemovedOccurrences } {
  const { overrides, cancelled, fields, retimed } = exceptions;
  const keptIds: EventId[] = [];
  const removed = noOccurrencesRemoved();
  const keeps = (start: OriginalStart) =>
    seriesHasStart(series, start) && (exceptions.stays?.(start) ?? true);
  for (const row of overrides) {
    const start = row.originalStartAt!;
    if (keeps(start)) {
      const set: Partial<Event> = { ...fields, seriesId: series.id };
      if (retimed) Object.assign(set, lengthFrom(row, series));
      tx.update(events).set(set).where(eq(events.id, row.id)).run();
      keptIds.push(row.id);
      continue;
    }
    // a link that named the row names its occurrence instead, which the series no longer has
    addLinkChanges(
      removed.links,
      moveRefs(
        tx,
        { eventId: row.id, originalStart: start },
        { eventId: from.id, originalStart: start },
      ),
    );
    addLinkChanges(removed.links, clearRefs(tx, [row.id]));
    tx.delete(events).where(eq(events.id, row.id)).run();
    removed.deletedIds.push(row.id);
  }
  if (cancelled.length > 0) {
    tx.delete(eventExceptions)
      .where(
        and(
          eq(eventExceptions.seriesId, from.id),
          inArray(eventExceptions.originalStartAt, cancelled),
        ),
      )
      .run();
    const kept = cancelled.filter(keeps);
    if (kept.length > 0) {
      tx.insert(eventExceptions)
        .values(kept.map((start) => ({ seriesId: series.id, originalStartAt: start })))
        .onConflictDoNothing()
        .run();
    }
  }
  return { keptIds, removed };
}

/**
 * Where an edit of a series (`before`, now `after`) leaves the note and task links to its
 * occurrences, as SyncWriter leaves a synced series': one to a start it still has stays; one to a
 * start it no longer has moves with the series' start (movedStarts, shiftRefs in its
 * collision-safe order) when the moved start is one it has and didn't have before, so a note on
 * Dec 15 at 10:30 is on Dec 15 at 11:00; the others stay, no longer in the series (instanceOf).
 */
export function followLinks(tx: Db, before: EventRow, after: EventRow): LinkChanges {
  const shift = movedStarts(before, after);
  if (!shift) return noLinkChanges();
  const starts = linkedStarts(
    tx,
    before.id,
    (at) =>
      !seriesHasStart(after, at) &&
      seriesHasStart(after, shift(at)) &&
      !seriesHasStart(before, shift(at)),
  );
  return starts.length > 0 ? shiftRefs(tx, before.id, after.id, starts, shift) : noLinkChanges();
}
