import { CalendarId, EventId, NoteId, TaskId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { Db } from '../shared/db';
import { ExternalReadOnlyError, InvalidInputError, NotFoundError } from '../shared/errors';
import {
  CalendarSummary,
  DateString,
  DayRange,
  Event,
  EventInstance,
  EventMeetings,
  OriginalStart,
  LinkState,
  SearchExclude,
} from '@common/types';
import {
  compareOriginalStarts,
  formatOriginalStart,
  isDayStart,
  originalStartOf,
  sameOriginalStart,
} from '@common/original-starts';
import { CreateEventOptions, OccurrenceRef, OccurrenceScope, UpdateEventOptions } from './types';
import {
  allDayTimes,
  withAllDayDates,
  type EventRow,
  type EventRecord,
  type StoredTiming,
  type Timing,
} from './model';
import {
  checkRule,
  daysBetween,
  hasOccurrenceBefore,
  isOccurrence,
  ruleContinuingFrom,
  ruleEndingBefore,
  ruleForKind,
  seriesHasStart,
  shiftByLocalTime,
} from './recurrence';
import {
  assertNotSynced,
  assertRowEditable,
  hasLinkInState,
  withExternalRefs,
} from '../integrations/refs';
import { DEFAULT_CALENDAR_ID } from '../calendars/types';
import {
  addDaysToDateString,
  datesSpanning,
  fromDateString,
  isDateString,
  isTimeZone,
  localTimeZone,
  toDateString,
} from '../shared/dates';
import { ChangeListener, ChangeListeners } from '../shared/changes';
import { withMeetings } from './meetings';
import { meetingRange } from '@common/occurrences';
import {
  addLinkChanges,
  clearRef,
  clearRefs,
  firstOccurrenceStart,
  hasLinkChanges,
  instanceOf,
  linkedStarts,
  LinkChanges,
  moveRefs,
  noLinkChanges,
  shiftRefs,
  type EventRefInput,
} from './refs';

export interface CalendarRangeOptions {
  // only these calendars; every visible one when left out
  calendarIds?: CalendarId[];
}

// Fetches synced calendars' events from `from` on into the database, for a read that reaches back
// before the window sync keeps, and returns the calendars it saved events for: EventFetcher's
// fetchHistory, which the workspace passes in. It never rejects, and returns at once when the
// calendars already reach back that far.
export type FetchHistory = (from: Date, calendarIds?: CalendarId[]) => Promise<CalendarId[]>;

// What a write changed, for in-process subscribers: the workspace keeps search in step, and the IPC
// layer will forward them to the renderer. Sent after the write commits, with the row as written.
// `deleted` carries every row the delete removed: the event, and a series' overrides.
// `events_fetched` names the synced calendars whose older events a read fetched and saved
// (see listForCalendar); SyncWriter indexed them as it saved them. `links_changed` names the notes
// and tasks whose event link a write moved to another event or start, or cleared, to keep it on
// its occurrence (docs/calendar/occurrence-links.md, "Keeping refs on their occurrence"), as a deleted task
// names the notes it unlinked: the ChangeTracker refetches notes and tasks for it. It comes after
// the write's other changes.
export type EventChange =
  | { type: 'created'; event: Event }
  | { type: 'updated'; event: Event }
  | { type: 'deleted'; eventIds: EventId[] }
  | { type: 'events_fetched'; calendarIds: CalendarId[] }
  | { type: 'links_changed'; noteIds: NoteId[]; taskIds: TaskId[] };

export class EventService {
  private readonly changes = new ChangeListeners<EventChange>('Event');

  constructor(
    private readonly db: BetterSQLite3Database,
    // none in tests that read the database alone
    private readonly fetchHistory?: FetchHistory,
    // the time meetings are listed around; fixed in tests
    private readonly now: () => Date = () => new Date(),
  ) {}

  // returns a function that unsubscribes the listener
  onChange(listener: ChangeListener<EventChange>): () => void {
    return this.changes.add(listener);
  }

  getById(id: EventId): Event {
    const event = this.db.select().from(events).where(eq(events.id, id)).get();
    if (!event) throw new NotFoundError(id);
    const [withDetails] = this.withDetails([event]);
    return withDetails;
  }

  /**
   * The instance a ref names, to show it (`events.getInstance`): an override when it has one,
   * else the series at the occurrence's slot, or a one-off as it is now, and whether it is
   * cancelled (`instanceOf`). A series without a start is the series at its own start. Throws
   * NotFoundError for no such event.
   */
  getInstance(ref: EventRefInput): EventInstance {
    return instanceOf(this.db, ref);
  }

  getByIds(ids: EventId[]): Event[] {
    return this.withDetails(this.db.select().from(events).where(inArray(events.id, ids)).all());
  }

  createEvent(options: CreateEventOptions): Event {
    const calendarId = options.calendarId ?? DEFAULT_CALENDAR_ID;
    // synchronous from this check to the insert, so the calendar cannot become synced or be
    // removed in between
    this.assertLocalCalendar(calendarId);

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
      recurrenceRule:
        options.recurrenceRule !== undefined ? checkRule(options.recurrenceRule) : null,
      // a one-off is identified by the start it is made with (EventRef; an all-day one by its first
      // day); a series' occurrences by its rule
      originalStartAt: options.recurrenceRule !== undefined ? null : originalStartOf(newTiming),
      ...(options.status && { status: options.status }),
      ...(options.kind && { kind: options.kind }),
      meetingUrl: options.meetingUrl ?? null,
      color: options.color ?? null,
    };

    const insertedEvent = this.db.insert(events).values(newEvent).returning().get();
    const [event] = this.withDetails([insertedEvent]);
    this.changes.emit({ type: 'created', event });
    return event;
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
  updateEvent(id: EventId, updates: UpdateEventOptions): Event {
    // throws NotFoundError when the event does not exist
    const existing = this.getById(id);
    assertRowEditable(existing);
    if (updates.calendarId !== undefined) this.assertLocalCalendar(updates.calendarId);

    if (updates.timeZone !== undefined) checkTimeZone(updates.timeZone);
    if (typeof updates.recurrenceRule === 'string') {
      if (existing.seriesId !== null) {
        throw new InvalidInputError('An occurrence cannot have a recurrence rule of its own');
      }
      checkRule(updates.recurrenceRule);
    }
    const { rest, timing: newTiming } = splitUpdates(existing, updates);
    const gainsRule =
      existing.recurrenceRule === null && typeof updates.recurrenceRule === 'string';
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
    // made all-day, or timed, with the rule it has: its UNTIL is written for the new kind
    if (follows && newTiming && updates.recurrenceRule === undefined) {
      const rule = ruleForKind(existing.recurrenceRule!, existing, {
        ...newTiming,
        timeZone: updates.timeZone ?? existing.timeZone,
      });
      if (rule !== existing.recurrenceRule) Object.assign(changed, { recurrenceRule: rule });
    }

    const { updatedEvent, removed, followedIds } = this.db.transaction((tx) => {
      const updated = tx.update(events).set(changed).where(eq(events.id, id)).returning().get();
      if (!updated) {
        return { updatedEvent: updated, removed: noOccurrencesRemoved(), followedIds: [] };
      }
      const row = withAllDayDates(updated);
      if (follows) {
        const { keptIds, removed } = followSeries(tx, existing, row, {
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
        addLinkChanges(removed.links, followLinks(tx, existing, row));
        return { updatedEvent: row, removed, followedIds: keptIds };
      }
      if (gainsRule) {
        const first = firstOccurrenceStart(row);
        const was = existing.originalStartAt!;
        const links = moveRefs(
          tx,
          { eventId: id, originalStart: was },
          { eventId: id, originalStart: first },
        );
        return {
          updatedEvent: row,
          removed: { ...noOccurrencesRemoved(), links },
          followedIds: [],
        };
      }
      if (!losesRule) {
        return { updatedEvent: row, removed: noOccurrencesRemoved(), followedIds: [] };
      }
      // the event is its first occurrence now, whose own row goes
      const first = firstOccurrenceStart(existing);
      const own = deleteOverrideAt(tx, id, first);
      const ownRow = own.ids;
      // its other occurrences, and their links
      const removed = removeOccurrences(tx, id, (at) => !sameOriginalStart(at, first));
      addLinkChanges(removed.links, own.links);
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
      return { updatedEvent: row, removed, followedIds: [] };
    });
    if (!updatedEvent) throw new NotFoundError(id);
    const [withDetails] = this.withDetails([updatedEvent]);
    this.emitRemoved(removed);
    this.changes.emit({ type: 'updated', event: withDetails });
    this.emitUpdated(followedIds);
    this.emitLinks(removed.links);
    return withDetails;
  }

  deleteEvent(id: EventId): void {
    // events have no archivedAt column (unlike notes/tasks/projects) — this
    // is a hard delete
    assertNotSynced(this.db, id);
    const removed = this.db.transaction((tx): RemovedOccurrences => {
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
      return { deletedIds: [id, ...rowIds], links };
    });
    this.emitRemoved(removed);
    this.emitLinks(removed.links);
  }

  /**
   * Edits one occurrence of a local series ("This event"), or it and every later one ("This and
   * following"). "All events" is updateEvent on the series' id.
   *
   * `ref` identifies the occurrence by its series and the original start it has in the series: an
   * expanded occurrence's start (for an all-day series, its day), or an override's originalStartAt
   * (see OccurrenceRef). `updates` are
   * the fields to change, as for updateEvent.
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
   * refused edit changes nothing. The changes are sent once the writes commit.
   */
  updateOccurrence(ref: OccurrenceRef, scope: OccurrenceScope, updates: UpdateEventOptions): Event {
    const series = this.getSeries(ref);
    if (updates.timeZone !== undefined) checkTimeZone(updates.timeZone);
    if (scope === 'this') return this.updateThisOccurrence(series, ref.originalStartAt, updates);
    if (typeof updates.recurrenceRule === 'string') checkRule(updates.recurrenceRule);
    if (updates.calendarId !== undefined) this.assertLocalCalendar(updates.calendarId);
    return this.updateFollowingOccurrences(series, ref.originalStartAt, updates);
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
   * 5. Send `deleted` for the rows removed, then `updated` for the series, whose exdates or rule
   *    changed, then `links_changed` for the links cleared.
   */
  deleteOccurrence(ref: OccurrenceRef, scope: OccurrenceScope): void {
    const series = this.getSeries(ref);
    const at = ref.originalStartAt;
    if (scope === 'following' && !hasOccurrenceBefore(series.recurrenceRule!, series, at)) {
      return this.deleteEvent(series.id);
    }
    // worked out before the transaction, so a rule that cannot be split writes nothing
    const endingRule =
      scope === 'following' ? ruleEndingBefore(series.recurrenceRule!, series, at) : null;

    const removed = this.db.transaction((tx): RemovedOccurrences => {
      if (scope === 'this') {
        tx.insert(eventExceptions)
          .values({ seriesId: series.id, originalStartAt: at })
          .onConflictDoNothing()
          .run();
        // the occurrence asked for goes, linked or not, and what links to it, as for a one-off
        const own = deleteOverrideAt(tx, series.id, at);
        const links = clearRef(tx, { eventId: series.id, originalStart: at });
        addLinkChanges(links, own.links);
        return { ...noOccurrencesRemoved(), deletedIds: own.ids, links };
      }
      tx.update(events).set({ recurrenceRule: endingRule }).where(eq(events.id, series.id)).run();
      const removed = removeOccurrences(
        tx,
        series.id,
        (start) => compareOriginalStarts(start, at) >= 0,
      );
      tx.delete(eventExceptions)
        .where(
          and(
            eq(eventExceptions.seriesId, series.id),
            isThisOrFollowing(eventExceptions.originalStartAt, at),
          ),
        )
        .run();
      return removed;
    });

    this.emitRemoved(removed);
    // its exdates or rule changed
    this.changes.emit({ type: 'updated', event: this.getById(series.id) });
    this.emitLinks(removed.links);
  }

  /**
   * updateOccurrence's "This event": edits the occurrence at `at` through its own row.
   *
   * 1. Refuse a recurrenceRule (an occurrence does not repeat), and a calendarId other than the
   *    series' (an occurrence is drawn with its series, so it stays on its calendar).
   * 2. If the occurrence already has a row, edited before, update that row with updateEvent and
   *    return it. updateEvent sends its own change.
   * 3. Refuse an occurrence that was cancelled: it is no longer drawn, so there is nothing to edit.
   * 4. Otherwise make its row: the series' fields (copiedFields), the occurrence's own timing
   *    (slotOf: the series' length from `at`), then the updates over them, with `seriesId` and
   *    `originalStartAt` tying it to its slot and no rule.
   * 5. Send `created` for the row, then `updated` for the series: its exdates now include `at`,
   *    since they are worked out from its overrides, so FullCalendar draws the row instead of
   *    the series' occurrence there.
   */
  private updateThisOccurrence(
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
    const rowId = this.occurrenceRowAt(series.id, at);
    if (rowId) return this.updateEvent(rowId, updates);
    if (this.isCancelled(series.id, at)) throw new InvalidInputError('The occurrence was deleted');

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
    const inserted = this.db.insert(events).values(values).returning().get();
    const [event] = this.withDetails([inserted]);
    this.changes.emit({ type: 'created', event });
    // the occurrence's start is now among its exdates
    this.changes.emit({ type: 'updated', event: this.getById(series.id) });
    return event;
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
   * Last, after the commit:
   *
   * 9. Send `updated` for the old series and `created` for the new one (or `updated` for the
   *    series updated in place), `updated` for each row moved, `deleted` for the rows removed, and
   *    `links_changed` for the links moved or cleared. Return the series that starts at `at`.
   */
  private updateFollowingOccurrences(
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

    const { startingId, createdId, movedIds, removed } = this.db.transaction((tx) => {
      let starting: EventRow;
      let createdId: EventId | null = null;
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
        createdId = starting.id;
      }
      const startingId = starting.id;

      if (rule === null) {
        // the one-off is the occurrence at `at`, which its links name, and that override goes
        const own = deleteOverrideAt(tx, series.id, at);
        const ownRow = own.ids;
        const links = moveRefs(
          tx,
          { eventId: series.id, originalStart: at },
          { eventId: startingId, originalStart: at },
        );
        addLinkChanges(links, own.links);
        const removed = removeOccurrences(
          tx,
          series.id,
          (start) => compareOriginalStarts(start, at) > 0,
        );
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
        return { startingId, createdId, movedIds: [], removed };
      }

      // the overrides and cancellations from `at` on, kept by the series from `at` or gone
      const fromAt = (start: OriginalStart) => compareOriginalStarts(start, at) >= 0;
      const { keptIds, removed } = followSeries(tx, series, starting, {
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
      // the links to the occurrences from `at` on go with them: in place at the first occurrence,
      // as for "All events", else to the new series, shifted as the occurrence moved
      addLinkChanges(
        removed.links,
        atFirst
          ? followLinks(tx, series, starting)
          : shiftRefs(tx, series.id, startingId, linkedStarts(tx, series.id, fromAt), shift),
      );
      return { startingId, createdId, movedIds: keptIds, removed };
    });

    const starting = this.getById(startingId);
    if (createdId) {
      this.changes.emit({ type: 'updated', event: this.getById(series.id) });
      this.changes.emit({ type: 'created', event: starting });
    } else {
      this.changes.emit({ type: 'updated', event: starting });
    }
    this.emitUpdated(movedIds);
    this.emitRemoved(removed);
    this.emitLinks(removed.links);
    return starting;
  }

  // sends `updated` for each of these events, read again so the change carries the row as it is now
  private emitUpdated(ids: EventId[]): void {
    for (const event of ids.length > 0 ? this.getByIds(ids) : []) {
      this.changes.emit({ type: 'updated', event });
    }
  }

  // sends `deleted` for the rows removeOccurrences removed
  private emitRemoved({ deletedIds }: RemovedOccurrences): void {
    if (deletedIds.length > 0) this.changes.emit({ type: 'deleted', eventIds: deletedIds });
  }

  // sends `links_changed` for the notes and tasks a write moved or unlinked, if any
  private emitLinks(links: LinkChanges): void {
    if (hasLinkChanges(links)) this.changes.emit({ type: 'links_changed', ...links });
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
  private getSeries(ref: OccurrenceRef): Event {
    const series = this.getById(ref.seriesId);
    assertRowEditable(series);
    if (series.recurrenceRule === null) {
      throw new InvalidInputError(`Not a recurring event: ${series.id}`);
    }
    // one stored before rules were checked may not be readable
    checkRule(series.recurrenceRule);

    const at = ref.originalStartAt;
    const madeByRule = isOccurrence(series.recurrenceRule, series, at);
    // a row or a cancellation counts even where the rule, edited since, no longer makes the slot
    const hasRow = this.occurrenceRowAt(series.id, at) !== undefined;
    const cancelled = this.isCancelled(series.id, at);
    if (!madeByRule && !hasRow && !cancelled) {
      throw new InvalidInputError(`Not an occurrence of ${series.id}: ${formatOriginalStart(at)}`);
    }
    return series;
  }

  // the id of the series' override for the occurrence at `at`, if it has one
  private occurrenceRowAt(seriesId: EventId, at: OriginalStart): EventId | undefined {
    return this.db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.seriesId, seriesId), eq(events.originalStartAt, at)))
      .get()?.id;
  }

  // whether the series' occurrence at `at` was cancelled (has an event_exceptions row)
  private isCancelled(seriesId: EventId, at: OriginalStart): boolean {
    const cancellation = this.db
      .select({ seriesId: eventExceptions.seriesId })
      .from(eventExceptions)
      .where(and(eq(eventExceptions.seriesId, seriesId), eq(eventExceptions.originalStartAt, at)))
      .get();
    return cancellation !== undefined;
  }

  /**
   * Every event of the visible calendars that may occur within [start, end], in one list: what the
   * calendar view hands FullCalendar for its visible range. Unpaginated, since a view's range is
   * bounded. Series come with their exdates.
   *
   * Recurring rows are returned un-expanded (their startAt/endAt, or an all-day series' dates, are
   * just the series' anchor occurrence, not every instance) and filtered loosely: a series can't
   * produce an occurrence before its own anchor start, but whether it's *still* recurring by
   * `start` depends on evaluating the rule's UNTIL/COUNT, which is left to FullCalendar's RRULE
   * expansion rather than reimplemented here. A long-ended series can be over-fetched harmlessly:
   * it expands to zero instances in range.
   *
   * Events whose provider item was cancelled or deleted (link state `removed`) are kept only for
   * the notes linked to them, and are left out of the calendar.
   *
   * So are the events of a synced calendar that is no longer selected: unticking one only flips
   * the flag, and its events stay stored until the next sync run deletes them, which may not
   * happen soon (offline, or an account that needs reconnecting). A local calendar is always read.
   *
   * Synced calendars are mirrored from EVENT_HISTORY_WINDOW_MS back. When the range starts before
   * what a synced calendar of the read has, that calendar's older events are fetched from its
   * provider and saved first, and the read waits for that before reading the database. Other
   * readers hear of it through `events_fetched`. A fetch that fails is logged and tried again by
   * the next read; this one returns what the database has. Reads inside what is fetched wait on
   * nothing.
   */
  async listForCalendar(
    start: Date,
    end: Date,
    options: CalendarRangeOptions = {},
  ): Promise<Event[]> {
    const fetched = (await this.fetchHistory?.(start, options.calendarIds)) ?? [];
    if (fetched.length > 0) this.changes.emit({ type: 'events_fetched', calendarIds: fetched });
    return this.readRange(start, end, options);
  }

  /**
   * The events `listForCalendar` reads around now (`meetingRange`), each with its meetings then:
   * what a link picker lists while nothing is typed. An override is its own event here, whatever its title, as it is
   * drawn from its own row. `exclude.linkedFrom` leaves out the meetings any of those link to, as
   * a search does, and an event left with none.
   */
  async listMeetings(exclude: Pick<SearchExclude, 'linkedFrom'> = {}): Promise<EventMeetings[]> {
    const range = meetingRange(this.now());
    const listed = await this.listForCalendar(range.start, range.end);
    return withMeetings(this.db, listed, range, exclude.linkedFrom ?? []);
  }

  // the database's events for listForCalendar
  private readRange(start: Date, end: Date, options: CalendarRangeOptions): Event[] {
    const rows = this.db
      .select({ event: events })
      .from(events)
      .innerJoin(calendars, eq(calendars.id, events.calendarId))
      .where(
        and(
          inRange(start, end),
          eq(calendars.visible, true),
          // an unticked synced calendar's events stay stored until a sync run deletes them; they
          // leave the view at once
          or(eq(calendars.selected, true), isNull(calendars.sourceId)),
          options.calendarIds ? inArray(events.calendarId, options.calendarIds) : undefined,
          not(hasLinkInState('event', events.id, LinkState.REMOVED)),
        ),
      )
      .all();
    // ordered here, as an all-day event's start is worked out from its date (byStart)
    return this.withDetails(rows.map((row) => row.event)).sort(byStart);
  }

  // a calendar events can be written to by the user: one that exists and is not synced
  private assertLocalCalendar(calendarId: CalendarId): void {
    const calendar = this.db
      .select({ sourceId: calendars.sourceId })
      .from(calendars)
      .where(eq(calendars.id, calendarId))
      .get();
    if (!calendar) throw new NotFoundError(calendarId);
    // a synced calendar's events come from its provider
    if (calendar.sourceId !== null) throw new ExternalReadOnlyError(calendarId);
  }

  private withDetails(rows: EventRecord[]): Event[] {
    return withEventDetails(this.db, rows);
  }
}

// An event row as the read model (withAllDayDates): its `calendar`, `external`, `exdates` and
// `overrideStarts`, each in one batched lookup.
// Shared with services that write an event column of their own, such as FavoritesService.
// Synchronous, so it also runs inside a transaction (`db` can be one).
export function withEventDetails(db: Db, rows: EventRecord[]): Event[] {
  const { exdates, overrideStarts } = exdatesOf(
    db,
    rows.filter((row) => row.recurrenceRule !== null).map((row) => row.id),
  );
  const calendarsById = calendarSummaries(db, [...new Set(rows.map((row) => row.calendarId))]);
  const withExternal = withExternalRefs(db, rows.map(withAllDayDates));
  return withExternal.map((row) => ({
    ...row,
    calendar: calendarsById.get(row.calendarId)!,
    exdates: exdates.get(row.id) ?? [],
    overrideStarts: overrideStarts.get(row.id) ?? [],
  }));
}

/**
 * The overrides of these series that may occur in the range, on any calendar, less those sync
 * removed, as events.
 */
export function overridesBetween(db: Db, seriesIds: EventId[], { start, end }: DayRange): Event[] {
  if (seriesIds.length === 0) return [];
  const rows = db
    .select()
    .from(events)
    .where(
      and(
        inArray(events.seriesId, seriesIds),
        inRange(start, end),
        not(hasLinkInState('event', events.id, LinkState.REMOVED)),
      ),
    )
    .all();
  return withEventDetails(db, rows);
}

// the calendars events belong to, as their events show them; every event has one (a foreign key)
function calendarSummaries(db: Db, ids: CalendarId[]): Map<CalendarId, CalendarSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: calendars.id, name: calendars.name, color: calendars.color })
    .from(calendars)
    .where(inArray(calendars.id, ids))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * A timing as the columns that store it, and only those: an all-day event's without its instants
 * (StoredTiming).
 */
export function timingColumns(timing: Timing): StoredTiming {
  const { allDay, startDate, endDate } = timing;
  if (allDay) return { startAt: null, endAt: null, allDay, startDate, endDate };
  return { startAt: timing.startAt, endAt: timing.endAt, allDay, startDate, endDate };
}

/**
 * What each series no longer has, as FullCalendar's exdate: its cancelled occurrences, and the
 * original starts of its overrides (moved or edited, removed or not), in time order. And apart,
 * `overrideStarts`: the original starts of its overrides still on the calendar (not removed by
 * sync), occurrences it still has though they are drawn from their own rows.
 */
function exdatesOf(
  db: Db,
  seriesIds: EventId[],
): {
  exdates: Map<EventId, OriginalStart[]>;
  overrideStarts: Map<EventId, OriginalStart[]>;
} {
  const exdates = new Map<EventId, OriginalStart[]>();
  const overrideStarts = new Map<EventId, OriginalStart[]>();
  if (seriesIds.length === 0) return { exdates, overrideStarts };
  const add = (to: Map<EventId, OriginalStart[]>, seriesId: EventId, at: OriginalStart) =>
    to.set(seriesId, [...(to.get(seriesId) ?? []), at]);

  // the cancelled occurrences
  const cancelled = db
    .select()
    .from(eventExceptions)
    .where(inArray(eventExceptions.seriesId, seriesIds))
    .all();
  // the moved or edited occurrences, by the start each replaces
  const occurrences = db
    .select({
      seriesId: events.seriesId,
      originalStartAt: events.originalStartAt,
      removed: sql<number>`${hasLinkInState('event', events.id, LinkState.REMOVED)}`.mapWith(
        Boolean,
      ),
    })
    .from(events)
    .where(inArray(events.seriesId, seriesIds))
    .all();

  for (const row of cancelled) add(exdates, row.seriesId, row.originalStartAt);
  for (const row of occurrences) {
    const start = row.originalStartAt!;
    add(exdates, row.seriesId!, start);
    if (!row.removed) add(overrideStarts, row.seriesId!, start);
  }
  // the lists arrive one after the other, so each series' starts are put in time order
  for (const starts of [...exdates.values(), ...overrideStarts.values()]) {
    starts.sort(compareOriginalStarts);
  }
  return { exdates, overrideStarts };
}

/**
 * The range filter of listForCalendar, in two parts, one per kind of event, each a range scan of
 * its own index (SQLite reads an OR of the two as the union of both scans):
 *
 * - A timed event by its instants, under `idx_events_start_at_id`.
 * - An all-day event by its dates, as the days the range covers in the zone the app runs in, under
 *   `idx_events_start_date_id`. It has no instants (shared/dates.ts): its days are the same in any
 *   zone, so it is read on the range's first and last day whatever zone it was written in.
 *
 * A non-recurring event must overlap the range; a series need only start by its end (see
 * listForCalendar).
 */
function inRange(start: Date, end: Date) {
  // the days the range covers: from the one `start` is on to the one `end` is on
  const firstDate = toDateString(start);
  const lastDate = toDateString(end);
  return or(
    and(
      eq(events.allDay, false),
      lte(events.startAt, end),
      or(isNotNull(events.recurrenceRule), gte(events.endAt, start)),
    ),
    // the end date is exclusive
    and(
      eq(events.allDay, true),
      lte(events.startDate, lastDate),
      or(isNotNull(events.recurrenceRule), gt(events.endDate, firstDate)),
    ),
  );
}

// the order listForCalendar returns events in: by when each starts here (an all-day one at the
// start of its first day), then by id
function byStart(a: Event, b: Event): number {
  return a.startAt.getTime() - b.startAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** What removeOccurrences did, for the caller to send once it commits. */
interface RemovedOccurrences {
  // overrides deleted
  deletedIds: EventId[];
  // the notes and tasks whose links moved or were cleared
  links: LinkChanges;
}

function noOccurrencesRemoved(): RemovedOccurrences {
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
function removeOccurrences(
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
function isThisOrFollowing(column: SQLiteColumn, at: OriginalStart): SQL {
  return and(eq(sql`length(${column})`, formatOriginalStart(at).length), gte(column, at))!;
}

/**
 * Updates as the columns other than timing, and the timing worked out again from the effective
 * values when any part of it changes, so an all-day event's dates and instants stay in step.
 */
function splitUpdates(existing: Timing, updates: UpdateEventOptions) {
  const { startAt, endAt, allDay, startDate, endDate, ...rest } = updates;
  const timingChanged = [startAt, endAt, allDay, startDate, endDate].some((v) => v !== undefined);
  return {
    rest,
    timing: timingChanged
      ? timing({
          startAt: startAt ?? existing.startAt,
          endAt: endAt ?? existing.endAt,
          allDay: allDay ?? existing.allDay,
          // dates given now win; otherwise kept only while the instants are unchanged
          startDate:
            startDate ?? (startAt === undefined ? (existing.startDate ?? undefined) : undefined),
          endDate: endDate ?? (endAt === undefined ? (existing.endDate ?? undefined) : undefined),
        })
      : undefined,
  };
}

// The timing a series' occurrence at `at` (its original start) has before any edit, which an
// occurrence edit starts from. Timed: the series' length from `at`. All-day: the day `at` is, for
// as many days as the series lasts, with its instants the starts of those days here. (A start of
// the other kind, which identifies no occurrence of the series, is taken at the time it is shown
// at.)
export function slotOf(series: Timing, at: OriginalStart): Timing {
  if (series.allDay) {
    const startDate = isDayStart(at) ? at : toDateString(at);
    const endDate = addDaysToDateString(startDate, daysBetween(series.startDate, series.endDate));
    return {
      startAt: fromDateString(startDate),
      endAt: fromDateString(endDate),
      allDay: true,
      startDate,
      endDate,
    };
  }
  const length = series.endAt.getTime() - series.startAt.getTime();
  const instant = isDayStart(at) ? fromDateString(at) : at;
  return {
    startAt: instant,
    endAt: new Date(instant.getTime() + length),
    allDay: false,
    startDate: null,
    endDate: null,
  };
}

// What an override or a series split off takes from its series, besides timing and rule,
// before the edit's updates go over it. Not its id, sync state or links, which belong to the
// series alone.
function copiedFields(series: Event) {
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
function followedFields(rest: Omit<UpdateEventOptions, keyof Timing>): Partial<Event> {
  return Object.fromEntries(
    Object.entries(rest).filter(([key, value]) => key !== 'recurrenceRule' && value !== undefined),
  ) as Partial<Event>;
}

// the original starts of a series' cancelled occurrences, in time order
function cancelledStarts(tx: Db, seriesId: EventId): OriginalStart[] {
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
function followSeries(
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

// an override's timing with the series' length from its own start (in days, all-day), as the
// columns to write; its own when one of the two is all-day and the other isn't
function lengthFrom(row: Timing, series: Timing): Partial<Timing> {
  if (row.allDay !== series.allDay) return {};
  if (row.allDay && series.allDay) {
    const endDate = addDaysToDateString(
      row.startDate,
      daysBetween(series.startDate, series.endDate),
    );
    return { endDate };
  }
  return {
    endAt: new Date(row.startAt.getTime() + series.endAt.getTime() - series.startAt.getTime()),
  };
}

/**
 * Where an edit of a series (`before`, now `after`) leaves the note and task links to its
 * occurrences, as SyncWriter leaves a synced series': one to a start it still has stays; one to a
 * start it no longer has moves with the series' start (movedStarts, shiftRefs in its
 * collision-safe order) when the moved start is one it has and didn't have before, so a note on
 * Dec 15 at 10:30 is on Dec 15 at 11:00; the others stay, no longer in the series (instanceOf).
 */
function followLinks(tx: Db, before: EventRow, after: EventRow): LinkChanges {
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

/** A series' timing and zone, what movedStarts compares. */
export type SeriesTimes = Timing & { timeZone: string | null };

/**
 * How a series' change moves its occurrences, from the series as it was (`before`) to as it is
 * now (`after`), or null when its start, all-day dates and zone are as they were: its occurrences
 * move as its start did, in local time (shiftOf). Shared with SyncWriter, for a synced series whose
 * time changed.
 */
export function movedStarts(
  before: SeriesTimes,
  after: SeriesTimes,
): ((at: OriginalStart) => OriginalStart) | null {
  const fromZone = before.timeZone ?? localTimeZone();
  const toZone = after.timeZone ?? localTimeZone();
  if (
    before.startAt.getTime() === after.startAt.getTime() &&
    before.allDay === after.allDay &&
    before.startDate === after.startDate &&
    fromZone === toZone
  ) {
    return null;
  }
  return shiftOf(before, after, fromZone, toZone);
}

// How a "following" edit moves the original starts of later overrides and cancellations, given
// that it moved the occurrence from `from` to `to`. Between all-day timings: by whole days, from
// one day to another. Otherwise: by the change in local time from `fromZone` (the old series') to
// `toZone` (the new one's), so they land on the new series' occurrences (shiftByLocalTime); a day
// is moved from the start of that day here, and lands as the day it reaches when `to` is all-day.
function shiftOf(
  from: Timing,
  to: Timing,
  fromZone: string,
  toZone: string,
): (at: OriginalStart) => OriginalStart {
  if (from.allDay && to.allDay) {
    const days = daysBetween(from.startDate, to.startDate);
    return (at) => addDaysToDateString(isDayStart(at) ? at : toDateString(at), days);
  }
  const shift = shiftByLocalTime(startTimeOf(from), startTimeOf(to), fromZone, toZone);
  return (at) => {
    const moved = shift(isDayStart(at) ? fromDateString(at) : at);
    return to.allDay ? toDateString(moved) : moved;
  };
}

// the time a timing starts at here: an all-day one at the start of its first day (its stored `startAt`
// is that day's midnight in the zone it was written in), a timed one at `startAt`
function startTimeOf(timing: Timing): Date {
  return timing.allDay ? fromDateString(timing.startDate) : timing.startAt;
}

// an event's zone must be an IANA name: FullCalendar expands a series in it (DTSTART;TZID=…)
function checkTimeZone(value: string): string {
  if (!isTimeZone(value)) throw new InvalidInputError(`Not an IANA time zone: ${value}`);
  return value;
}

/**
 * Deletes the changed occurrence of `seriesId` at `at` (its own row), if it has one. A link names
 * an occurrence by its series and start, but one can name the row itself (left by an older
 * database, or a note that could not move to a start another note held): it is moved to the series
 * and start first, or cleared where that is taken. Deleting the row under it would null the link's
 * event alone, which the link's CHECK refuses, failing the whole write. Returns the rows deleted
 * and the links changed.
 */
function deleteOverrideAt(
  tx: Db,
  seriesId: EventId,
  at: OriginalStart,
): { ids: EventId[]; links: LinkChanges } {
  const ids = tx
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.seriesId, seriesId), eq(events.originalStartAt, at)))
    .all()
    .map((row) => row.id);
  const links = noLinkChanges();
  for (const id of ids) {
    addLinkChanges(
      links,
      moveRefs(tx, { eventId: id, originalStart: at }, { eventId: seriesId, originalStart: at }),
    );
  }
  addLinkChanges(links, clearRefs(tx, ids));
  if (ids.length > 0) tx.delete(events).where(inArray(events.id, ids)).run();
  return { ids, links };
}

// `at` without its milliseconds; throws InvalidInputError for a time outside the years 0000-9999
function wholeSecond(at: Date): Date {
  const time = at.getTime();
  const year = at.getUTCFullYear();
  if (Number.isNaN(time) || year < 0 || year > 9999) {
    throw new InvalidInputError('Not a time an event can have');
  }
  return time % 1000 === 0 ? at : new Date(time - (((time % 1000) + 1000) % 1000));
}

/**
 * An event's timing, as it is read (written with timingColumns). A timed event keeps its instants
 * and has no dates. An all-day event takes the dates given, or else the local days its instants
 * fall on, and is those dates alone: its instants are the starts of those days here (allDayTimes),
 * never stored (see shared/dates.ts).
 */
export function timing(input: {
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  startDate?: DateString;
  endDate?: DateString;
}): Timing {
  if (!input.allDay) {
    // Whole seconds, in the years an original start is written in (`2026-06-16T14:30:00.000Z`,
    // four digits): a series' occurrences are found by their starts to the second (RFC 5545 has
    // none finer), so one starting at 09:00:00.123 was drawn but none of its meetings could be
    // changed, cancelled or linked; and a year past 9999 failed the column's CHECK as a raw error.
    const startAt = wholeSecond(input.startAt);
    const endAt = wholeSecond(input.endAt);
    if (endAt.getTime() < startAt.getTime()) {
      throw new InvalidInputError('endAt must not be before startAt');
    }
    return {
      startAt,
      endAt,
      allDay: false,
      startDate: null,
      endDate: null,
    };
  }

  const derived = datesSpanning(input.startAt, input.endAt);
  const startDate = input.startDate ?? derived.startDate;
  const endDate = input.endDate ?? derived.endDate;
  for (const value of [startDate, endDate]) {
    if (!isDateString(value)) throw new InvalidInputError(`Not a date: ${value}`);
  }
  // the end is exclusive, so an all-day event lasts at least one day
  if (endDate <= startDate) throw new InvalidInputError('endDate must be after startDate');
  return { ...allDayTimes(startDate, endDate), allDay: true, startDate, endDate };
}
