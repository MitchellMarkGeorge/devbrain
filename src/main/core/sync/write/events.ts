import { CalendarId, EventId, ExternalLinkId, generateId } from '@common/ids';
import { externalEventExceptions, externalLinks } from '@main/db/schema/integrations';
import { eventExceptions, events } from '@main/db/schema/events';
import { and, eq, gt, inArray, isNotNull, isNull, lt, or, sql, SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { AllDayDates, LinkState, SyncEntityType } from '@common/types';
import { ExternalEvent } from '../../integrations/types';
import { eventLinkMetadataSchema } from '../../integrations/schema';
import { datesSpanning, toDateString } from '../../shared/dates';
import { FullPass } from '../types';
import {
  addLinkChanges,
  firstOccurrenceStart,
  isLinked,
  moveRefs,
  noLinkChanges,
} from '../../events/refs';
import { withAllDayDates, type EventRow } from '../../events/model';
import { originalStartOf } from '@common/original-starts';

import { Link, LinkSet, PageWrite, resynced, isNewer, entityId, CHUNK_SIZE } from './page-write';
import { chunks } from '../../shared/collections';
import {
  StoredEvent,
  followRuleDropped,
  followSeriesChange,
  followMovedOverride,
  followSplits,
  linksMoved,
  instanceStart,
} from './event-links';
import { indexEvents, removeFromIndex } from '../../search';
import { jsonList } from '../../shared/db';

// What SyncWriter writes for a calendar's events: upserts of events, series and overrides,
// cancelled occurrences, removals, and the sweep that ends a full pass.

const DAY_MS = 24 * 60 * 60 * 1000;

export type EventFields = ReturnType<typeof eventFields>;

/**
 * Upserts live events by the link-state table, all into one calendar.
 *
 * 1. Look up the links of the events, and of the series of their overrides, in one query.
 * 2. Walk the series first, so an override finds a series that is new in this page. Per event:
 *    no link → insert; synced and unchanged → touch only; otherwise (changed, removed, or
 *    detached: a copy a disconnect kept) → update and mark synced again. Unchanged is the provider's updatedAt not being newer and
 *    the calendar's own answer to the invitation (`response`) being the one stored: Google's
 *    `updated` covers "the main event data", which may leave out an attendee's answer. An
 *    override points at its series' row, if mirrored. A new event's id is made here, so an
 *    override later in the walk can point at it.
 * 3. Insert the new events, then their links, a statement each (per chunk), before the updates:
 *    an updated override may now point at a series that is new in this page.
 * 4. Update the changed and restored events and their links, one row at a time, following a
 *    series' change (followSeriesChange) and an override moved to another series
 *    (followMovedOverride).
 * 5. Every series inserted or restored here adopts what came before it, and a series split in
 *    two moves its later links to the new one (followSplits).
 * 6. Index everything inserted or updated in one batch.
 */
export function upsertEvents(
  write: PageWrite,
  calendarId: CalendarId,
  items: ExternalEvent[],
): void {
  // 1.
  const links = write.findLinks([
    ...items.map((item) => item.externalId),
    ...items.flatMap((item) => item.recurringEventExternalId ?? []),
  ]);
  const stored = storedEvents(
    write,
    items.flatMap((item) => links.get(item.externalId)?.eventId ?? []),
  );
  const arrived = new Map<string, EventId>();
  const newEvents: (EventFields & { id: EventId; createdAt: Date })[] = [];
  const newLinks: Link[] = [];
  const changes: {
    eventId: EventId;
    linkId: ExternalLinkId;
    fields: EventFields;
    link: LinkSet;
    // a copy a disconnect kept, synced again by write write
    reattached: boolean;
  }[] = [];

  // 2.
  for (const item of seriesFirst(items)) {
    const link = links.get(item.externalId);
    const series = item.recurringEventExternalId
      ? links.get(item.recurringEventExternalId)
      : undefined;
    const fields = eventFields(item, calendarId, series?.eventId ?? null);
    const linkFields = {
      ...write.linkFields(item, null),
      metadata: eventLinkMetadataSchema.parse({
        calendarId: item.calendarId,
        recurringEventExternalId: item.recurringEventExternalId,
      }),
    };

    // 2a. never seen: a new event and link; a series may have overrides waiting
    if (!link) {
      const eventId = generateId('event');
      const newLink: Link = {
        ...linkFields,
        ...write.newLink(),
        id: generateId('externalLink'),
        taskId: null,
        projectId: null,
        eventId,
        removedAt: null,
        settledAt: null,
      };
      newEvents.push({ ...fields, id: eventId, createdAt: item.createdAt });
      newLinks.push(newLink);
      // later overrides in this page resolve their series from the map
      links.set(item.externalId, newLink);
      if (item.recurrenceRule !== null) arrived.set(item.externalId, eventId);
      continue;
    }

    const eventId = entityId(link, 'eventId');
    // 2b. detached: a copy a disconnect kept, listed again now its account is connected again
    // (findLinks). It goes back to syncing, written in 4 as the provider has it: events are
    // only ever detached by a disconnect, and the provider's are read-only
    // 2c. unchanged: the row is not written, so updatedAt stays put; lastSyncedAt moves in finish
    if (
      link.state === LinkState.SYNCED &&
      !isNewer(item, link) &&
      stored.get(eventId)?.response === item.response
    ) {
      write.touched.push(link.id);
      continue;
    }

    // 2d. remote changed, or a cancelled event came back: written in 4
    const linkSet = { ...linkFields, ...resynced() };
    changes.push({
      eventId,
      linkId: link.id,
      fields,
      link: linkSet,
      reattached: link.state === LinkState.DETACHED,
    });
    links.set(item.externalId, { ...link, ...linkSet });
    if (link.state !== LinkState.SYNCED && item.recurrenceRule !== null) {
      arrived.set(item.externalId, eventId);
    }
  }

  // 3. a multi-row insert checks its foreign keys at the end, so an occurrence may come in the
  // same statement as its series
  const inserted: EventRow[] = [];
  for (const chunk of chunks(newEvents, CHUNK_SIZE)) {
    inserted.push(...write.tx.insert(events).values(chunk).returning().all().map(withAllDayDates));
  }
  for (const chunk of chunks(newLinks, CHUNK_SIZE))
    write.tx.insert(externalLinks).values(chunk).run();
  write.inserted += newEvents.length;

  // 4. provider-owned fields are written, then the link is marked synced again, which shows the
  // event on the calendar again. An instance keeps the original start it is named by (instanceStart)
  const updated: EventRow[] = [];
  const cut: EventRow[] = [];
  const moved: [EventId, EventId][] = [];
  // the rows write page writes: a kept series leaves its occurrences among them alone
  const inPage = new Set(changes.map((change) => change.eventId));
  for (const { eventId, linkId, fields, link, reattached } of changes) {
    const was = stored.get(eventId)!;
    if (reattached) dropOwnOccurrences(write, eventId, inPage);
    // a series that no longer repeats keeps its occurrences, from the row as it was
    const former =
      was.recurrenceRule !== null && fields.recurrenceRule === null
        ? write.tx.select().from(events).where(eq(events.id, eventId)).get()
        : undefined;
    const formerSeries = former && withAllDayDates(former);
    const event = withAllDayDates(
      write.tx
        .update(events)
        .set({ ...fields, originalStartAt: instanceStart(fields, was) })
        .where(eq(events.id, eventId))
        .returning()
        .get(),
    );
    // a one-off that became a series: its links go with its instance, now the first occurrence
    if (was.recurrenceRule === null && event.recurrenceRule !== null) {
      const first = firstOccurrenceStart(event);
      linksMoved(
        write,
        moveRefs(
          write.tx,
          { eventId, originalStart: was.originalStartAt! },
          { eventId, originalStart: first },
        ),
      );
    }
    if (formerSeries) followRuleDropped(write, formerSeries, event);
    // a series still repeating whose time or rule changed
    if (was.recurrenceRule !== null && event.recurrenceRule !== null) {
      if (followSeriesChange(write, was, event)) cut.push(event);
    }
    // an override the provider moved to another series
    if (was.seriesId !== null && event.seriesId !== was.seriesId) {
      followMovedOverride(write, was, event);
      if (event.seriesId !== null) moved.push([was.seriesId, event.seriesId]);
    }
    write.tx.update(externalLinks).set(link).where(eq(externalLinks.id, linkId)).run();
    updated.push(event);
  }
  write.updated += changes.length;

  // 5.
  adoptSeries(write, arrived);
  followSplits(
    write,
    inserted.filter((event) => event.recurrenceRule !== null),
    cut,
    moved,
  );
  // 6.
  const written = [...inserted, ...updated];
  indexEvents(write.tx, written);
  if (written.length > 0) write.changed.add(SyncEntityType.EVENT);
}

/**
 * Deletes the overrides among these cancelled ids, and returns the other ids. A provider reports
 * an occurrence the user cancelled as a cancelled instance (`excludeOccurrences`), so an
 * override's id among its cancelled ids means it dropped the override with a change to its series
 * (CalendarEventPage.cancelledIds): Google does when a series' time or rule changes, or a new end
 * cuts the override off. The note and task links to a discarded override name its series and
 * original start, so they are kept: they name that occurrence as the series has it now. Its row
 * goes, linked or not, so it isn't shown in place of the occurrence as cancelled.
 */
export function discardOverrides(write: PageWrite, externalIds: string[]): string[] {
  if (externalIds.length === 0) return [];
  const discarded = new Map<string, EventId>();
  for (const batch of chunks([...new Set(externalIds)], CHUNK_SIZE)) {
    write.tx
      .select({ externalId: externalLinks.externalId, eventId: events.id })
      .from(externalLinks)
      .innerJoin(events, eq(events.id, externalLinks.eventId))
      .where(
        and(
          eq(externalLinks.sourceId, write.sourceId),
          inArray(externalLinks.externalId, batch),
          isNotNull(events.seriesId),
        ),
      )
      .all()
      .forEach((row) => discarded.set(row.externalId, row.eventId));
  }
  if (discarded.size === 0) return externalIds;
  const eventIds = [...discarded.values()];
  for (const batch of chunks(eventIds, CHUNK_SIZE)) {
    // the link cascades with the row
    write.tx.delete(events).where(inArray(events.id, batch)).run();
  }
  removeFromIndex(write.tx, eventIds);
  write.removed += eventIds.length;
  write.changed.add(SyncEntityType.EVENT);
  return externalIds.filter((id) => !discarded.has(id));
}

/**
 * A kept copy that syncs again is the provider's event again, so what the user did to its
 * occurrences while it was theirs goes: the ones they cancelled, and the rows of the ones they
 * changed. A changed occurrence write source has already synced (its page came before its
 * series') stays, as does one write page writes (`written`); one the provider still has and lists
 * later comes in as a new row. The note and
 * task links name the series and a start, not these rows, so they are kept.
 */
function dropOwnOccurrences(write: PageWrite, eventId: EventId, written: Set<EventId>): void {
  write.tx.delete(eventExceptions).where(eq(eventExceptions.seriesId, eventId)).run();
  const own = write.tx
    .select({ id: events.id })
    .from(events)
    .leftJoin(
      externalLinks,
      and(
        eq(externalLinks.eventId, events.id),
        eq(externalLinks.sourceId, write.sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
      ),
    )
    .where(and(eq(events.seriesId, eventId), isNull(externalLinks.id)))
    .all()
    .map((row) => row.id)
    .filter((id) => !written.has(id));
  if (own.length === 0) return;
  // a link a disconnect left on the row cascades with it
  for (const batch of chunks(own, CHUNK_SIZE))
    write.tx.delete(events).where(inArray(events.id, batch)).run();
  removeFromIndex(write.tx, own);
  write.removed += own.length;
}

// the stored state of each of these events, read once before upsertEvents updates them
function storedEvents(write: PageWrite, eventIds: EventId[]): Map<EventId, StoredEvent> {
  const stored = new Map<EventId, StoredEvent>();
  for (const batch of chunks(eventIds, CHUNK_SIZE)) {
    write.tx
      .select({
        id: events.id,
        response: events.response,
        recurrenceRule: events.recurrenceRule,
        originalStartAt: events.originalStartAt,
        seriesId: events.seriesId,
        startAt: events.startAt,
        endAt: events.endAt,
        allDay: events.allDay,
        startDate: events.startDate,
        endDate: events.endDate,
        timeZone: events.timeZone,
      })
      .from(events)
      .where(inArray(events.id, batch))
      .all()
      .map(withAllDayDates)
      .forEach(({ id, ...row }) => stored.set(id, row));
  }
  return stored;
}

/**
 * The series that have just arrived take in what came before them: overrides applied
 * without their series (adopted, as subtasks are), and cancelled occurrences parked for them
 * (moved to event_exceptions). Both are found by the series' external ids, for all of them at
 * once.
 *
 * A row applied without its series was a one-off, so a note or task linked to it named the row
 * and its original start. Once adopted, its occurrence is named by the series and that start
 * (EventRef), and the links move there (moveRefs).
 */
export function adoptSeries(write: PageWrite, arrived: Map<string, EventId>): void {
  if (arrived.size === 0) return;
  for (const batch of chunks([...arrived.keys()], CHUNK_SIZE)) {
    // served by the primary key of external_event_exceptions
    const parked = and(
      eq(externalEventExceptions.sourceId, write.sourceId),
      inArray(externalEventExceptions.seriesExternalId, batch),
    );
    const starts = write.tx
      .select({
        seriesExternalId: externalEventExceptions.seriesExternalId,
        originalStartAt: externalEventExceptions.originalStartAt,
      })
      .from(externalEventExceptions)
      .where(parked)
      .all();
    if (starts.length > 0) {
      write.tx
        .insert(eventExceptions)
        .values(
          starts.map(({ seriesExternalId, originalStartAt }) => ({
            seriesId: arrived.get(seriesExternalId)!,
            originalStartAt,
          })),
        )
        .onConflictDoNothing()
        .run();
      write.tx.delete(externalEventExceptions).where(parked).run();
      write.changed.add(SyncEntityType.EVENT);
    }

    // The overrides: shaped as adoptChildren's statement (see there), with `override`
    // the link of an override applied before its series, and `series` the link of the
    // series it names:
    //
    //   UPDATE events SET series_id = series.event_id
    //   FROM external_links override
    //   JOIN external_links series
    //     ON series.source_id = override.source_id
    //    AND series.external_id = json_extract(override.metadata, '$.recurringEventExternalId')
    //   WHERE override.source_id = :source
    //     AND json_extract(override.metadata, '$.recurringEventExternalId') IN (:arrived…)
    //     AND override.event_id = events.id
    //     AND events.series_id IS NULL
    const override = alias(externalLinks, 'override');
    const seriesLink = alias(externalLinks, 'series');
    // the series the override's link recorded, null for an event that is not an override
    const seriesExternalId = sql`json_extract(${override.metadata}, '$.recurringEventExternalId')`;
    const adopted = write.tx
      .update(events)
      .set({ seriesId: sql`${seriesLink.eventId}` })
      .from(override)
      // the series' link, by the external id the override recorded: unique per source
      .innerJoin(
        seriesLink,
        and(
          eq(seriesLink.sourceId, override.sourceId),
          eq(seriesLink.externalId, seriesExternalId),
        ),
      )
      .where(
        and(
          eq(override.sourceId, write.sourceId),
          // overrides of the series that arrived in this batch, and of no others
          inArray(seriesExternalId, batch),
          // ties the updated row to its own link. Without it every events row pairs with every
          // matching override, and all events outside a series get put into it
          eq(override.eventId, events.id),
          // only those not in their series yet
          isNull(events.seriesId),
        ),
      )
      .returning({
        id: events.id,
        seriesId: events.seriesId,
        originalStartAt: events.originalStartAt,
      })
      .all();
    const links = noLinkChanges();
    for (const row of adopted) {
      const start = row.originalStartAt!;
      addLinkChanges(
        links,
        moveRefs(
          write.tx,
          { eventId: row.id, originalStart: start },
          { eventId: row.seriesId!, originalStart: start },
        ),
      );
    }
    linksMoved(write, links);
    write.updated += adopted.length;
    if (adopted.length > 0) write.changed.add(SyncEntityType.EVENT);
  }
}

/**
 * Records cancelled occurrences against their series: an event_exceptions row when the series
 * is mirrored, else a parked row its arrival (or its syncing again) will take in. Ones already recorded are left as
 * they are, so a page read twice records nothing new.
 */
export function excludeOccurrences(write: PageWrite, items: ExternalEvent[]): void {
  if (items.length === 0) return;
  const seriesLinks = write.findLinks(items.map((item) => item.recurringEventExternalId!));
  for (const item of items) {
    const series = seriesLinks.get(item.recurringEventExternalId!);
    // a kept copy not listed yet since its account was connected again is still the user's own:
    // the occurrence is parked, and taken in when the series syncs again (adoptSeries)
    if (series?.eventId && series.state !== LinkState.DETACHED) {
      const recorded = write.tx
        .insert(eventExceptions)
        .values({ seriesId: series.eventId, originalStartAt: item.originalStartAt! })
        .onConflictDoNothing()
        .run().changes;
      // the series shows one occurrence fewer
      if (recorded > 0) {
        write.updated += 1;
        write.changed.add(SyncEntityType.EVENT);
      }
      continue;
    }
    write.tx
      .insert(externalEventExceptions)
      .values({
        sourceId: write.sourceId,
        calendarId: item.calendarId,
        seriesExternalId: item.recurringEventExternalId!,
        originalStartAt: item.originalStartAt!,
      })
      .onConflictDoNothing()
      .run();
  }
}

/**
 * Takes the events behind these ids out of scope, with the modified occurrences of any series
 * among them.
 */
export function removeEvents(write: PageWrite, externalIds: string[]): void {
  if (externalIds.length === 0) return;
  const ids = [...new Set(externalIds)];
  // only synced links: a removed event is already out of scope
  const links = write.tx
    .select({ id: externalLinks.id, eventId: externalLinks.eventId })
    .from(externalLinks)
    .where(
      and(
        eq(externalLinks.sourceId, write.sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
        isNotNull(externalLinks.eventId),
        or(
          inArray(externalLinks.externalId, ids),
          // the overrides of a cancelled series go with it
          inArray(sql`json_extract(${externalLinks.metadata}, '$.recurringEventExternalId')`, ids),
        ),
      ),
    )
    .all();
  removeEventLinks(write, links);
  // nothing parked for a cancelled series will be wanted
  write.tx
    .delete(externalEventExceptions)
    .where(
      and(
        eq(externalEventExceptions.sourceId, write.sourceId),
        inArray(externalEventExceptions.seriesExternalId, ids),
      ),
    )
    .run();
}

/**
 * Moves lastSyncedAt on the links of these events, which the provider listed but could not
 * read: they still exist, so a full pass must keep the copies synced before. Nothing else on
 * them is written.
 */
export function touchEvents(write: PageWrite, externalIds: string[]): void {
  if (externalIds.length === 0) return;
  write.tx
    .update(externalLinks)
    .set({ lastSyncedAt: write.now })
    .where(
      and(
        eq(externalLinks.sourceId, write.sourceId),
        inArray(externalLinks.externalId, [...new Set(externalIds)]),
      ),
    )
    .run();
}

/**
 * Ends a full pass of this calendar: what no page of it listed is gone from the calendar. Every
 * page of the pass moved lastSyncedAt on the links of the events it listed to the pass's start
 * or later, so a synced link still older than the start was not listed. Only what the pass
 * covered is looked at, from a day after its lower bound: an all-day event's days start at
 * midnight in the calendar's zone, as Google reads them, so one near the bound may or may not have
 * been listed. A series whose first occurrence ends before that is not looked at either.
 *
 * What this cannot tell apart: an event moved in the provider to before the window is not listed
 * either, so it is removed as if deleted. Cancelled occurrences are left as they are recorded,
 * so one restored in the provider stays hidden (see docs/follow-ups.md).
 *
 * 1. Record the unchanged items of this page first, so they count as listed.
 * 2. Remove, by the removal rule, the calendar's synced events in the window that the pass did
 *    not list, with the overrides of any series among them. A detached copy is the user's,
 *    and a removed event is already out of scope, so neither is looked at.
 */
export function sweepCalendar(write: PageWrite, calendarId: CalendarId, pass: FullPass): void {
  // 1.
  write.recordTouched();

  // 2. served by idx_external_links_source_id_state, with one seek per link for its event
  const from = new Date(pass.from.getTime() + DAY_MS);
  const unlisted = and(
    eq(externalLinks.sourceId, write.sourceId),
    eq(externalLinks.state, LinkState.SYNCED),
    eq(events.calendarId, calendarId),
    lt(externalLinks.lastSyncedAt, pass.startedAt),
  );
  const gone = write.tx
    .select({
      id: externalLinks.id,
      eventId: externalLinks.eventId,
      externalId: externalLinks.externalId,
    })
    .from(externalLinks)
    .innerJoin(events, eq(events.id, externalLinks.eventId))
    .where(and(unlisted, endsAfter(from)))
    .all();
  const goneIds = new Set(gone.map((link) => link.id));
  // the overrides outside the window of a series that is gone; ones the pass listed stay
  const occurrences = gone.length
    ? write.tx
        .select({ id: externalLinks.id, eventId: externalLinks.eventId })
        .from(externalLinks)
        .innerJoin(events, eq(events.id, externalLinks.eventId))
        .where(
          and(
            unlisted,
            inArray(
              sql`json_extract(${externalLinks.metadata}, '$.recurringEventExternalId')`,
              jsonList(gone.map((link) => link.externalId)),
            ),
          ),
        )
        .all()
        .filter((link) => !goneIds.has(link.id))
    : [];
  removeEventLinks(write, [...gone, ...occurrences]);
}

/**
 * The removal rule for events, which have no archivedAt: deleting a row would leave a note or
 * task that points at it pointing nowhere.
 *
 * 1. Find which of the events a note or task links to.
 * 2. Those are kept, with their links marked `removed`; the calendar hides them and the note
 *    can still resolve its event.
 * 3. The rest are deleted, their links with them.
 * 4. Drop all of them from search.
 */
export function removeEventLinks(
  write: PageWrite,
  links: { id: ExternalLinkId; eventId: EventId | null }[],
): void {
  if (links.length === 0) return;
  const eventIds = links.map((link) => link.eventId!);

  // 1. a link from a note or a task, archived ones included: they are the user's and may return.
  // An override is linked through its series and original start (isLinked)
  const linked = new Set<EventId>();
  for (const batch of chunks(eventIds, CHUNK_SIZE)) {
    write.tx
      .select({ id: events.id })
      .from(events)
      .where(and(inArray(events.id, batch), isLinked(write.tx)))
      .all()
      .forEach((row) => linked.add(row.id));
  }

  // 2. kept for what links to them
  const kept = links.filter((link) => linked.has(link.eventId!));
  if (kept.length > 0) {
    write.tx
      .update(externalLinks)
      .set({ state: LinkState.REMOVED, removedAt: write.now })
      .where(inArray(externalLinks.id, jsonList(kept.map((link) => link.id))))
      .run();
  }
  // 3. nothing links to the rest; the link cascades with the row
  const deleted = eventIds.filter((id) => !linked.has(id));
  if (deleted.length > 0) {
    write.tx
      .delete(events)
      .where(inArray(events.id, jsonList(deleted)))
      .run();
  }

  // 4. neither kind is searchable any more; a restore re-indexes a kept one
  removeFromIndex(write.tx, eventIds);
  write.removed += eventIds.length;
  write.changed.add(SyncEntityType.EVENT);
}

// An event that ends after `from`: a timed one by its end, an all-day one, which has no instants, by
// its end date (exclusive) against the day `from` is on here. The same events as comparing the start
// of its end date here with `from`.
function endsAfter(from: Date): SQL {
  return or(gt(events.endAt, from), gt(events.endDate, toDateString(from)))!;
}

// provider-owned event fields; never favoritedAt. An all-day event is stored as its dates alone
// (StoredTiming), without the provider's instants
export function eventFields(item: ExternalEvent, calendarId: CalendarId, seriesId: EventId | null) {
  const dates = allDayDatesOf(item);
  return {
    calendarId,
    title: item.title,
    description: item.description,
    startAt: item.allDay ? null : item.startAt,
    endAt: item.allDay ? null : item.endAt,
    ...dates,
    timeZone: item.timeZone,
    location: item.location,
    recurrenceRule: item.recurrenceRule,
    seriesId,
    // an occurrence's start in its series, or a new one-off's start, an all-day one's first day
    // (see instanceStart for updates)
    originalStartAt:
      item.originalStartAt ??
      (item.recurrenceRule === null ? originalStartOf({ ...dates, startAt: item.startAt }) : null),
    status: item.status,
    response: item.response,
    kind: item.kind,
    meetingUrl: item.meetingUrl,
    color: item.color,
  };
}

// a provider item's all-day state and dates: an all-day item that came without both dates gets
// the local days of its instants
function allDayDatesOf(item: ExternalEvent): AllDayDates {
  if (!item.allDay) return { allDay: false, startDate: null, endDate: null };
  if (item.startDate !== null && item.endDate !== null) {
    return { allDay: true, startDate: item.startDate, endDate: item.endDate };
  }
  return { allDay: true, ...datesSpanning(item.startAt, item.endAt) };
}

/** the page reordered so every series in it comes before its overrides */
function seriesFirst(items: ExternalEvent[]): ExternalEvent[] {
  return [
    ...items.filter((item) => item.recurrenceRule !== null),
    ...items.filter((item) => item.recurrenceRule === null),
  ];
}
