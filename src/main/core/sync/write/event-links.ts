import { EventId } from '@common/ids';
import { externalLinks } from '@main/db/schema/integrations';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, eq, gte, inArray, isNotNull, isNull, lte, ne } from 'drizzle-orm';
import {
  AllDayDates,
  EventResponse,
  OriginalStart,
  LinkState,
  SyncEntityType,
} from '@common/types';
import { firstOccurrenceStart } from '../../events/refs';
import { linkedStarts, LinkChanges, moveRefs, shiftRefs } from '../../events/links';
import { withAllDayDates, type EventRow } from '../../events/model';
import { movedStarts, slotOf } from '../../events/timing';
import { originalStartToDate } from '@common/original-starts';
import { onlyEndChanged, seriesHasStart, startsAfterEnd } from '../../events/recurrence';

import { PageWrite, CHUNK_SIZE } from './page-write';
import { chunks } from '../../shared/collections';
import type { EventFields } from './events';

// Keeping notes' and tasks' event links on their occurrence when sync changes a series
// (docs/calendar/occurrence-links.md, "Keeping refs on their occurrence").

// how far apart the old and new series' last changes may be for a split (followSplits): Google
// writes both at once, and an app making the two requests itself a few seconds apart
const SPLIT_WINDOW_MS = 10 * 60 * 1000;

// what upsertEvents reads of an event already stored, before it writes the provider's fields over it
export type StoredEvent = AllDayDates & {
  // the calendar's answer to the invitation, for the unchanged check
  response: EventResponse | null;
  // whether it repeats, and the original start it is named by (instanceStart, and a one-off that
  // became a series)
  recurrenceRule: string | null;
  originalStartAt: OriginalStart | null;
  // the series an override was in, to tell one moved to another series
  seriesId: EventId | null;
  // a series' timing and zone, to tell when its time changed (followSeriesChange): as withAllDayDates reads
  // it, an all-day one's instants worked out from its dates
  startAt: Date;
  endAt: Date;
  // and allDay, startDate and endDate (AllDayDates)
  timeZone: string | null;
};

/**
 * A synced series that no longer repeats (the provider dropped its rule) is its first occurrence
 * now, a one-off named by its start (instanceStart), as EventService makes one that loses its
 * rule. Google discards every exception of a series that loses its rule, as of any change after
 * which their starts are no longer occurrences (followSeriesChange): its overrides arrive as
 * cancelled ids (discardOverrides). Unlike a local series, whose other occurrences the user
 * removed and whose links go with them, the links to a synced series' occurrences are kept: the
 * user didn't remove them. In the same transaction:
 *
 * 1. Its cancellations go: a one-off has no occurrences to cancel.
 * 2. The links to its first occurrence move to the event's new original start.
 * 3. The links to its other occurrences stay on it, naming their starts, which it no longer has:
 *    they show as no longer in the series (instanceOf).
 */
export function followRuleDropped(write: PageWrite, series: EventRow, event: EventRow) {
  // 1.
  write.tx.delete(eventExceptions).where(eq(eventExceptions.seriesId, series.id)).run();
  // 2.
  linksMoved(
    write,
    moveRefs(
      write.tx,
      { eventId: series.id, originalStart: firstOccurrenceStart(series) },
      { eventId: series.id, originalStart: event.originalStartAt! },
    ),
  );
}

/**
 * A synced series that still repeats, after its row was updated. Whatever changed (its start, all-day
 * dates, zone or rule), Google keeps each exception (an override or a cancellation) whose
 * original start the series still has, and discards the others: those occurrences are gone, and
 * any at new starts are the series' own (checked against the live API:
 * docs/calendar/occurrence-links.md, "A synced series changing in Google"). A time change
 * discards them all, an end change those past the new end, and a zone change that keeps the
 * same instants none. Its discarded overrides go with their cancelled items
 * (discardOverrides). Here, in the page's transaction:
 *
 * 1. Its cancellations at starts it no longer has go.
 * 2. A note or task linked to a start it no longer has moves with the series' start
 *    (movedStarts, shiftRefs in its collision-safe order), when the moved start is one it has
 *    and didn't have before: a note on Dec 15 at 10:30 is on Dec 15 at 11:00. One linked to a
 *    start it still has stays, as does one whose moved start was already another occurrence
 *    (the series' start moved a week on, along the same days): it shows as no longer in the
 *    series.
 *
 * A rule or timing that can't be read is taken to still have every start. Returns whether the
 * series was cut short (only its end changed), so followSplits can look for a series that
 * continues it.
 */
export function followSeriesChange(write: PageWrite, was: StoredEvent, series: EventRow): boolean {
  const hasNow = (at: OriginalStart) => seriesHasStart(series, at);
  const hadBefore = (at: OriginalStart) => seriesHasStart(was, at);
  // 1.
  const gone = write.tx
    .select({ at: eventExceptions.originalStartAt })
    .from(eventExceptions)
    .where(eq(eventExceptions.seriesId, series.id))
    .all()
    .map((row) => row.at)
    .filter((at) => !hasNow(at));
  for (const batch of chunks(gone, CHUNK_SIZE)) {
    write.tx
      .delete(eventExceptions)
      .where(
        and(
          eq(eventExceptions.seriesId, series.id),
          inArray(eventExceptions.originalStartAt, batch),
        ),
      )
      .run();
  }
  // 2.
  const shift = movedStarts(was, series);
  if (shift) {
    const starts = linkedStarts(
      write.tx,
      series.id,
      (at) => !hasNow(at) && hasNow(shift(at)) && !hadBefore(shift(at)),
    );
    if (starts.length > 0) {
      linksMoved(write, shiftRefs(write.tx, series.id, series.id, starts, shift));
    }
  }
  return (
    !shift &&
    was.recurrenceRule !== series.recurrenceRule &&
    onlyEndChanged(was.recurrenceRule!, series.recurrenceRule!) === true
  );
}

/**
 * An override the provider now names as an occurrence of another series: Google moves the
 * later overrides of a series it splits to the new one, keeping their ids. The provider's own
 * ids say so (its series' external id), so nothing is read from their form. The note and task
 * links to its occurrence move with it, from the series it was in to the one it is in now, or
 * to the row itself while that series isn't mirrored yet (as an override applied before its
 * series is named; adoptSeries moves them on when it arrives).
 */
export function followMovedOverride(write: PageWrite, was: StoredEvent, override: EventRow): void {
  linksMoved(
    write,
    moveRefs(
      write.tx,
      { eventId: was.seriesId!, originalStart: was.originalStartAt! },
      {
        eventId: override.seriesId ?? override.id,
        originalStart: override.originalStartAt!,
      },
    ),
  );
}

/**
 * A series split in two in the provider ("This and following" in Google Calendar): the old
 * series ends before an occurrence, and a new series takes over from it. No provider says so in
 * a documented field, and an id is never read for it (ids are the provider's own and opaque), so
 * a split is told from its shape. A series `old` is split into `series` when, on one calendar:
 *
 * 1. `old` was cut short (its rule has an end), and the first occurrence of `series` is after
 *    `old`'s last one and before the start after `split`, the first start `old`'s rule would make
 *    past that end (startsAfterEnd, splitStart), and
 * 2. either an override of `old` moved to `series` (followMovedOverride), or the two series were
 *    last changed within SPLIT_WINDOW_MS of each other (the provider's updatedAt, on their
 *    links): the cut and the new series are one edit.
 *
 * Candidates are the series inserted here, those cut here, and the pairs of overrides moved
 * here. The cut and the new series can arrive on different pages, or in different runs, when an
 * app makes them as two requests: either one arriving finds the other stored. A pair is left
 * alone when either side could pair with another stored series as well (another series split in
 * the same sitting), unless an override moved between the two; so is one whose rule can't be
 * read.
 *
 * The note and task links to `old`'s occurrences from `split` on move to `series`, shifted as
 * the split moved the occurrence (movedStarts), as a split in DevBrain moves them. Links that
 * no split is found for stay on `old`, where they show as no longer in the series.
 */
export function followSplits(
  write: PageWrite,
  added: EventRow[],
  cut: EventRow[],
  moved: [EventId, EventId][],
): void {
  // every pair either side finds, once
  const found = new Map<string, { old: EventRow; series: EventRow; split: Date; moved: boolean }>();
  const consider = (old: EventRow, series: EventRow, isMoved = false) => {
    const key = `${old.id} ${series.id}`;
    if (found.get(key)?.moved) return;
    const split = splitStart(old, series);
    if (split) found.set(key, { old, series, split, moved: isMoved });
  };
  for (const series of added) {
    for (const old of seriesChangedNear(write, series)) consider(old, series);
  }
  for (const old of cut) {
    for (const series of seriesChangedNear(write, old)) consider(old, series);
  }
  for (const [oldId, seriesId] of moved) {
    const [old, series] = [oldId, seriesId].map((id) => {
      const row = write.tx.select().from(events).where(eq(events.id, id)).get();
      return row && withAllDayDates(row);
    });
    if (old?.recurrenceRule && series?.recurrenceRule) consider(old, series, true);
  }

  // a pair is ambiguous when either side could pair with another stored series too (two
  // series edited in one sitting, one of them split), unless the provider moved an override
  // between the two
  const pairs = [...found.values()].filter(
    ({ old, series, moved }) =>
      moved ||
      (seriesChangedNear(write, series).filter((other) => splitStart(other, series)).length === 1 &&
        seriesChangedNear(write, old).filter((other) => splitStart(old, other)).length === 1),
  );

  for (const { old, series, split } of pairs) {
    const slot = { ...slotOf(old, split), timeZone: old.timeZone };
    const shift = movedStarts(slot, series) ?? ((at: OriginalStart) => at);
    linksMoved(
      write,
      shiftRefs(
        write.tx,
        old.id,
        series.id,
        linkedStarts(write.tx, old.id, (start) => originalStartToDate(start) >= split),
        shift,
      ),
    );
  }
}

// the other synced series of this one's calendar whose provider updatedAt is within
// SPLIT_WINDOW_MS of its own
function seriesChangedNear(write: PageWrite, series: EventRow): EventRow[] {
  const own = write.tx
    .select({ at: externalLinks.externalUpdatedAt })
    .from(externalLinks)
    .where(and(eq(externalLinks.sourceId, write.sourceId), eq(externalLinks.eventId, series.id)))
    .get();
  if (!own) return [];
  const from = new Date(own.at.getTime() - SPLIT_WINDOW_MS);
  const to = new Date(own.at.getTime() + SPLIT_WINDOW_MS);
  return write.tx
    .select({ event: events })
    .from(events)
    .innerJoin(externalLinks, eq(externalLinks.eventId, events.id))
    .where(
      and(
        eq(externalLinks.sourceId, write.sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
        eq(events.calendarId, series.calendarId),
        isNotNull(events.recurrenceRule),
        isNull(events.seriesId),
        ne(events.id, series.id),
        gte(externalLinks.externalUpdatedAt, from),
        lte(externalLinks.externalUpdatedAt, to),
      ),
    )
    .all()
    .map((row) => withAllDayDates(row.event));
}

// records the notes and tasks whose event links a write moved, for `changed`
export function linksMoved(write: PageWrite, links: LinkChanges): void {
  if (links.noteIds.length > 0) write.changed.add(SyncEntityType.NOTE);
  if (links.taskIds.length > 0) write.changed.add(SyncEntityType.TASK);
}

/**
 * The original start that identifies an updated event (EventRef): an occurrence's start in its
 * series (the provider's), none for a series, and for a one-off the one it had, so a move in the
 * provider doesn't change it; a series that became a one-off is identified by its start (an all-day
 * one by its first day).
 */
export function instanceStart(
  fields: EventFields,
  was: Pick<StoredEvent, 'recurrenceRule' | 'originalStartAt'>,
): OriginalStart | null {
  if (fields.recurrenceRule !== null) return null;
  if (fields.seriesId !== null) return fields.originalStartAt;
  if (was.recurrenceRule === null && was.originalStartAt !== null) return was.originalStartAt;
  // its own start: an all-day event's first day, a timed one's start (eventFields sets exactly one)
  return (fields.allDay ? fields.startDate : fields.startAt)!;
}

/**
 * Where `series` takes over from `old`, if it can: the first start `old`'s rule would make past
 * its end (startsAfterEnd), when `series`' first occurrence is after `old`'s last one and before
 * the start after the one it stopped at, the meeting moved to an earlier or a later day or time.
 * A weekly 1:1 last held on Wednesday Dec 16 and split from Wednesday Dec 23 can start the new
 * series on Tuesday Dec 22, at another time on Dec 23, or on Thursday Dec 24, but not on Dec 16 or
 * before, nor on Dec 30 or after. Null otherwise, and when either rule can't be read.
 */
function splitStart(old: EventRow, series: EventRow): Date | null {
  const after = startsAfterEnd(old.recurrenceRule!, old);
  if (!after) return null;
  // where the new series' first occurrence is, as the old one's are given
  const first = originalStartToDate(firstOccurrenceStart(series));
  if (after.last && first <= after.last) return null;
  if (after.then && first >= after.then) return null;
  return after.at;
}
