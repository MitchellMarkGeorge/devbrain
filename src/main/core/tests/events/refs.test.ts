import { describe, it, expect, beforeEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { generateId, type EventId } from '@common/ids';
import { AuthType, LinkState, Provider, SourceType } from '@common/types';
import { eventExceptions } from '@main/db/schema/events';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { EventService } from '../../events/service';
import { instanceOf, linkColumns, linkFilter, normalize, resolve } from '../../events/refs';
import { eventLinkSummaries } from '../../shared/summaries';
import { InvalidInputError, NotFoundError } from '../../shared/errors';
import { createDb } from '../utils';

// Refs to events (core/events/refs.ts): an instance named by its event (a one-off or a series) and
// its original start.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// a Tuesday
const START = new Date('2026-06-02T14:00:00.000Z');
const week = (n: number) => new Date(START.getTime() + n * 7 * DAY);
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);

let db: BetterSQLite3Database;
let events: EventService;

beforeEach(() => {
  db = createDb();
  events = new EventService(db);
});

function weekly() {
  return events.createEvent({
    title: '1:1',
    startAt: START,
    endAt: after(START, HOUR / 2),
    timeZone: 'UTC',
    recurrenceRule: 'RRULE:FREQ=WEEKLY',
  });
}

function oneOff() {
  return events.createEvent({ title: 'Demo', startAt: START, endAt: after(START, HOUR) });
}

// an occurrence edited on its own ("This event"), which gives it a row
function editedMeeting(seriesId: Parameters<EventService['getById']>[0], n: number) {
  return events.updateOccurrence({ seriesId, originalStartAt: week(n) }, 'this', {
    title: '1:1, moved',
    startAt: after(week(n), DAY),
    endAt: after(week(n), DAY + HOUR),
  });
}

describe('normalize', () => {
  it('names a one-off by its original start, which moving it leaves alone', () => {
    const event = oneOff();
    expect(normalize(db, { eventId: event.id })).toEqual({
      eventId: event.id,
      originalStart: START,
    });

    events.updateEvent(event.id, { startAt: after(START, DAY), endAt: after(START, DAY + HOUR) });
    expect(normalize(db, { eventId: event.id })).toEqual({
      eventId: event.id,
      originalStart: START,
    });
    expect(normalize(db, { eventId: event.id, originalStart: START })).toEqual({
      eventId: event.id,
      originalStart: START,
    });
  });

  it('keeps an occurrence as its series and start', () => {
    const series = weekly();
    expect(normalize(db, { eventId: series.id, originalStart: week(2) })).toEqual({
      eventId: series.id,
      originalStart: week(2),
    });
  });

  it('names an override by its series and original start, however it is given', () => {
    const series = weekly();
    const row = editedMeeting(series.id, 1);
    const ref = { eventId: series.id, originalStart: week(1) };

    expect(normalize(db, { eventId: series.id, originalStart: week(1) })).toEqual(ref);
    expect(normalize(db, { eventId: row.id })).toEqual(ref);
    expect(normalize(db, { eventId: row.id, originalStart: week(1) })).toEqual(ref);
  });

  it("refuses a start that isn't the instance's, for a one-off or a row", () => {
    const event = oneOff();
    const row = editedMeeting(weekly().id, 1);
    expect(() => normalize(db, { eventId: event.id, originalStart: week(1) })).toThrow(
      InvalidInputError,
    );
    // the row's current start is not its original one
    expect(() => normalize(db, { eventId: row.id, originalStart: row.startAt })).toThrow(
      InvalidInputError,
    );
  });

  it('refuses a cancelled occurrence', () => {
    const series = weekly();
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');
    expect(() => normalize(db, { eventId: series.id, originalStart: week(3) })).toThrow(
      InvalidInputError,
    );
  });

  it('refuses a start that is not one of the occurrences, and a series without a start', () => {
    const series = weekly();
    for (const start of [after(week(1), DAY), after(week(1), 1), week(-1)]) {
      expect(() => normalize(db, { eventId: series.id, originalStart: start })).toThrow(
        InvalidInputError,
      );
    }
    expect(() => normalize(db, { eventId: series.id })).toThrow(InvalidInputError);
  });

  it('refuses an unknown event', () => {
    expect(() => normalize(db, { eventId: generateId('event') })).toThrow(NotFoundError);
  });

  it('runs inside a transaction', () => {
    const series = weekly();
    const ref = db.transaction((tx) =>
      normalize(tx, { eventId: series.id, originalStart: week(4) }),
    );
    expect(ref).toEqual({ eventId: series.id, originalStart: week(4) });
  });
});

describe('resolve', () => {
  it('is a one-off where it is now', () => {
    const event = oneOff();
    const moved = events.updateEvent(event.id, {
      startAt: after(START, DAY),
      endAt: after(START, DAY + HOUR),
    });
    const shown = resolve(db, { eventId: event.id, originalStart: START });
    expect(shown.event.id).toBe(event.id);
    expect(shown).toMatchObject({ start: moved.startAt, end: moved.endAt });
  });

  it("is an unedited occurrence as the series' fields at that start, for the series' length", () => {
    const series = weekly();
    const shown = resolve(db, { eventId: series.id, originalStart: week(2) });
    expect(shown.event).toMatchObject({ id: series.id, title: '1:1' });
    expect(shown).toMatchObject({ start: week(2), end: after(week(2), HOUR / 2) });
  });

  it('is an override where it is now, from its series and start or from the row', () => {
    const series = weekly();
    const row = editedMeeting(series.id, 1);
    for (const ref of [{ eventId: series.id, originalStart: week(1) }, { eventId: row.id }]) {
      const shown = resolve(db, ref);
      expect(shown.event).toMatchObject({ id: row.id, title: '1:1, moved' });
      expect(shown).toMatchObject({ start: row.startAt, end: row.endAt });
    }
  });

  it('is an all-day occurrence for as many days as the series lasts', () => {
    const series = events.createEvent({
      title: 'Offsite',
      startAt: START,
      endAt: START,
      allDay: true,
      startDate: '2026-06-02',
      endDate: '2026-06-04',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const start = new Date(2026, 5, 9);
    expect(resolve(db, { eventId: series.id, originalStart: start })).toMatchObject({
      start,
      end: new Date(2026, 5, 11),
    });
  });

  it('shows an occurrence the rule no longer makes at its date all the same', () => {
    const series = weekly();
    events.deleteOccurrence({ seriesId: series.id, originalStartAt: week(3) }, 'this');
    expect(resolve(db, { eventId: series.id, originalStart: week(3) }).start).toEqual(week(3));
  });

  it('throws NotFoundError for an unknown event', () => {
    expect(() => resolve(db, { eventId: generateId('event') })).toThrow(NotFoundError);
  });
});

describe('the link columns', () => {
  it('stores a ref normalized, and no link for a null id', () => {
    const series = weekly();
    const event = oneOff();
    expect(linkColumns(db, series.id, week(1))).toEqual({
      linkedEventId: series.id,
      linkedEventOriginalStartInstant: week(1),
      linkedEventOriginalStartDate: null,
    });
    expect(linkColumns(db, event.id, undefined)).toEqual({
      linkedEventId: event.id,
      linkedEventOriginalStartInstant: START,
      linkedEventOriginalStartDate: null,
    });
    expect(linkColumns(db, null, undefined)).toEqual({
      linkedEventId: null,
      linkedEventOriginalStartInstant: null,
      linkedEventOriginalStartDate: null,
    });
  });

  it('refuses a start without an id', () => {
    expect(() => linkColumns(db, null, START)).toThrow(InvalidInputError);
    expect(() => linkColumns(db, undefined, START)).toThrow(InvalidInputError);
    expect(() => linkFilter(db, undefined, START)).toThrow(InvalidInputError);
  });

  it("filters an override as its occurrence, and a series' id alone as every occurrence", () => {
    const series = weekly();
    const row = editedMeeting(series.id, 1);
    expect(linkFilter(db, row.id, undefined)).toEqual({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(1),
    });
    expect(linkFilter(db, series.id, week(2))).toEqual({
      linkedEventId: series.id,
      linkedEventOriginalStart: week(2),
    });
    expect(linkFilter(db, series.id, undefined)).toEqual({ linkedEventId: series.id });
    expect(linkFilter(db, null, undefined)).toEqual({ linkedEventId: null });
    expect(linkFilter(db, undefined, undefined)).toBeUndefined();
  });
});

// sync removed the event: its link `removed`, as when Google cancels it or its calendar is unticked
function removedBySync(eventId: EventId): void {
  const integrationId = db
    .insert(integrations)
    .values({
      provider: Provider.GOOGLE_CALENDAR,
      authType: AuthType.OAUTH,
      accountId: 'user',
      accountLabel: 'ada@example.com',
      credentials: Buffer.from('ciphertext'),
    })
    .returning()
    .get().id;
  const source = db
    .insert(externalSources)
    .values({ integrationId, sourceType: SourceType.EVENTS })
    .returning()
    .get();
  db.insert(externalLinks)
    .values({
      sourceId: source.id,
      provider: Provider.GOOGLE_CALENDAR,
      externalId: `item-${eventId}`,
      externalUrl: 'https://calendar.google.com/event',
      externalUpdatedAt: START,
      lastSyncedAt: START,
      state: LinkState.REMOVED,
      removedAt: START,
      eventId,
    })
    .run();
}

// Google cancelled the occurrence; its links are kept (docs/calendar/occurrence-links.md)
function cancelledBySync(seriesId: EventId, at: Date): void {
  db.insert(eventExceptions).values({ seriesId, originalStartInstant: at }).run();
}

describe('instanceOf', () => {
  it('is what resolve finds, not cancelled', () => {
    const series = weekly();
    const row = editedMeeting(series.id, 1);
    expect(instanceOf(db, { eventId: series.id, originalStart: week(2) })).toMatchObject({
      event: { id: series.id },
      start: week(2),
      cancelled: false,
    });
    expect(instanceOf(db, { eventId: series.id, originalStart: week(1) })).toMatchObject({
      event: { id: row.id },
      start: after(week(1), DAY),
      cancelled: false,
    });
  });

  it('is cancelled for an occurrence its series cancelled, or an event sync removed', () => {
    const series = weekly();
    cancelledBySync(series.id, week(2));
    expect(instanceOf(db, { eventId: series.id, originalStart: week(2) }).cancelled).toBe(true);
    expect(instanceOf(db, { eventId: series.id, originalStart: week(3) }).cancelled).toBe(false);

    const event = oneOff();
    removedBySync(event.id);
    expect(instanceOf(db, { eventId: event.id })).toMatchObject({
      event: { id: event.id },
      cancelled: true,
    });
  });

  it('is shown with its calendar colour by the service', () => {
    const series = weekly();
    expect(
      events.getInstance({ eventId: series.id, originalStart: week(2) }).event.calendarColor,
    ).toBeDefined();
    expect(() => events.getInstance({ eventId: generateId('event') })).toThrow(NotFoundError);
  });
});

describe('eventLinkSummaries', () => {
  const linkTo = (eventId: EventId | null, start: Date | null = null) => ({
    linkedEventId: eventId,
    linkedEventOriginalStart: start,
  });

  it('names an occurrence of a series by its original start, at its slot', () => {
    const series = weekly();
    const summaryOf = eventLinkSummaries(db, [linkTo(series.id, week(2))]);
    expect(summaryOf(linkTo(series.id, week(2)))).toMatchObject({
      id: series.id,
      title: '1:1',
      startAt: week(2),
      originalStart: week(2),
      cancelled: false,
    });
  });

  it('shows an override as its row: its id, title and start', () => {
    const series = weekly();
    const row = editedMeeting(series.id, 1);
    const links = [linkTo(series.id, week(1)), linkTo(series.id, week(2))];
    const summaryOf = eventLinkSummaries(db, links);
    expect(summaryOf(links[0])).toMatchObject({
      id: row.id,
      title: '1:1, moved',
      startAt: after(week(1), DAY),
      originalStart: week(1),
    });
    expect(summaryOf(links[1])).toMatchObject({ id: series.id, startAt: week(2) });
  });

  it("reads only the linked overrides, never another linked series' occurrence at that start", () => {
    const first = weekly();
    const second = weekly();
    // the first's week 1 and the second's week 2 are linked; each series has the other's start
    // edited, unlinked
    const firstEdited = editedMeeting(first.id, 1);
    editedMeeting(first.id, 2);
    editedMeeting(second.id, 1);
    const links = [linkTo(first.id, week(1)), linkTo(second.id, week(2))];
    const summaryOf = eventLinkSummaries(db, links);
    expect(summaryOf(links[0])).toMatchObject({ id: firstEdited.id, originalStart: week(1) });
    expect(summaryOf(links[1])).toMatchObject({
      id: second.id,
      startAt: week(2),
      originalStart: week(2),
    });
  });

  it('names a one-off with no original start, where it is now', () => {
    const event = oneOff();
    const summaryOf = eventLinkSummaries(db, [linkTo(event.id, START)]);
    expect(summaryOf(linkTo(event.id, START))).toMatchObject({
      id: event.id,
      startAt: START,
      originalStart: null,
      cancelled: false,
    });
  });

  it('marks a cancelled occurrence and an event sync removed', () => {
    const series = weekly();
    const event = oneOff();
    cancelledBySync(series.id, week(2));
    removedBySync(event.id);
    const links = [linkTo(series.id, week(2)), linkTo(series.id, week(3)), linkTo(event.id, START)];
    const summaryOf = eventLinkSummaries(db, links);
    expect(links.map((link) => summaryOf(link)?.cancelled)).toEqual([true, false, true]);
  });

  it('is nothing for no link or an event that is gone', () => {
    const summaryOf = eventLinkSummaries(db, [linkTo(null)]);
    expect(summaryOf(linkTo(null))).toBeUndefined();
    expect(summaryOf(linkTo(generateId('event'), START))).toBeUndefined();
  });
});
