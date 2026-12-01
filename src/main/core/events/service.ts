import { CalendarId, EventId, NoteId, TaskId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, not, or, sql } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { RunResult } from 'better-sqlite3';
import { ExternalReadOnlyError, InvalidInputError, NotFoundError } from '../shared/errors';
import { Event, EventInstance, LinkState, type OverridableField } from '@common/types';
import { CreateEventOptions, OccurrenceRef, OccurrenceScope, UpdateEventOptions } from './types';
import {
  addDaysToDate,
  checkRule,
  daysBetween,
  hasOccurrenceBefore,
  isOccurrence,
  ruleContinuingFrom,
  ruleEndingBefore,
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
  allDayDates,
  fromDateString,
  isDateString,
  isTimeZone,
  localTimeZone,
  toDateString,
} from '../shared/dates';
import { ChangeListener, ChangeListeners } from '../shared/changes';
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

type EventRow = typeof events.$inferSelect;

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
   * One event to draw on its own (`events.get`): the event with its calendar's colour beside its
   * own, as one event is shown in places that hold no calendars (a note's strip). The other reads
   * leave it out: a list is drawn with its calendars, and a change event carries the row.
   */
  getWithCalendarColor(id: EventId): Event {
    return this.withCalendarColor(this.getById(id));
  }

  /**
   * The instance a ref names, to show it (`events.getInstance`): an override when it has one,
   * else the series at the occurrence's slot, or a one-off as it is now, with its calendar's colour
   * as `getWithCalendarColor` reads it, and whether it is cancelled (`instanceOf`). A series
   * without a start is the series at its own start. Throws NotFoundError for no such event.
   */
  getInstance(ref: EventRefInput): EventInstance {
    const instance = instanceOf(this.db, ref);
    return { ...instance, event: this.withCalendarColor(instance.event) };
  }

  private withCalendarColor(event: Event): Event {
    const calendar = this.db
      .select({ color: calendars.color })
      .from(calendars)
      .where(eq(calendars.id, event.calendarId))
      .get();
    return { ...event, calendarColor: calendar?.color ?? null };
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
      ...newTiming,
      timeZone: options.timeZone !== undefined ? checkTimeZone(options.timeZone) : localTimeZone(),
      location: options.location ?? null,
      recurrenceRule:
        options.recurrenceRule !== undefined ? checkRule(options.recurrenceRule) : null,
      // a one-off is named by the start it is made with (EventRef); a series' occurrences by its rule
      originalStartAt: options.recurrenceRule !== undefined ? null : newTiming.startAt,
      ...(options.status && { status: options.status }),
      ...(options.kind && { kind: options.kind }),
      meetingUrl: options.meetingUrl ?? null,
      color: options.color ?? null,
    };

    const insertedEvent = this.db.insert(events).values(newEvent).returning().get();
    const event: Event = { ...insertedEvent, exdates: [], external: null };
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
   * A local series that goes on repeating takes its overrides along (followOverrides): each gets the
   * fields given that it didn't override, and when the series' start, time or zone changes, its
   * overrides, cancellations and note and task links shift with its occurrences (shiftOf), so each
   * stays on the occurrence it was for. An override's own changes are kept, its own time among them.
   *
   * On a local override, what it overrides of its series is recorded again (overriddenAfter): a
   * field given a value other than the series' is overridden, one given the series' value follows
   * the series again.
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
      ...newTiming,
      ...(gainsRule && { originalStartAt: null }),
      ...(losesRule && { originalStartAt: newTiming?.startAt ?? existing.startAt }),
    };
    // a local override records again what it overrides of its series
    const set =
      existing.seriesId !== null && existing.overriddenFields != null
        ? {
            ...changed,
            overriddenFields: overriddenAfter(
              existing.overriddenFields,
              givenFields(updates),
              { ...existing, ...changed },
              this.getById(existing.seriesId),
            ),
          }
        : changed;
    // a series that goes on repeating takes its overrides along
    const follows = existing.recurrenceRule !== null && !losesRule;

    const { updatedEvent, removed, followedIds } = this.db.transaction((tx) => {
      const row = tx.update(events).set(set).where(eq(events.id, id)).returning().get();
      if (!row) {
        return { updatedEvent: row, removed: noOccurrencesRemoved(), followedIds: [] };
      }
      if (follows) {
        const shift = movedStarts(existing, row);
        // its cancellations and links, then its overrides, shifted with its occurrences
        const links = shift ? shiftOccurrences(tx, id, shift) : noLinkChanges();
        const followedIds = followOverrides(
          tx,
          tx.select().from(events).where(eq(events.seriesId, id)).all(),
          row,
          givenFields(updates),
          shift,
        );
        return {
          updatedEvent: row,
          removed: { ...noOccurrencesRemoved(), links },
          followedIds,
        };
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
      const ownRow = tx
        .delete(events)
        .where(and(eq(events.seriesId, id), eq(events.originalStartAt, first)))
        .returning({ id: events.id })
        .all()
        .map((deleted) => deleted.id);
      // its other occurrences, and their links
      const removed = removeOccurrences(tx, id, (at) => at.getTime() !== first.getTime());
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
   * `ref` names the occurrence by its series and the start it has in the series: an expanded
   * occurrence's start, or an override's originalStartAt (see OccurrenceRef). `updates` are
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
        const deletedIds = tx
          .delete(events)
          .where(and(eq(events.seriesId, series.id), eq(events.originalStartAt, at)))
          .returning({ id: events.id })
          .all()
          .map((row) => row.id);
        const links = clearRef(tx, { eventId: series.id, originalStart: at });
        return { ...noOccurrencesRemoved(), deletedIds, links };
      }
      tx.update(events).set({ recurrenceRule: endingRule }).where(eq(events.id, series.id)).run();
      const removed = removeOccurrences(tx, series.id, (start) => start >= at);
      tx.delete(eventExceptions)
        .where(
          and(eq(eventExceptions.seriesId, series.id), gte(eventExceptions.originalStartAt, at)),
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
   *    `originalStartAt` tying it to its slot and no rule. It records what the updates changed of
   *    the series (overriddenAfter), and follows the series for the rest.
   * 5. Send `created` for the row, then `updated` for the series: its exdates now include `at`,
   *    since they are worked out from its overrides, so FullCalendar draws the row instead of
   *    the series' occurrence there.
   */
  private updateThisOccurrence(series: Event, at: Date, updates: UpdateEventOptions): Event {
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
      ...slot,
      ...newTiming,
      recurrenceRule: null,
      seriesId: series.id,
      originalStartAt: at,
    };
    const inserted = this.db
      .insert(events)
      .values({
        ...values,
        overriddenFields: overriddenAfter([], givenFields(updates), values, series),
      })
      .returning()
      .get();
    const event: Event = { ...inserted, exdates: [], external: null };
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
   * 8. Otherwise the overrides, the cancellations and the note and task links from `at` on
   *    move to the series starting at `at`, their starts shifted (step 5 above, shiftRefs for the
   *    links). The overrides follow that series as for an "All events" edit (followOverrides):
   *    the updates' fields they didn't override, its calendar, and its timing at their shifted
   *    starts unless they moved. At the first occurrence that series is the old one, and they
   *    shift in place.
   *
   * Last, after the commit:
   *
   * 9. Send `updated` for the old series and `created` for the new one (or `updated` for the
   *    series updated in place), `updated` for each row moved, `deleted` for the rows removed, and
   *    `links_changed` for the links moved or cleared. Return the series that starts at `at`.
   */
  private updateFollowingOccurrences(series: Event, at: Date, updates: UpdateEventOptions): Event {
    // its first occurrence, which is not startAt when the rule skips that day
    const atFirst = !hasOccurrenceBefore(series.recurrenceRule!, series, at);
    const slot = slotOf(series, at);
    const { rest, timing: newTiming } = splitUpdates(slot, updates);
    const start = { ...slot, ...newTiming };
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
        starting = tx
          .update(events)
          .set({ ...rest, ...start, recurrenceRule: rule, originalStartAt: oneOffStart })
          .where(eq(events.id, series.id))
          .returning()
          .get()!;
      } else {
        tx.update(events).set({ recurrenceRule: endingRule }).where(eq(events.id, series.id)).run();
        starting = tx
          .insert(events)
          .values({
            ...copiedFields(series),
            ...rest,
            ...start,
            recurrenceRule: rule,
            originalStartAt: oneOffStart,
          })
          .returning()
          .get();
        createdId = starting.id;
      }
      const startingId = starting.id;

      if (rule === null) {
        // the one-off is the occurrence at `at`, which its links name, and that override goes
        const links = moveRefs(
          tx,
          { eventId: series.id, originalStart: at },
          { eventId: startingId, originalStart: at },
        );
        const ownRow = tx
          .delete(events)
          .where(and(eq(events.seriesId, series.id), eq(events.originalStartAt, at)))
          .returning({ id: events.id })
          .all()
          .map((row) => row.id);
        const removed = removeOccurrences(tx, series.id, (start) => start > at);
        tx.delete(eventExceptions)
          .where(
            and(eq(eventExceptions.seriesId, series.id), gte(eventExceptions.originalStartAt, at)),
          )
          .run();
        addLinkChanges(removed.links, links);
        removed.deletedIds.unshift(...ownRow);
        return { startingId, createdId, movedIds: [], removed };
      }

      const laterRows = tx
        .select()
        .from(events)
        .where(and(eq(events.seriesId, series.id), gte(events.originalStartAt, at)))
        .all();
      const laterCancelled = tx
        .delete(eventExceptions)
        .where(
          and(eq(eventExceptions.seriesId, series.id), gte(eventExceptions.originalStartAt, at)),
        )
        .returning()
        .all();
      // the links to the occurrences from `at` on go with them, shifted as the rows are
      const links = shiftRefs(
        tx,
        series.id,
        startingId,
        linkedStarts(tx, series.id, (start) => start >= at),
        shift,
      );
      // the rows go to the series from `at`, and follow it as for an "All events" edit
      followOverrides(tx, laterRows, starting, givenFields(updates), shift, {
        seriesId: startingId,
      });
      if (laterCancelled.length > 0) {
        tx.insert(eventExceptions)
          .values(
            laterCancelled.map((row) => ({
              seriesId: startingId,
              originalStartAt: shift(row.originalStartAt),
            })),
          )
          .onConflictDoNothing()
          .run();
      }
      return {
        startingId,
        createdId,
        movedIds: laterRows.map((row) => row.id),
        removed: { ...noOccurrencesRemoved(), links },
      };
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
   *    rule makes (isOccurrence), nor one that has an override or was cancelled. Those two
   *    are accepted even when the rule no longer makes them, after it was edited, so a row the
   *    calendar still draws can always be edited or deleted.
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
      throw new InvalidInputError(`Not an occurrence of ${series.id}: ${at.toISOString()}`);
    }
    return series;
  }

  // the id of the series' override for the slot starting at `at`, if it has one
  private occurrenceRowAt(seriesId: EventId, at: Date): EventId | undefined {
    return this.db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.seriesId, seriesId), eq(events.originalStartAt, at)))
      .get()?.id;
  }

  // whether the series' occurrence starting at `at` was cancelled (has an event_exceptions row)
  private isCancelled(seriesId: EventId, at: Date): boolean {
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
   * Recurring rows are returned un-expanded (their stored startAt/endAt is just the series' anchor
   * occurrence, not every instance) and filtered loosely: a series can't produce an occurrence
   * before its own anchor start, but whether it's *still* recurring by `start` depends on
   * evaluating the rule's UNTIL/COUNT, which is left to FullCalendar's RRULE expansion rather than
   * reimplemented here. A long-ended series can be over-fetched harmlessly: it expands to zero
   * instances in range.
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
      .orderBy(asc(events.startAt), asc(events.id))
      .all();
    return this.withDetails(rows.map((row) => row.event));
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

  private withDetails(rows: EventRow[]): Event[] {
    return withEventDetails(this.db, rows);
  }
}

// An event row as the read model: `external`, `exdates` and `overrideStarts`, each in one batched
// lookup. Shared with services that write an event column of their own, such as FavoritesService.
// Synchronous, so it also runs inside a transaction (`db` can be one).
export function withEventDetails(
  db: BaseSQLiteDatabase<'sync', RunResult>,
  rows: EventRow[],
): Event[] {
  const { exdates, overrideStarts } = exdatesOf(
    db,
    rows.filter((row) => row.recurrenceRule !== null).map((row) => row.id),
  );
  const withExternal = withExternalRefs(db, rows);
  return withExternal.map((row) => ({
    ...row,
    exdates: exdates.get(row.id) ?? [],
    overrideStarts: overrideStarts.get(row.id) ?? [],
  }));
}

/**
 * What each series no longer has, as FullCalendar's exdate: its cancelled occurrences, and the
 * original starts of its overrides (moved or edited, removed or not), in time order. And apart,
 * `overrideStarts`: the original starts of its overrides still on the calendar (not removed by
 * sync), occurrences it still has though they are drawn from their own rows.
 */
function exdatesOf(
  db: BaseSQLiteDatabase<'sync', RunResult>,
  seriesIds: EventId[],
): { exdates: Map<EventId, Date[]>; overrideStarts: Map<EventId, Date[]> } {
  const exdates = new Map<EventId, Date[]>();
  const overrideStarts = new Map<EventId, Date[]>();
  if (seriesIds.length === 0) return { exdates, overrideStarts };
  const add = (to: Map<EventId, Date[]>, seriesId: EventId, at: Date) =>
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
    .where(and(inArray(events.seriesId, seriesIds), isNotNull(events.originalStartAt)))
    .all();

  for (const row of cancelled) add(exdates, row.seriesId, row.originalStartAt);
  for (const row of occurrences) {
    add(exdates, row.seriesId!, row.originalStartAt!);
    if (!row.removed) add(overrideStarts, row.seriesId!, row.originalStartAt!);
  }
  // the lists arrive one after the other, so each series' dates are put in time order
  for (const dates of [...exdates.values(), ...overrideStarts.values()]) {
    dates.sort((a, b) => a.getTime() - b.getTime());
  }
  return { exdates, overrideStarts };
}

/** the range filter of listForCalendar */
function inRange(start: Date, end: Date) {
  return or(
    // non-recurring: exact interval-overlap test
    and(isNull(events.recurrenceRule), lte(events.startAt, end), gte(events.endAt, start)),
    // recurring: loose pre-filter, see listForCalendar
    and(isNotNull(events.recurrenceRule), lte(events.startAt, end)),
  );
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
  tx: BaseSQLiteDatabase<'sync', RunResult>,
  seriesId: EventId,
  which: (start: Date) => boolean = () => true,
): RemovedOccurrences {
  const rowIds = tx
    .select({ id: events.id, originalStartAt: events.originalStartAt })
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

type Timing = Pick<Event, 'startAt' | 'endAt' | 'allDay' | 'startDate' | 'endDate'>;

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

// The timing a series' occurrence at `at` has before any edit, which an occurrence edit starts
// from. Timed: the series' length from `at`. All-day: `at`'s date, for as many days as the series
// lasts, with its instants the starts of those days.
export function slotOf(series: Timing, at: Date): Timing {
  if (series.allDay && series.startDate && series.endDate) {
    const startDate = toDateString(at);
    const endDate = addDaysToDate(startDate, daysBetween(series.startDate, series.endDate));
    return {
      startAt: fromDateString(startDate),
      endAt: fromDateString(endDate),
      allDay: true,
      startDate,
      endDate,
    };
  }
  const length = series.endAt.getTime() - series.startAt.getTime();
  return {
    startAt: at,
    endAt: new Date(at.getTime() + length),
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

// What an override can change of its series, in the order they are recorded (OverridableField)
const OVERRIDABLE_FIELDS: readonly OverridableField[] = [
  'title',
  'description',
  'timeZone',
  'location',
  'status',
  'response',
  'kind',
  'meetingUrl',
  'color',
  'start',
  'length',
];

type TimingField = Extract<OverridableField, 'start' | 'length'>;

// the overridable fields but timing, which an override takes from its series as they are
const FOLLOWED_COLUMNS = OVERRIDABLE_FIELDS.filter(
  (field): field is Exclude<OverridableField, TimingField> =>
    field !== 'start' && field !== 'length',
);

type GivenField = OverridableField | 'calendarId';

// what an update writes, as fields an override can follow: its timing columns as `start` and
// `length`, its calendar, and its other fields but the rule, which an override doesn't have
function givenFields(updates: UpdateEventOptions): Set<GivenField> {
  const given = new Set<GivenField>();
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined || key === 'recurrenceRule') continue;
    if (['startAt', 'endAt', 'allDay', 'startDate', 'endDate'].includes(key)) {
      given.add('start');
      given.add('length');
    } else given.add(key as GivenField);
  }
  return given;
}

type OverrideValues = Pick<EventRow, (typeof FOLLOWED_COLUMNS)[number]> &
  Timing & { originalStartAt: Date | null };

// whether an override's field differs from its series': its start from the start of the series'
// slot at its original start, its length from the series' (in days, all-day), and both when one is
// all-day and the other isn't; a missing description from an empty one alike
function differs(field: OverridableField, row: OverrideValues, series: Event): boolean {
  if (field === 'start' || field === 'length') {
    if (row.allDay !== series.allDay) return true;
    if (field === 'length') return lengthOf(row) !== lengthOf(series);
    const slot = slotOf(series, row.originalStartAt!);
    return row.allDay
      ? row.startDate !== slot.startDate
      : row.startAt.getTime() !== slot.startAt.getTime();
  }
  if (field === 'description') return (row.description ?? '') !== (series.description ?? '');
  return (row[field] ?? null) !== (series[field] ?? null);
}

// how long an event lasts: in days when all-day, else in milliseconds
function lengthOf(timing: Timing): number {
  return timing.allDay && timing.startDate && timing.endDate
    ? daysBetween(timing.startDate, timing.endDate)
    : timing.endAt.getTime() - timing.startAt.getTime();
}

/**
 * The timing an override takes from its series (`series`, as written) at its original start
 * `start`: the start of the series' slot there unless it moved its own start, and the series'
 * length unless it changed its own. Null when it keeps its own timing: both changed, or one of the
 * two is all-day and the other isn't.
 */
function followedTiming(
  row: EventRow,
  series: Timing,
  start: Date,
  overridden: readonly OverridableField[],
): Timing | null {
  const ownStart = overridden.includes('start');
  const ownLength = overridden.includes('length');
  if (!ownStart && !ownLength) return slotOf(series, start);
  if ((ownStart && ownLength) || row.allDay !== series.allDay) return null;
  if (row.allDay && row.startDate && row.endDate) {
    const startDate = ownStart ? row.startDate : slotOf(series, start).startDate!;
    const endDate = addDaysToDate(startDate, lengthOf(ownLength ? row : series));
    return {
      startAt: fromDateString(startDate),
      endAt: fromDateString(endDate),
      allDay: true,
      startDate,
      endDate,
    };
  }
  const startAt = ownStart ? row.startAt : slotOf(series, start).startAt;
  return {
    startAt,
    endAt: new Date(startAt.getTime() + lengthOf(ownLength ? row : series)),
    allDay: false,
    startDate: null,
    endDate: null,
  };
}

/**
 * What an override overrides of its series once a "This event" write is applied (`row`, as it
 * will be stored): a field the write gives is overridden when its value differs from the series',
 * and follows the series again when it is the series'; a field it doesn't give stays as it was
 * (`previous`).
 */
function overriddenAfter(
  previous: OverridableField[],
  given: Set<GivenField>,
  row: OverrideValues,
  series: Event,
): OverridableField[] {
  return OVERRIDABLE_FIELDS.filter((field) =>
    given.has(field) ? differs(field, row, series) : previous.includes(field),
  );
}

/**
 * Takes overrides along with their series' change (`series`, as written): each gets the fields
 * `given` that it didn't override (overriddenFields; a row with none, which only sync makes, keeps
 * all of them), and the series' calendar. When `shift` moves the series' occurrences, its original
 * start moves with them; and when the series' timing or zone was given, it takes the series' start
 * at that start unless it moved its own, and the series' length unless it changed its own
 * (followedTiming). `also` is written to every row (a split's new series). Returns the overrides
 * it wrote.
 */
function followOverrides(
  tx: BaseSQLiteDatabase<'sync', RunResult>,
  rows: EventRow[],
  series: EventRow,
  given: Set<GivenField>,
  shift: ((at: Date) => Date) | null,
  also: Partial<EventRow> = {},
): EventId[] {
  const retimed = given.has('start') || given.has('timeZone');
  const written: EventId[] = [];
  for (const row of rows) {
    const overridden = row.overriddenFields ?? OVERRIDABLE_FIELDS;
    const start = shift ? shift(row.originalStartAt!) : row.originalStartAt!;
    const set: Partial<EventRow> = { ...also };
    for (const field of FOLLOWED_COLUMNS) {
      if (given.has(field) && !overridden.includes(field))
        Object.assign(set, { [field]: series[field] });
    }
    if (given.has('calendarId')) set.calendarId = series.calendarId;
    if (shift) set.originalStartAt = start;
    const timing = retimed ? followedTiming(row, series, start, overridden) : null;
    if (timing) Object.assign(set, timing);
    if (Object.keys(set).length === 0) continue;
    tx.update(events).set(set).where(eq(events.id, row.id)).run();
    written.push(row.id);
  }
  return written;
}

/**
 * How a series' change moves its occurrences, from the series as it was (`before`) to as it is
 * now (`after`), or null when its start, all-day dates and zone are as they were: its occurrences
 * move as its start did, in local time (shiftOf).
 */
function movedStarts(before: Event, after: EventRow): ((at: Date) => Date) | null {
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

/**
 * Shifts what names a series' occurrences by their original starts, but its overrides
 * (followOverrides): its cancellations, and the note and task links to its occurrences (shiftRefs,
 * in the order that never lands a link on a start another still holds). For an "All events" edit
 * that moves the series. Returns the notes and tasks it moved.
 */
function shiftOccurrences(
  tx: BaseSQLiteDatabase<'sync', RunResult>,
  seriesId: EventId,
  shift: (at: Date) => Date,
): LinkChanges {
  const cancelled = tx
    .delete(eventExceptions)
    .where(eq(eventExceptions.seriesId, seriesId))
    .returning()
    .all();
  if (cancelled.length > 0) {
    tx.insert(eventExceptions)
      .values(cancelled.map((row) => ({ seriesId, originalStartAt: shift(row.originalStartAt) })))
      .onConflictDoNothing()
      .run();
  }
  return shiftRefs(tx, seriesId, seriesId, linkedStarts(tx, seriesId), shift);
}

// How a "following" edit moves the starts of later overrides and cancellations, given that
// it moved the occurrence from `from` to `to`. Between all-day timings: by whole days, so a local
// midnight stays one across DST. Otherwise: by the change in local time from `fromZone` (the old
// series') to `toZone` (the new one's), so they land on the new series' occurrences
// (shiftByLocalTime).
function shiftOf(from: Timing, to: Timing, fromZone: string, toZone: string): (at: Date) => Date {
  if (from.allDay && to.allDay && from.startDate && to.startDate) {
    const days = daysBetween(from.startDate, to.startDate);
    return (at) => fromDateString(addDaysToDate(toDateString(at), days));
  }
  return shiftByLocalTime(from.startAt, to.startAt, fromZone, toZone);
}

// an event's zone must be an IANA name: FullCalendar expands a series in it (DTSTART;TZID=…)
function checkTimeZone(value: string): string {
  if (!isTimeZone(value)) throw new InvalidInputError(`Not an IANA time zone: ${value}`);
  return value;
}

/**
 * An event's timing columns. A timed event keeps its instants and has no dates. An all-day event
 * takes the dates given, or else the local days its instants fall on, and its instants become
 * the starts of those days in the system zone (see shared/dates.ts).
 */
export function timing(input: {
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  startDate?: string;
  endDate?: string;
}) {
  if (!input.allDay) {
    if (input.endAt.getTime() < input.startAt.getTime()) {
      throw new InvalidInputError('endAt must not be before startAt');
    }
    return {
      startAt: input.startAt,
      endAt: input.endAt,
      allDay: false,
      startDate: null,
      endDate: null,
    };
  }

  const derived = allDayDates(input.startAt, input.endAt);
  const startDate = input.startDate ?? derived.startDate;
  const endDate = input.endDate ?? derived.endDate;
  for (const value of [startDate, endDate]) {
    if (!isDateString(value)) throw new InvalidInputError(`Not a date: ${value}`);
  }
  // the end is exclusive, so an all-day event lasts at least one day
  if (endDate <= startDate) throw new InvalidInputError('endDate must be after startDate');
  return {
    startAt: fromDateString(startDate),
    endAt: fromDateString(endDate),
    allDay: true,
    startDate,
    endDate,
  };
}
