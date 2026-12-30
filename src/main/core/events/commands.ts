import type { CalendarId, EventId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, eq, inArray } from 'drizzle-orm';
import type { Event, OriginalStart } from '@common/types';
import {
  compareOriginalStarts,
  formatOriginalStart,
  originalStartOf,
  sameOriginalStart,
} from '@common/original-starts';
import { DEFAULT_CALENDAR_ID } from '../calendars';
import { assertNotSynced, assertRowEditable } from '../integrations/refs';
import { indexMentions, removeMentionItems } from '../mentions';
import type { WorkspaceScope } from '../scope';
import { indexEvent, removeFromIndex } from '../search';
import { localTimeZone } from '../shared/dates';
import type { Db } from '../shared/db';
import { ExternalReadOnlyError, InvalidInputError, NotFoundError } from '../shared/errors';
import { withEventDetails } from './details';
import { withAllDayDates, type EventRow } from './model';
import { getEvent, getEventsByIds } from './queries';
import {
  checkRule,
  hasOccurrenceBefore,
  isOccurrence,
  ruleContinuingFrom,
  ruleEndingBefore,
} from './recurrence';
import {
  addLinkChanges,
  clearRef,
  clearRefs,
  firstOccurrenceStart,
  hasLinkChanges,
  isCancelled,
  linkedStarts,
  moveRefs,
  occurrenceRowAt,
  shiftRefs,
  type LinkChanges,
} from './refs';
import {
  cancelledStarts,
  copiedFields,
  followLinks,
  followSeries,
  followedFields,
  isThisOrFollowing,
  noOccurrencesRemoved,
  removeOccurrences,
  type RemovedOccurrences,
} from './series';
import { checkTimeZone, shiftOf, slotOf, splitUpdates, timing, timingColumns } from './timing';
import type {
  CreateEventOptions,
  OccurrenceRef,
  OccurrenceScope,
  UpdateEventOptions,
} from './types';

// What the user changes on the calendar's events, and on the occurrences of a series
// (docs/calendar/glossary.md). A synced event is its provider's, so each refuses one
// (ExternalReadOnlyError); its rows are written by core/sync/write.
//
// Each command writes its rows, then indexes them for search and mentions and sends what changed
// (recordSaved, recordRemoved), all in one transaction. A series' edit sends its changes in the
// order its comment gives.

// what an event command works with
export type EventWrite = Pick<WorkspaceScope, 'db' | 'changes'>;

export function createEvent(ws: EventWrite, options: CreateEventOptions): Event {
  const calendarId = options.calendarId ?? DEFAULT_CALENDAR_ID;
  // synchronous from this check to the insert, so the calendar cannot become synced or be
  // removed in between
  assertLocalCalendar(ws.db, calendarId);

  const newTiming = timing({
    startAt: options.startAt,
    endAt: options.endAt,
    allDay: options.allDay ?? false,
    startDate: options.startDate,
    endDate: options.endDate,
  });
  const newEvent = {
    calendarId,
    title: options.title,
    description: options.description ?? null,
    ...timingColumns(newTiming),
    timeZone: options.timeZone !== undefined ? checkTimeZone(options.timeZone) : localTimeZone(),
    location: options.location ?? null,
    recurrenceRule: options.recurrenceRule !== undefined ? checkRule(options.recurrenceRule) : null,
    // a one-off is identified by the start it is made with (EventRef; an all-day one by its first
    // day); a series' occurrences by its rule
    originalStartAt: options.recurrenceRule !== undefined ? null : originalStartOf(newTiming),
    ...(options.status && { status: options.status }),
    ...(options.kind && { kind: options.kind }),
    meetingUrl: options.meetingUrl ?? null,
    color: options.color ?? null,
  };

  return ws.db.transaction((tx) => {
    const inserted = tx.insert(events).values(newEvent).returning().get();
    const [event] = withEventDetails(tx, [inserted]);
    recordSaved({ ...ws, db: tx }, 'created', event);
    return event;
  });
}

/**
 * Updates a local event. The timing is worked out again from the effective values whenever any
 * part of it changes, so an all-day event's dates and instants stay in step.
 *
 * A one-off keeps its original start when it moves, so its links stay as they are. Whether it
 * repeats changes what its instances are, in the same transaction:
 *
 * - Given a rule, a one-off becomes a series, and its one instance the series' first occurrence
 *   (firstOccurrenceStart). Its links move there from its original start when the two differ (it
 *   moved since it was made), and its `originalStartAt` is cleared: a series' occurrences are named
 *   by its rule. An override can't be given a rule.
 * - Given a null rule, a series becomes its first occurrence (firstOccurrenceStart), a one-off named
 *   by its start, its `originalStartAt`: the links to that occurrence move to that start when the
 *   two differ, and that override goes, as the event is that occurrence now. Its other
 *   occurrences are removed as for a "This and following" delete from the second (removeOccurrences):
 *   their rows are deleted and their links cleared. Its cancellations go too: a one-off has no
 *   other occurrences.
 *
 * A local series that goes on repeating keeps its overrides and cancellations as Google Calendar
 * does (followSeries): each whose original start the series still has stays, the overrides taking
 * the fields given over their own, and the others go. Its note and task links stay on their
 * occurrences, or move with the series' start when theirs is gone (followLinks).
 *
 * Sends `deleted` for the rows removed, then `updated` for the event and for each override it
 * changed, then `links_changed` for the links moved or cleared.
 */
export function updateEvent(ws: EventWrite, id: EventId, updates: UpdateEventOptions): Event {
  // throws NotFoundError when the event does not exist
  const existing = getEvent(ws.db, id);
  assertRowEditable(existing);
  if (updates.calendarId !== undefined) assertLocalCalendar(ws.db, updates.calendarId);

  if (updates.timeZone !== undefined) checkTimeZone(updates.timeZone);
  if (typeof updates.recurrenceRule === 'string') {
    if (existing.seriesId !== null) {
      throw new InvalidInputError('An occurrence cannot have a recurrence rule of its own');
    }
    checkRule(updates.recurrenceRule);
  }
  const { rest, timing: newTiming } = splitUpdates(existing, updates);
  const gainsRule = existing.recurrenceRule === null && typeof updates.recurrenceRule === 'string';
  const losesRule = existing.recurrenceRule !== null && updates.recurrenceRule === null;
  const changed = {
    ...rest,
    ...(newTiming && timingColumns(newTiming)),
    ...(gainsRule && { originalStartAt: null }),
    // a one-off identified by its start (an all-day one by its first day)
    ...(losesRule && { originalStartAt: originalStartOf(newTiming ?? existing) }),
  };
  // a series that goes on repeating takes its overrides along
  const follows = existing.recurrenceRule !== null && !losesRule;

  return ws.db.transaction((tx) => {
    const updated = tx.update(events).set(changed).where(eq(events.id, id)).returning().get();
    if (!updated) throw new NotFoundError(id);
    const row = withAllDayDates(updated);
    let removed = noOccurrencesRemoved();
    let followedIds: EventId[] = [];
    if (follows) {
      const followed = followSeries(tx, existing, row, {
        overrides: tx
          .select()
          .from(events)
          .where(eq(events.seriesId, id))
          .all()
          .map(withAllDayDates),
        cancelled: cancelledStarts(tx, id),
        fields: followedFields(rest),
        retimed: newTiming !== undefined,
      });
      removed = followed.removed;
      followedIds = followed.keptIds;
      addLinkChanges(removed.links, followLinks(tx, existing, row));
    } else if (gainsRule) {
      const first = firstOccurrenceStart(row);
      const was = existing.originalStartAt!;
      removed.links = moveRefs(
        tx,
        { eventId: id, originalStart: was },
        { eventId: id, originalStart: first },
      );
    } else if (losesRule) {
      // the event is its first occurrence now, whose own row goes
      const first = firstOccurrenceStart(existing);
      const ownRow = tx
        .delete(events)
        .where(and(eq(events.seriesId, id), eq(events.originalStartAt, first)))
        .returning({ id: events.id })
        .all()
        .map((deleted) => deleted.id);
      // its other occurrences, and their links
      removed = removeOccurrences(tx, id, (at) => !sameOriginalStart(at, first));
      tx.delete(eventExceptions).where(eq(eventExceptions.seriesId, id)).run();
      // and, once nothing else names the series, its first occurrence's links name it by its start
      addLinkChanges(
        removed.links,
        moveRefs(
          tx,
          { eventId: id, originalStart: first },
          { eventId: id, originalStart: row.originalStartAt! },
        ),
      );
      removed.deletedIds.unshift(...ownRow);
    }

    const [event] = withEventDetails(tx, [row]);
    const inTx = { ...ws, db: tx };
    recordRemoved(inTx, removed);
    recordSaved(inTx, 'updated', event);
    recordUpdated(inTx, followedIds);
    sendLinks(inTx, removed.links);
    return event;
  });
}

export function deleteEvent(ws: EventWrite, id: EventId): void {
  // events have no archivedAt column (unlike notes/tasks/projects) — this
  // is a hard delete
  assertNotSynced(ws.db, id);
  ws.db.transaction((tx) => {
    // a series' overrides go with it, which the foreign key would keep as one-offs; its
    // cancellations cascade
    const rowIds = tx
      .select({ id: events.id })
      .from(events)
      .where(eq(events.seriesId, id))
      .all()
      .map((row) => row.id);
    // what links to any instance of it goes first, as the foreign key would clear only the id: a
    // link names an occurrence by its series, or by its row where moveRefs left one
    const links = clearRefs(tx, [id, ...rowIds]);
    if (rowIds.length > 0) tx.delete(events).where(inArray(events.id, rowIds)).run();
    const [deleted] = tx.delete(events).where(eq(events.id, id)).returning().all();
    if (!deleted) throw new NotFoundError(id);

    const inTx = { ...ws, db: tx };
    recordRemoved(inTx, { deletedIds: [id, ...rowIds], links });
    sendLinks(inTx, links);
  });
}

/**
 * Edits one occurrence of a local series ("This event"), or it and every later one ("This and
 * following"). "All events" is updateEvent on the series' id.
 *
 * `ref` identifies the occurrence by its series and the original start it has in the series: an
 * expanded occurrence's start (for an all-day series, its day), or an override's originalStartAt
 * (see OccurrenceRef). `updates` are the fields to change, as for updateEvent.
 *
 * 1. Find the series and check the occurrence is one of its (getSeries). Anything else throws
 *    before a write.
 * 2. Check what both scopes take: the time zone.
 * 3. For `this`, hand over to updateThisOccurrence, which checks what it refuses itself (a rule,
 *    another calendar).
 * 4. For `following`, check what only it takes, a new rule (checkRule) and another calendar (it
 *    must be local), then hand over to updateFollowingOccurrences.
 *
 * - `this` returns the occurrence's own row, made from the series when it has none yet, which
 *   adds its start to the series' exdates. It keeps the series' calendar and has no rule of its
 *   own, so a calendarId or recurrenceRule is refused.
 * - `following` ends the series just before the occurrence and starts a new one there, made from
 *   the series and the updates. At the series' first occurrence the series itself is updated
 *   instead. Later overrides and cancelled occurrences move to the new series, their starts
 *   shifted as the occurrence's was. A null recurrenceRule makes the occurrence a one-off and
 *   removes them. Returns the series that starts at the occurrence.
 *
 * Every check runs before the first write, and the writes of one call commit together, so a
 * refused edit changes nothing.
 */
export function updateOccurrence(
  ws: EventWrite,
  ref: OccurrenceRef,
  scope: OccurrenceScope,
  updates: UpdateEventOptions,
): Event {
  const series = getSeries(ws.db, ref);
  if (updates.timeZone !== undefined) checkTimeZone(updates.timeZone);
  if (scope === 'this') return updateThisOccurrence(ws, series, ref.originalStartAt, updates);
  if (typeof updates.recurrenceRule === 'string') checkRule(updates.recurrenceRule);
  if (updates.calendarId !== undefined) assertLocalCalendar(ws.db, updates.calendarId);
  return updateFollowingOccurrences(ws, series, ref.originalStartAt, updates);
}

/**
 * Deletes one occurrence of a local series ("This event"), or it and every later one ("This and
 * following"). "All events" is deleteEvent on the series' id. `ref` is as for updateOccurrence.
 *
 * 1. Find the series and check the occurrence is one of its (getSeries).
 * 2. For `following` at the series' first occurrence (hasOccurrenceBefore), nothing is left
 *    before it, so delete the whole series with deleteEvent and stop.
 * 3. For `following` otherwise, work out the rule that ends the series just before the
 *    occurrence (ruleEndingBefore). This is the step that refuses a rule that cannot be split,
 *    so it runs before the transaction, and a refusal writes nothing.
 * 4. In one transaction:
 *    - `this`: record the occurrence as cancelled (an event_exceptions row; a repeat changes
 *      nothing), delete its own row if it has one, and clear the note and task links to it
 *      (clearRef), as for a one-off event.
 *    - `following`: store the ending rule, remove the occurrences from the occurrence on
 *      (removeOccurrences: their rows deleted, their links cleared), and delete the cancellations
 *      from it on, which the shortened rule no longer reaches.
 * 5. Last in it, send `deleted` for the rows removed, then `updated` for the series, whose exdates
 *    or rule changed, then `links_changed` for the links cleared.
 */
export function deleteOccurrence(ws: EventWrite, ref: OccurrenceRef, scope: OccurrenceScope): void {
  const series = getSeries(ws.db, ref);
  const at = ref.originalStartAt;
  if (scope === 'following' && !hasOccurrenceBefore(series.recurrenceRule!, series, at)) {
    return deleteEvent(ws, series.id);
  }
  // worked out before the transaction, so a rule that cannot be split writes nothing
  const endingRule =
    scope === 'following' ? ruleEndingBefore(series.recurrenceRule!, series, at) : null;

  ws.db.transaction((tx) => {
    let removed: RemovedOccurrences;
    if (scope === 'this') {
      tx.insert(eventExceptions)
        .values({ seriesId: series.id, originalStartAt: at })
        .onConflictDoNothing()
        .run();
      // the occurrence asked for goes, linked or not, and what links to it, as for a one-off
      const deletedIds = tx
        .delete(events)
        .where(and(eq(events.seriesId, series.id), eq(events.originalStartAt, at)))
        .returning({ id: events.id })
        .all()
        .map((row) => row.id);
      removed = { deletedIds, links: clearRef(tx, { eventId: series.id, originalStart: at }) };
    } else {
      tx.update(events).set({ recurrenceRule: endingRule }).where(eq(events.id, series.id)).run();
      removed = removeOccurrences(tx, series.id, (start) => compareOriginalStarts(start, at) >= 0);
      tx.delete(eventExceptions)
        .where(
          and(
            eq(eventExceptions.seriesId, series.id),
            isThisOrFollowing(eventExceptions.originalStartAt, at),
          ),
        )
        .run();
    }

    const inTx = { ...ws, db: tx };
    recordRemoved(inTx, removed);
    // its exdates or rule changed
    recordSaved(inTx, 'updated', getEvent(tx, series.id));
    sendLinks(inTx, removed.links);
  });
}

/**
 * updateOccurrence's "This event": edits the occurrence at `at` through its own row.
 *
 * 1. Refuse a recurrenceRule (an occurrence does not repeat), and a calendarId other than the
 *    series' (an occurrence is drawn with its series, so it stays on its calendar).
 * 2. If the occurrence already has a row, edited before, update that row with updateEvent and
 *    return it. updateEvent sends its own changes.
 * 3. Refuse an occurrence that was cancelled: it is no longer drawn, so there is nothing to edit.
 * 4. Otherwise make its row: the series' fields (copiedFields), the occurrence's own timing
 *    (slotOf: the series' length from `at`), then the updates over them, with `seriesId` and
 *    `originalStartAt` tying it to its slot and no rule.
 * 5. Send `created` for the row, then `updated` for the series: its exdates now include `at`,
 *    since they are worked out from its overrides, so FullCalendar draws the row instead of
 *    the series' occurrence there.
 */
function updateThisOccurrence(
  ws: EventWrite,
  series: Event,
  at: OriginalStart,
  updates: UpdateEventOptions,
): Event {
  if (updates.recurrenceRule !== undefined) {
    throw new InvalidInputError('An occurrence cannot have a recurrence rule of its own');
  }
  if (updates.calendarId !== undefined && updates.calendarId !== series.calendarId) {
    throw new InvalidInputError("An occurrence stays on its series' calendar");
  }
  const rowId = occurrenceRowAt(ws.db, series.id, at);
  if (rowId) return updateEvent(ws, rowId, updates);
  if (isCancelled(ws.db, series.id, at)) throw new InvalidInputError('The occurrence was deleted');

  const slot = slotOf(series, at);
  const { rest, timing: newTiming } = splitUpdates(slot, updates);
  const values = {
    ...copiedFields(series),
    ...rest,
    ...timingColumns(newTiming ?? slot),
    recurrenceRule: null,
    seriesId: series.id,
    originalStartAt: at,
  };
  return ws.db.transaction((tx) => {
    const inserted = tx.insert(events).values(values).returning().get();
    const [event] = withEventDetails(tx, [inserted]);
    const inTx = { ...ws, db: tx };
    recordSaved(inTx, 'created', event);
    // the occurrence's start is now among its exdates
    recordSaved(inTx, 'updated', getEvent(tx, series.id));
    return event;
  });
}

/**
 * updateOccurrence's "This and following": edits the occurrence at `at` and every later one, by
 * splitting the series there.
 *
 * First, outside the transaction, so that whatever throws writes nothing:
 *
 * 1. Whether `at` is the series' first occurrence (hasOccurrenceBefore). Nothing is then left
 *    before it, so the series is updated in place rather than split.
 * 2. The timing the part from `at` starts with: the occurrence's slot (slotOf), with the
 *    updates' timing over it (splitUpdates).
 * 3. Its rule: the updates' rule if they have one (null makes it a one-off), else the series'
 *    rule, with any COUNT lowered by the occurrences before `at` (ruleContinuingFrom).
 * 4. The old series' ending rule, when split (ruleEndingBefore). This and step 3 above refuse a rule
 *    that cannot be split.
 * 5. How later occurrences move (shiftOf): as the occurrence moved from its slot to its new
 *    start, in local time, so they land on the new series' occurrences across a DST change.
 *
 * Then, in one transaction:
 *
 * 6. At the first occurrence, update the series with the updates, the new timing and the rule.
 *    Otherwise, store the series' ending rule, and insert the new series: the old one's fields
 *    (copiedFields), the updates, the new timing and the rule.
 * 7. If the part from `at` is a one-off, it is the occurrence at `at`: the links to that occurrence
 *    move to it, and that override goes. The later occurrences are removed as for a "This and
 *    following" delete (removeOccurrences: their rows deleted, their links cleared), and their
 *    cancellations are dropped: a one-off has no other occurrences.
 * 8. Otherwise the overrides and cancellations from `at` on go to the series starting at `at` as
 *    Google Calendar takes them (followSeries): each whose original start that series has, the
 *    overrides with the updates' fields over their own, and the others go. The note and task
 *    links from `at` on move to it, their starts shifted (step 5 above, shiftRefs). At the first
 *    occurrence that series is the old one, edited as for "All events" (followLinks for the
 *    links).
 *
 * Last, in the same transaction:
 *
 * 9. Send `updated` for the old series and `created` for the new one (or `updated` for the
 *    series updated in place), `updated` for each row moved, `deleted` for the rows removed, and
 *    `links_changed` for the links moved or cleared. Return the series that starts at `at`.
 */
function updateFollowingOccurrences(
  ws: EventWrite,
  series: Event,
  at: OriginalStart,
  updates: UpdateEventOptions,
): Event {
  // its first occurrence, which is not startAt when the rule skips that day
  const atFirst = !hasOccurrenceBefore(series.recurrenceRule!, series, at);
  const slot = slotOf(series, at);
  const { rest, timing: newTiming } = splitUpdates(slot, updates);
  const start = newTiming ?? slot;
  // worked out before the transaction, so a rule that cannot be split writes nothing
  const rule =
    updates.recurrenceRule !== undefined
      ? updates.recurrenceRule
      : atFirst
        ? series.recurrenceRule
        : ruleContinuingFrom(series.recurrenceRule!, series, at);
  const endingRule = atFirst ? null : ruleEndingBefore(series.recurrenceRule!, series, at);
  const zone = series.timeZone ?? localTimeZone();
  const shift = shiftOf(slot, start, zone, updates.timeZone ?? zone);
  // a part that no longer repeats is a one-off named by the occurrence it was, at `at`
  const oneOffStart = rule === null ? at : null;

  return ws.db.transaction((tx) => {
    let starting: EventRow;
    if (atFirst) {
      starting = withAllDayDates(
        tx
          .update(events)
          .set({
            ...rest,
            ...timingColumns(start),
            recurrenceRule: rule,
            originalStartAt: oneOffStart,
          })
          .where(eq(events.id, series.id))
          .returning()
          .get()!,
      );
    } else {
      tx.update(events).set({ recurrenceRule: endingRule }).where(eq(events.id, series.id)).run();
      starting = withAllDayDates(
        tx
          .insert(events)
          .values({
            ...copiedFields(series),
            ...rest,
            ...timingColumns(start),
            recurrenceRule: rule,
            originalStartAt: oneOffStart,
          })
          .returning()
          .get(),
      );
    }

    let removed: RemovedOccurrences;
    let movedIds: EventId[] = [];
    if (rule === null) {
      // the one-off is the occurrence at `at`, which its links name, and that override goes
      const links = moveRefs(
        tx,
        { eventId: series.id, originalStart: at },
        { eventId: starting.id, originalStart: at },
      );
      const ownRow = tx
        .delete(events)
        .where(and(eq(events.seriesId, series.id), eq(events.originalStartAt, at)))
        .returning({ id: events.id })
        .all()
        .map((row) => row.id);
      removed = removeOccurrences(tx, series.id, (start) => compareOriginalStarts(start, at) > 0);
      tx.delete(eventExceptions)
        .where(
          and(
            eq(eventExceptions.seriesId, series.id),
            isThisOrFollowing(eventExceptions.originalStartAt, at),
          ),
        )
        .run();
      addLinkChanges(removed.links, links);
      removed.deletedIds.unshift(...ownRow);
    } else {
      // the overrides and cancellations from `at` on, kept by the series from `at` or gone
      const fromAt = (start: OriginalStart) => compareOriginalStarts(start, at) >= 0;
      const followed = followSeries(tx, series, starting, {
        overrides: tx
          .select()
          .from(events)
          .where(and(eq(events.seriesId, series.id), isThisOrFollowing(events.originalStartAt, at)))
          .all()
          .map(withAllDayDates),
        cancelled: cancelledStarts(tx, series.id).filter(fromAt),
        fields: followedFields(rest),
        retimed: newTiming !== undefined,
        stays: (start) => compareOriginalStarts(shift(start), start) === 0,
      });
      removed = followed.removed;
      movedIds = followed.keptIds;
      // the links to the occurrences from `at` on go with them: in place at the first occurrence,
      // as for "All events", else to the new series, shifted as the occurrence moved
      addLinkChanges(
        removed.links,
        atFirst
          ? followLinks(tx, series, starting)
          : shiftRefs(tx, series.id, starting.id, linkedStarts(tx, series.id, fromAt), shift),
      );
    }

    const event = getEvent(tx, starting.id);
    const inTx = { ...ws, db: tx };
    if (atFirst) {
      recordSaved(inTx, 'updated', event);
    } else {
      recordSaved(inTx, 'updated', getEvent(tx, series.id));
      recordSaved(inTx, 'created', event);
    }
    recordUpdated(inTx, movedIds);
    recordRemoved(inTx, removed);
    sendLinks(inTx, removed.links);
    return event;
  });
}

// A write's row, once it is written: indexed for search and mentions, and sent. An override is in
// search only while it differs from its series, whose overrides are looked at again (indexEvents).
function recordSaved(ws: EventWrite, type: 'created' | 'updated', event: Event): void {
  indexEvent(ws.db, event);
  indexMentions(ws, event.id, event.description);
  ws.changes.emit({ area: 'event', type, event });
}

// recordSaved, as `updated`, for each of these events, read again so each is the row as it is now
function recordUpdated(ws: EventWrite, ids: EventId[]): void {
  for (const event of ids.length > 0 ? getEventsByIds(ws.db, ids) : []) {
    recordSaved(ws, 'updated', event);
  }
}

// drops the rows a write deleted, if any, from search and mentions, and sends `deleted` for them
function recordRemoved(ws: EventWrite, { deletedIds }: RemovedOccurrences): void {
  if (deletedIds.length === 0) return;
  removeFromIndex(ws.db, deletedIds);
  removeMentionItems(ws, deletedIds);
  ws.changes.emit({ area: 'event', type: 'deleted', eventIds: deletedIds });
}

// sends `links_changed` for the notes and tasks a write moved or unlinked, if any. Neither index
// holds a note's or task's event link.
function sendLinks(ws: EventWrite, links: LinkChanges): void {
  if (hasLinkChanges(links)) ws.changes.emit({ area: 'event', type: 'links_changed', ...links });
}

/**
 * The series an occurrence write is about, once it is clear the write can act on it. Every
 * occurrence write starts here, so a refused one has written nothing. It throws, in order:
 *
 * 1. NotFoundError when the series does not exist.
 * 2. ExternalReadOnlyError when it is synced: its occurrences come from its provider.
 * 3. InvalidInputError when it does not repeat, or its stored rule cannot be read (checkRule;
 *    one stored before rules were checked may not pass).
 * 4. InvalidInputError when `ref.originalStartAt` is not one of its occurrences: neither one its
 *    rule makes (isOccurrence: a day for an all-day series, an instant for a timed one), nor one
 *    that has an override or was cancelled. Those two are accepted even when the rule no longer
 *    makes them, after it was edited, so a row the calendar still draws can always be edited or
 *    deleted.
 */
function getSeries(db: Db, ref: OccurrenceRef): Event {
  const series = getEvent(db, ref.seriesId);
  assertRowEditable(series);
  if (series.recurrenceRule === null) {
    throw new InvalidInputError(`Not a recurring event: ${series.id}`);
  }
  // one stored before rules were checked may not be readable
  checkRule(series.recurrenceRule);

  const at = ref.originalStartAt;
  const madeByRule = isOccurrence(series.recurrenceRule, series, at);
  // a row or a cancellation counts even where the rule, edited since, no longer makes the slot
  const hasRow = occurrenceRowAt(db, series.id, at) !== undefined;
  const cancelled = isCancelled(db, series.id, at);
  if (!madeByRule && !hasRow && !cancelled) {
    throw new InvalidInputError(`Not an occurrence of ${series.id}: ${formatOriginalStart(at)}`);
  }
  return series;
}

// a calendar events can be written to by the user: one that exists and is not synced
function assertLocalCalendar(db: Db, calendarId: CalendarId): void {
  const calendar = db
    .select({ sourceId: calendars.sourceId })
    .from(calendars)
    .where(eq(calendars.id, calendarId))
    .get();
  if (!calendar) throw new NotFoundError(calendarId);
  // a synced calendar's events come from its provider
  if (calendar.sourceId !== null) throw new ExternalReadOnlyError(calendarId);
}
