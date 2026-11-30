import { CalendarId, EventId, NoteId, TaskId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, not, or, SQL } from 'drizzle-orm';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { RunResult } from 'better-sqlite3';
import { ExternalReadOnlyError, InvalidInputError, NotFoundError } from '../shared/errors';
import { Event, LinkState } from '@common/types';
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
  firstMeetingStart,
  hasLinkChanges,
  linkedStarts,
  LinkChanges,
  moveRefs,
  noLinkChanges,
  shiftRefs,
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
// `deleted` carries every row the delete removed: the event, and a series' occurrence rows.
// `events_fetched` names the synced calendars whose older events a read fetched and saved
// (see listForCalendar); SyncWriter indexed them as it saved them. `links_changed` names the notes
// and tasks whose event link a write moved to another event or start, or cleared, to keep it on
// its meeting (docs/calendar/meeting-links.md, "Keeping refs on their meeting"); NoteService and
// TaskService announce their own rows, subscribed in Workspace. It comes after the write's other
// changes.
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
    const event = this.getById(id);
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
      // a one-off is named by the start it is made with (EventRef); a series' meetings by its rule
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
   * - Given a rule, a one-off becomes a series, and its one instance the series' first meeting
   *   (firstMeetingStart). Its links move there from its original start when the two differ (it
   *   moved since it was made), and its `originalStartAt` is cleared: a series' meetings are named
   *   by its rule. An occurrence row can't be given a rule.
   * - Given a null rule, a series becomes its first meeting (firstMeetingStart), a one-off named
   *   by its start, its `originalStartAt`: the links to that meeting move to that start when the
   *   two differ, and that meeting's own row goes, as the event is that meeting now. Its other
   *   meetings go as for a "This and following" delete from the second (removeMeetings): those a
   *   note or task links to are kept as one-offs, the rest of its rows deleted. Its cancellations
   *   go too: a one-off has no other meetings.
   *
   * Sends `deleted`, `created` and `updated` for the rows removed, made and kept, then `updated`
   * for the event, then `links_changed` for the links moved.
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
    const set = {
      ...rest,
      ...newTiming,
      ...(gainsRule && { originalStartAt: null }),
      ...(losesRule && { originalStartAt: newTiming?.startAt ?? existing.startAt }),
    };

    const { updatedEvent, removed } = this.db.transaction((tx) => {
      const row = tx.update(events).set(set).where(eq(events.id, id)).returning().get();
      if (!row) return { updatedEvent: row, removed: noMeetingsRemoved() };
      if (gainsRule) {
        const first = firstMeetingStart(row);
        const was = existing.originalStartAt!;
        const links = moveRefs(
          tx,
          { eventId: id, originalStart: was },
          { eventId: id, originalStart: first },
        );
        return { updatedEvent: row, removed: { ...noMeetingsRemoved(), links } };
      }
      if (!losesRule) return { updatedEvent: row, removed: noMeetingsRemoved() };
      // the event is its first meeting now, whose own row goes
      const first = firstMeetingStart(existing);
      const ownRow = tx
        .delete(events)
        .where(and(eq(events.seriesId, id), eq(events.originalStartAt, first)))
        .returning({ id: events.id })
        .all()
        .map((deleted) => deleted.id);
      // its other meetings, before its cancellations go
      const removed = removeMeetings(tx, existing, (at) => at.getTime() !== first.getTime());
      tx.delete(eventExceptions).where(eq(eventExceptions.seriesId, id)).run();
      // and, once nothing else names the series, its first meeting's links name it by its start
      addLinkChanges(
        removed.links,
        moveRefs(
          tx,
          { eventId: id, originalStart: first },
          { eventId: id, originalStart: row.originalStartAt! },
        ),
      );
      removed.deletedIds.unshift(...ownRow);
      return { updatedEvent: row, removed };
    });
    if (!updatedEvent) throw new NotFoundError(id);
    const [withDetails] = this.withDetails([updatedEvent]);
    this.emitRemoved(removed);
    this.changes.emit({ type: 'updated', event: withDetails });
    this.emitLinks(removed.links);
    return withDetails;
  }

  deleteEvent(id: EventId): void {
    // events have no archivedAt column (unlike notes/tasks/projects) — this
    // is a hard delete
    assertNotSynced(this.db, id);
    // throws NotFoundError when the event does not exist
    const existing = this.getById(id);
    const removed = this.db.transaction((tx) => {
      // a series' meetings that notes and tasks link to are kept as one-offs, and the rest of its
      // rows go with it; its cancelled ones cascade
      const removed =
        existing.recurrenceRule !== null ? removeMeetings(tx, existing) : noMeetingsRemoved();
      // what still links to it goes with it, as the foreign key would (which would leave the start)
      addLinkChanges(removed.links, clearRefs(tx, [id]));
      const [deleted] = tx.delete(events).where(eq(events.id, id)).returning().all();
      if (!deleted) throw new NotFoundError(id);
      return { ...removed, deletedIds: [id, ...removed.deletedIds] };
    });
    this.emitRemoved(removed);
    this.emitLinks(removed.links);
  }

  /**
   * Edits one occurrence of a local series ("This event"), or it and every later one ("This and
   * following"). "All events" is updateEvent on the series' id.
   *
   * `ref` names the occurrence by its series and the start it has in the series: an expanded
   * occurrence's start, or an occurrence row's originalStartAt (see OccurrenceRef). `updates` are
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
   *   instead. Later occurrence rows and cancelled occurrences move to the new series, their starts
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
   *    - `following`: store the ending rule, remove the meetings from the occurrence on
   *      (removeMeetings), keeping as one-offs the ones a note or task links to, and delete the
   *      cancellations from it on, which the shortened rule no longer reaches.
   * 5. Send `deleted`, `created` and `updated` for the rows removed, made and kept as one-offs,
   *    then `updated` for the series, whose exdates or rule changed, then `links_changed`.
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

    const removed = this.db.transaction((tx): RemovedMeetings => {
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
        return { ...noMeetingsRemoved(), deletedIds, links };
      }
      tx.update(events).set({ recurrenceRule: endingRule }).where(eq(events.id, series.id)).run();
      // before the cancellations go: a cancelled meeting is not kept
      const removed = removeMeetings(tx, series, (start) => start >= at);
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
   *    `originalStartAt` tying it to its slot and no rule.
   * 5. Send `created` for the row, then `updated` for the series: its exdates now include `at`,
   *    since they are worked out from its occurrence rows, so FullCalendar draws the row instead of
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
    const inserted = this.db
      .insert(events)
      .values({
        ...copiedFields(series),
        ...rest,
        ...slot,
        ...newTiming,
        recurrenceRule: null,
        seriesId: series.id,
        originalStartAt: at,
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
   * 4. The old series' ending rule, when split (ruleEndingBefore). This and step 3 refuse a rule
   *    that cannot be split.
   * 5. How later occurrences move (shiftOf): as the occurrence moved from its slot to its new
   *    start, in local time, so they land on the new series' occurrences across a DST change.
   *
   * Then, in one transaction:
   *
   * 6. At the first occurrence, update the series with the updates, the new timing and the rule.
   *    Otherwise, store the series' ending rule, and insert the new series: the old one's fields
   *    (copiedFields), the updates, the new timing and the rule.
   * 7. If the part from `at` is a one-off, it is the meeting at `at`: the links to that meeting
   *    move to it, and that meeting's row goes. The later meetings go as for a "This and following"
   *    delete (removeMeetings, keeping as one-offs the ones a note or task links to), and their
   *    cancellations are dropped: a one-off has no other occurrences.
   * 8. Otherwise the occurrence rows, the cancellations and the note and task links from `at` on
   *    move to the series starting at `at`, their starts shifted (step 5, shiftRefs for the
   *    links), and the rows to the updates' calendar if they name one. At the first occurrence
   *    that series is the old one, and they shift in place.
   *
   * Last, after the commit:
   *
   * 9. Send `updated` for the old series and `created` for the new one (or `updated` for the
   *    series updated in place), `updated` for each row moved or kept, `created` for each one-off
   *    made, `deleted` for the rows removed, and `links_changed` for the links moved. Return the
   *    series that starts at `at`.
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
    // a part that no longer repeats is a one-off named by the meeting it was, at `at`
    const oneOffStart = rule === null ? at : null;

    const { startingId, createdId, movedIds, removed } = this.db.transaction((tx) => {
      let startingId = series.id;
      let createdId: EventId | null = null;
      if (atFirst) {
        tx.update(events)
          .set({ ...rest, ...start, recurrenceRule: rule, originalStartAt: oneOffStart })
          .where(eq(events.id, series.id))
          .run();
      } else {
        tx.update(events).set({ recurrenceRule: endingRule }).where(eq(events.id, series.id)).run();
        startingId = createdId = tx
          .insert(events)
          .values({
            ...copiedFields(series),
            ...rest,
            ...start,
            recurrenceRule: rule,
            originalStartAt: oneOffStart,
          })
          .returning({ id: events.id })
          .get().id;
      }

      if (rule === null) {
        // the one-off is the meeting at `at`, which its links name, and that meeting's row goes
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
        // before the cancellations go: a cancelled meeting is not kept
        const removed = removeMeetings(tx, series, (start) => start > at);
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
        .select({ id: events.id, originalStartAt: events.originalStartAt })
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
      // the links to the meetings from `at` on go with them, shifted as the rows are
      const links = shiftRefs(
        tx,
        series.id,
        startingId,
        linkedStarts(tx, series.id, (start) => start >= at),
        shift,
      );
      for (const row of laterRows) {
        tx.update(events)
          .set({
            seriesId: startingId,
            originalStartAt: shift(row.originalStartAt!),
            ...(updates.calendarId !== undefined && { calendarId: updates.calendarId }),
          })
          .where(eq(events.id, row.id))
          .run();
      }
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
        removed: { ...noMeetingsRemoved(), links },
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

  // sends what removeMeetings did to the events: `deleted` for the rows removed, `updated` for the
  // rows kept as one-offs, `created` for the one-offs made
  private emitRemoved({ deletedIds, keptIds, createdIds }: RemovedMeetings): void {
    if (deletedIds.length > 0) this.changes.emit({ type: 'deleted', eventIds: deletedIds });
    this.emitUpdated(keptIds);
    for (const event of createdIds.length > 0 ? this.getByIds(createdIds) : []) {
      this.changes.emit({ type: 'created', event });
    }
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
   *    rule makes (isOccurrence), nor one that has an occurrence row or was cancelled. Those two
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

  // the id of the series' occurrence row for the slot starting at `at`, if it has one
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

// An event row as the read model: `external` and `exdates`, each in one batched lookup. Shared with
// services that write an event column of their own, such as FavoritesService. Synchronous, so it
// also runs inside a transaction (`db` can be one).
export function withEventDetails(
  db: BaseSQLiteDatabase<'sync', RunResult>,
  rows: EventRow[],
): Event[] {
  const exdates = exdatesOf(
    db,
    rows.filter((row) => row.recurrenceRule !== null).map((row) => row.id),
  );
  const withExternal = withExternalRefs(db, rows);
  return withExternal.map((row) => ({ ...row, exdates: exdates.get(row.id) ?? [] }));
}

/**
 * What each series no longer has, as FullCalendar's exdate: its cancelled occurrences, and the
 * original starts of its occurrence rows (moved or edited, removed or not), in time order.
 */
function exdatesOf(
  db: BaseSQLiteDatabase<'sync', RunResult>,
  seriesIds: EventId[],
): Map<EventId, Date[]> {
  const exdates = new Map<EventId, Date[]>();
  if (seriesIds.length === 0) return exdates;
  const add = (seriesId: EventId, at: Date) =>
    exdates.set(seriesId, [...(exdates.get(seriesId) ?? []), at]);

  // the cancelled occurrences
  const cancelled = db
    .select()
    .from(eventExceptions)
    .where(inArray(eventExceptions.seriesId, seriesIds))
    .all();
  // the moved or edited occurrences, by the start each replaces
  const occurrences = db
    .select({ seriesId: events.seriesId, originalStartAt: events.originalStartAt })
    .from(events)
    .where(and(inArray(events.seriesId, seriesIds), isNotNull(events.originalStartAt)))
    .all();

  for (const row of cancelled) add(row.seriesId, row.originalStartAt);
  for (const row of occurrences) add(row.seriesId!, row.originalStartAt!);
  // the two lists arrive one after the other, so each series' dates are put in time order
  for (const dates of exdates.values()) dates.sort((a, b) => a.getTime() - b.getTime());
  return exdates;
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

/**
 * Removes the occurrence rows `where` matches, of a series that is going in full or from a start
 * on. A meeting a note or task links to (by its series and original start, an EventRef) stays, as
 * a one-off with no series: what `events.seriesId` being set null when its series goes intends.
 * Synchronous, for a transaction.
 *
 * 1. Find the occurrence rows `where` matches (only rows with a series).
 * 2. Find which of those meetings a note or a task links to.
 * 3. Clear `seriesId` on those, so they stand alone, keeping `originalStartAt`, which now names the
 *    one-off, and move their links from the series to the row (moveRefs). Delete the rest.
 *
 * Returns both lists of ids, for the caller to send `deleted` and `updated` once it commits.
 */
function removeOccurrenceRows(
  tx: BaseSQLiteDatabase<'sync', RunResult>,
  where: SQL | undefined,
): { deletedIds: EventId[]; keptIds: EventId[]; links: LinkChanges } {
  const links = noLinkChanges();
  const rows = tx
    .select({ id: events.id, seriesId: events.seriesId, originalStartAt: events.originalStartAt })
    .from(events)
    .where(and(isNotNull(events.seriesId), where))
    .all();
  if (rows.length === 0) return { deletedIds: [], keptIds: [], links };
  const seriesIds = [...new Set(rows.map((row) => row.seriesId!))];
  const linked = new Set<string>(
    [notes, tasks].flatMap((table) =>
      tx
        .select({ eventId: table.linkedEventId, start: table.linkedEventOriginalStart })
        .from(table)
        .where(inArray(table.linkedEventId, seriesIds))
        .all()
        .map((link) => `${link.eventId}@${link.start!.getTime()}`),
    ),
  );
  const isLinked = (row: (typeof rows)[number]) =>
    linked.has(`${row.seriesId}@${row.originalStartAt!.getTime()}`);
  const kept = rows.filter(isLinked);
  const deletedIds = rows.filter((row) => !isLinked(row)).map((row) => row.id);
  for (const row of kept) {
    tx.update(events).set({ seriesId: null }).where(eq(events.id, row.id)).run();
    const start = row.originalStartAt!;
    addLinkChanges(
      links,
      moveRefs(
        tx,
        { eventId: row.seriesId!, originalStart: start },
        { eventId: row.id, originalStart: start },
      ),
    );
  }
  if (deletedIds.length > 0) tx.delete(events).where(inArray(events.id, deletedIds)).run();
  return { deletedIds, keptIds: kept.map((row) => row.id), links };
}

/** What removeMeetings did, for the caller to send once it commits. */
interface RemovedMeetings {
  // occurrence rows deleted
  deletedIds: EventId[];
  // occurrence rows kept as one-offs
  keptIds: EventId[];
  // one-offs made for meetings that had no row
  createdIds: EventId[];
  // the notes and tasks whose links moved or were cleared
  links: LinkChanges;
}

function noMeetingsRemoved(): RemovedMeetings {
  return { deletedIds: [], keptIds: [], createdIds: [], links: noLinkChanges() };
}

/**
 * Removes the meetings of a local series whose original starts `which` takes (all of them when
 * left out), for a write that removes them from it: a "This and following" delete, the whole
 * series deleted, or the series losing its rule. Each meeting a note or task links to is kept as a
 * one-off, its links moved from the series to it with the same start, which names it
 * (docs/calendar/meeting-links.md, "Keeping refs on their meeting"). Synchronous, for the write's
 * transaction, and run before the series' cancellations from those starts go.
 *
 * 1. Its occurrence rows: removeOccurrenceRows, which keeps the linked ones.
 * 2. A linked meeting with no row: a one-off made from the series at that meeting's timing
 *    (meetingAsOneOff), named by its start.
 * 3. A linked meeting that was cancelled is not drawn, so it is not brought back: its links are
 *    cleared, as "This event" delete clears them.
 */
function removeMeetings(
  tx: BaseSQLiteDatabase<'sync', RunResult>,
  series: Event,
  which: (start: Date) => boolean = () => true,
): RemovedMeetings {
  // 1.
  const rows = tx
    .select({ id: events.id, originalStartAt: events.originalStartAt })
    .from(events)
    .where(eq(events.seriesId, series.id))
    .all()
    .filter((row) => which(row.originalStartAt!));
  const { deletedIds, keptIds, links } = removeOccurrenceRows(
    tx,
    inArray(
      events.id,
      rows.map((row) => row.id),
    ),
  );

  // 2. and 3. what still names the series there has no row: the rows' links moved in 1.
  const cancelled = new Set(
    tx
      .select({ at: eventExceptions.originalStartAt })
      .from(eventExceptions)
      .where(eq(eventExceptions.seriesId, series.id))
      .all()
      .map((row) => row.at.getTime()),
  );
  const createdIds: EventId[] = [];
  for (const start of linkedStarts(tx, series.id, which)) {
    const ref = { eventId: series.id, originalStart: start };
    if (cancelled.has(start.getTime())) {
      addLinkChanges(links, clearRef(tx, ref));
      continue;
    }
    const { id } = tx
      .insert(events)
      .values(meetingAsOneOff(series, start))
      .returning({ id: events.id })
      .get();
    createdIds.push(id);
    addLinkChanges(links, moveRefs(tx, ref, { eventId: id, originalStart: start }));
  }
  return { deletedIds, keptIds, createdIds, links };
}

/**
 * A one-off made from a meeting of a series that has no row, to keep it when its series goes: the
 * series' fields (copiedFields) at that meeting's timing (slotOf), named by its start.
 */
export function meetingAsOneOff(series: EventRow, at: Date) {
  return {
    ...copiedFields(series),
    ...slotOf(series, at),
    recurrenceRule: null,
    seriesId: null,
    originalStartAt: at,
  };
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

// What an occurrence row or a series split off takes from its series, besides timing and rule,
// before the edit's updates go over it. Not its id, sync state or links, which belong to the
// series alone.
function copiedFields(series: EventRow) {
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

// How a "following" edit moves the starts of later occurrence rows and cancellations, given that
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
