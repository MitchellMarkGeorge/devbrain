import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { CalendarId, EventId, ExternalSourceId, generateId } from '@common/ids';
import {
  externalEventExceptions,
  externalLinks,
  externalSources,
  integrations,
} from '@main/db/schema/integrations';
import { calendars } from '@main/db/schema/calendars';
import { eventExceptions, events as eventsTable } from '@main/db/schema/events';
import { createDb, testScope } from '../utils';
import type { OriginalStart } from '@common/types';
import { instanceOf, resolve } from '../../events/refs';
import {
  applyCalendarList,
  applyEventPage,
  removeCalendarEvents,
  removeDeselectedCalendars,
} from '../../sync/write/apply';
import { EventPageItems } from '../../sync/types';
import { rebuildSearch, search } from '../../search';
import {
  deleteEvent,
  deleteOccurrence,
  getEvent,
  listEventsForCalendar,
  updateEvent,
  updateOccurrence,
} from '../../events';
import { createTask, getTask } from '../../tasks';
import {
  AuthType,
  EventKind,
  EventResponse,
  EventStatus,
  LinkState,
  Provider,
  SourceType,
} from '@common/types';
import { ExternalCalendar, ExternalEvent } from '../../integrations/types';
import { ExternalReadOnlyError, NotFoundError } from '../../shared/errors';
import { parseDateString } from '@common/dates';
import { createNote, getNote } from '../../notes';

const CALENDAR: ExternalCalendar = {
  id: 'ada@example.com',
  name: 'ada@example.com',
  primary: true,
  color: '#9fe1e7',
  timeZone: 'America/New_York',
};
const OTHER_CALENDAR: ExternalCalendar = {
  id: 'team@group.calendar.google.com',
  name: 'Team',
  primary: false,
  color: '#42d692',
  timeZone: 'Europe/London',
};
const CREATED = new Date('2026-09-01T12:00:00Z');
const V1 = new Date('2026-10-01T12:00:00Z');
const V2 = new Date('2026-10-02T12:00:00Z');
// Mondays at 14:00 UTC
const SERIES_START = new Date('2026-10-05T14:00:00Z');
const OCCURRENCE_2 = new Date('2026-10-12T14:00:00Z');
const OCCURRENCE_3 = new Date('2026-10-19T14:00:00Z');
const WEEKLY = 'RRULE:FREQ=WEEKLY;BYDAY=MO';
const RANGE: [Date, Date] = [new Date('2026-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z')];

let db: BetterSQLite3Database;
let scope: ReturnType<typeof testScope>;
let workspacePath: string;
let sourceId: ExternalSourceId;
// the row of CALENDAR, which the pages are applied to
let calendarId: CalendarId;
let itemCount = 0;

// an event as the mapper hands it over
function event(overrides: Partial<ExternalEvent> = {}): ExternalEvent {
  itemCount += 1;
  const calendarId = overrides.calendarId ?? CALENDAR.id;
  return {
    externalId: `${calendarId}:event-${itemCount}`,
    calendarId,
    url: `https://www.google.com/calendar/event?eid=${itemCount}`,
    title: `Event ${itemCount}`,
    description: null,
    startAt: new Date('2026-10-12T15:00:00Z'),
    endAt: new Date('2026-10-12T16:00:00Z'),
    allDay: false,
    startDate: null,
    endDate: null,
    timeZone: 'America/New_York',
    location: null,
    recurrenceRule: null,
    recurringEventExternalId: null,
    originalStartAt: null,
    meetingUrl: null,
    color: null,
    status: EventStatus.CONFIRMED,
    response: null,
    kind: EventKind.DEFAULT,
    cancelled: false,
    createdAt: CREATED,
    updatedAt: V1,
    ...overrides,
  };
}

function seriesItem(overrides: Partial<ExternalEvent> = {}): ExternalEvent {
  return event({
    title: 'Weekly sync',
    startAt: SERIES_START,
    endAt: new Date(SERIES_START.getTime() + 30 * 60_000),
    recurrenceRule: WEEKLY,
    ...overrides,
  });
}

// a moved (or, with cancelled set, a cancelled) occurrence of `series`
function occurrenceOf(
  series: ExternalEvent,
  originalStartAt: Date,
  overrides: Partial<ExternalEvent> = {},
): ExternalEvent {
  return event({
    externalId: `${series.externalId}_${originalStartAt.toISOString()}`,
    calendarId: series.calendarId,
    title: `${series.title} (moved)`,
    recurringEventExternalId: series.externalId,
    originalStartAt,
    ...overrides,
  });
}

function page(items: Partial<EventPageItems>): EventPageItems {
  return { events: [], cancelledIds: [], skippedIds: [], fullPass: null, ...items };
}

function linkOf(externalId: string) {
  return db
    .select()
    .from(externalLinks)
    .where(and(eq(externalLinks.sourceId, sourceId), eq(externalLinks.externalId, externalId)))
    .get();
}

function eventIdOf(externalId: string): EventId {
  return linkOf(externalId)!.eventId!;
}

function eventRow(externalId: string) {
  return db
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.id, eventIdOf(externalId)))
    .get()!;
}

function calendarRow(externalId: string) {
  return db
    .select()
    .from(calendars)
    .where(and(eq(calendars.sourceId, sourceId), eq(calendars.externalId, externalId)))
    .get();
}

async function exdatesOf(externalId: string): Promise<OriginalStart[]> {
  return getEvent(db, eventIdOf(externalId)).exdates!;
}

function count(
  table:
    | typeof eventsTable
    | typeof externalLinks
    | typeof eventExceptions
    | typeof externalEventExceptions,
) {
  return db
    .select({ n: sql<number>`count(*)` })
    .from(table)
    .get()!.n;
}

function searchIds(query: string): string[] {
  return search(scope, { query, entityType: [] }).map((result) => result.entity.id);
}

// the index's entries for synced rows, as rebuilding must reproduce them; notes are left out, as
// sync writes none
function syncedEntries() {
  return db.all(
    sql`SELECT entity_id, entity_type, title, body FROM search_index WHERE entity_type != 'note' ORDER BY entity_id`,
  );
}

async function visibleTitles(): Promise<string[]> {
  return listEventsForCalendar(db, ...RANGE)
    .map((item) => item.title)
    .sort();
}

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-event-writer-'));
  scope = testScope(db, { notesPath: path.join(workspacePath, 'notes') });
  const integrationId = db
    .insert(integrations)
    .values({
      provider: Provider.GOOGLE_CALENDAR,
      authType: AuthType.OAUTH,
      accountId: 'subject-1',
      accountLabel: CALENDAR.id,
      credentials: Buffer.from('ciphertext'),
    })
    .returning()
    .get().id;
  sourceId = db
    .insert(externalSources)
    .values({ integrationId, sourceType: SourceType.EVENTS })
    .returning()
    .get().id;
  // selected, as a source's first listing stores the primary calendar
  calendarId = db
    .insert(calendars)
    .values({ sourceId, externalId: CALENDAR.id, name: CALENDAR.name, isPrimary: true })
    .returning()
    .get().id;
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('Sync writes, events — insert and update', () => {
  it('inserts an event into its calendar, with every column, its link and its search entry', () => {
    const item = event({
      title: 'Design review',
      description: '**Agenda**',
      location: 'Room 4',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      color: '#dc2127',
      status: EventStatus.TENTATIVE,
      response: EventResponse.DECLINED,
      kind: EventKind.FOCUS_TIME,
    });

    const summary = applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));

    expect(summary).toEqual({
      inserted: 1,
      updated: 0,
      removed: 0,
      changed: ['event'],
    });
    expect(eventRow(item.externalId)).toMatchObject({
      calendarId,
      title: 'Design review',
      description: '**Agenda**',
      startAt: item.startAt,
      endAt: item.endAt,
      allDay: false,
      startDate: null,
      endDate: null,
      timeZone: 'America/New_York',
      location: 'Room 4',
      recurrenceRule: null,
      seriesId: null,
      // a one-off is named by the start it arrived with
      originalStartAt: item.startAt,
      status: EventStatus.TENTATIVE,
      response: EventResponse.DECLINED,
      kind: EventKind.FOCUS_TIME,
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      color: '#dc2127',
      createdAt: CREATED,
    });
    expect(linkOf(item.externalId)).toMatchObject({
      provider: Provider.GOOGLE_CALENDAR,
      state: LinkState.SYNCED,
      externalKey: null,
      externalUrl: item.url,
      externalUpdatedAt: V1,
      metadata: { calendarId: CALENDAR.id, recurringEventExternalId: null },
    });
    expect(searchIds('Design')).toEqual([eventIdOf(item.externalId)]);
  });

  it("leaves the calendar's row alone: the run's listing keeps it current", () => {
    const before = calendarRow(CALENDAR.id);
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [event()] }));
    expect(calendarRow(CALENDAR.id)).toEqual(before);
  });

  it("stores an all-day event as its dates alone, without the provider's instants", () => {
    const item = event({
      allDay: true,
      startDate: parseDateString('2026-10-14'),
      endDate: parseDateString('2026-10-15'),
      startAt: new Date(2026, 9, 14),
      endAt: new Date(2026, 9, 15),
    });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    expect(eventRow(item.externalId)).toMatchObject({
      allDay: true,
      startDate: '2026-10-14',
      endDate: '2026-10-15',
      startAt: null,
      endAt: null,
    });
  });

  it('gives an all-day event from a provider that sent no dates the days of its instants', () => {
    const item = event({
      allDay: true,
      startAt: new Date(2026, 9, 14),
      endAt: new Date(2026, 9, 15),
    });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    expect(eventRow(item.externalId)).toMatchObject({
      startDate: '2026-10-14',
      endDate: '2026-10-15',
    });
  });

  it('only touches an unchanged event', () => {
    const item = event();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    const before = eventRow(item.externalId);

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...item, title: 'Stale' }] }),
    );

    expect(summary).toEqual({ inserted: 0, updated: 0, removed: 0, changed: [] });
    expect(eventRow(item.externalId)).toEqual(before);
  });

  it('writes a changed answer to the invitation even when updatedAt did not move', () => {
    const item = event({ response: EventResponse.ACCEPTED });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));

    // Google's `updated` may leave out an attendee's answer (to confirm against the live API)
    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...item, response: EventResponse.DECLINED }] }),
    );

    expect(summary).toMatchObject({ updated: 1, changed: ['event'] });
    expect(eventRow(item.externalId)).toMatchObject({ response: EventResponse.DECLINED });
  });

  it('updates a changed event and re-indexes it', () => {
    const item = event({ title: 'Planning' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [{ ...item, title: 'Retro', response: EventResponse.ACCEPTED, updatedAt: V2 }],
      }),
    );

    expect(summary).toMatchObject({ inserted: 0, updated: 1, changed: ['event'] });
    expect(eventRow(item.externalId)).toMatchObject({
      title: 'Retro',
      response: EventResponse.ACCEPTED,
    });
    expect(searchIds('Retro')).toEqual([eventIdOf(item.externalId)]);
    expect(searchIds('Planning')).toEqual([]);
    expect(count(eventsTable)).toBe(1);
  });

  it('leaves the fields DevBrain owns alone: a note linked to the event stays linked', async () => {
    const item = event();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    const note = await createNote(scope, { linkedEventId: eventIdOf(item.externalId) });

    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...item, title: 'New', updatedAt: V2 }] }),
    );

    expect(getNote(scope.db, note.id).linkedEventId).toBe(eventIdOf(item.externalId));
  });

  it("keeps a one-off's original start, and its links, when the provider moves it", async () => {
    const item = event();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    const eventId = eventIdOf(item.externalId);
    const note = await createNote(scope, { linkedEventId: eventId });
    const later = new Date(item.startAt.getTime() + 24 * 60 * 60_000);

    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...item, startAt: later, endAt: later, updatedAt: V2 }] }),
    );

    expect(eventRow(item.externalId)).toMatchObject({
      startAt: later,
      originalStartAt: item.startAt,
    });
    expect(getNote(scope.db, note.id).linkedEventOriginalStart).toEqual(item.startAt);
  });

  it("keeps a one-off's links on its instance when it becomes a series", async () => {
    const item = event({
      startAt: SERIES_START,
      endAt: new Date(SERIES_START.getTime() + 30 * 60_000),
    });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    const eventId = eventIdOf(item.externalId);
    const note = await createNote(scope, { linkedEventId: eventId });
    const task = createTask(scope, { title: 'Follow up', linkedEventId: eventId });

    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...item, recurrenceRule: WEEKLY, updatedAt: V2 }] }),
    );

    // the one-off's instance is the series' first occurrence
    expect(eventRow(item.externalId).originalStartAt).toBeNull();
    for (const link of [getNote(scope.db, note.id), getTask(scope, task.id)]) {
      expect(link).toMatchObject({
        linkedEventId: eventId,
        linkedEventOriginalStart: SERIES_START,
      });
    }
  });

  it('moves the links to the first occurrence when the one-off was moved before it became a series', async () => {
    const item = event({
      startAt: new Date(SERIES_START.getTime() - 60 * 60_000),
      endAt: SERIES_START,
    });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    const eventId = eventIdOf(item.externalId);
    const note = await createNote(scope, { linkedEventId: eventId });

    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          {
            ...item,
            startAt: SERIES_START,
            endAt: new Date(SERIES_START.getTime() + 30 * 60_000),
            recurrenceRule: WEEKLY,
            updatedAt: V2,
          },
        ],
      }),
    );

    expect(getNote(scope.db, note.id).linkedEventOriginalStart).toEqual(SERIES_START);
  });

  it('fails on an unknown source and writes nothing', () => {
    expect(() =>
      applyEventPage(scope, generateId('externalSource'), CALENDAR.id, page({ events: [event()] })),
    ).toThrow(NotFoundError);
    expect(count(eventsTable)).toBe(0);
  });
});

describe('Sync writes, events — read-only', () => {
  it('lets the service neither update nor delete a synced event', async () => {
    const item = event();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    const id = eventIdOf(item.externalId);

    expect(() => updateEvent(scope, id, { title: 'Mine now' })).toThrow(ExternalReadOnlyError);
    expect(() => deleteEvent(scope, id)).toThrow(ExternalReadOnlyError);
  });
});

describe('Sync writes, events — recurring series', () => {
  it('stores a series rule exactly as the provider sent it', () => {
    const series = seriesItem({ recurrenceRule: `${WEEKLY}\nRDATE:20261231T140000Z` });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series] }));
    expect(eventRow(series.externalId).recurrenceRule).toBe(`${WEEKLY}\nRDATE:20261231T140000Z`);
  });

  it('records a cancelled occurrence against its series, leaving the rule alone', async () => {
    const series = seriesItem();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series] }));

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [occurrenceOf(series, OCCURRENCE_3, { cancelled: true })] }),
    );

    expect(summary).toEqual({ inserted: 0, updated: 1, removed: 0, changed: ['event'] });
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_3]);
    expect(eventRow(series.externalId).recurrenceRule).toBe(WEEKLY);
    // the cancelled occurrence gets no row of its own
    expect(count(eventsTable)).toBe(1);
  });

  it('gives a moved occurrence its own row in its series, excluded from the series', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2, {
      startAt: new Date('2026-10-13T14:00:00Z'),
      endAt: new Date('2026-10-13T14:30:00Z'),
    });

    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series] }));
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [moved] }));

    expect(eventRow(moved.externalId)).toMatchObject({
      title: 'Weekly sync (moved)',
      startAt: new Date('2026-10-13T14:00:00Z'),
      recurrenceRule: null,
      seriesId: eventIdOf(series.externalId),
      originalStartAt: OCCURRENCE_2,
    });
    expect(linkOf(moved.externalId)!.metadata).toMatchObject({
      recurringEventExternalId: series.externalId,
    });
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_2]);
    expect(await visibleTitles()).toEqual(['Weekly sync', 'Weekly sync (moved)']);
  });

  it('parks what arrives before its series, and hands it over when the series arrives', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [occurrenceOf(series, OCCURRENCE_3, { cancelled: true }), moved] }),
    );
    expect(count(externalEventExceptions)).toBe(1);
    expect(eventRow(moved.externalId).seriesId).toBeNull();

    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series] }));

    expect(count(externalEventExceptions)).toBe(0);
    expect(eventRow(moved.externalId).seriesId).toBe(eventIdOf(series.externalId));
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_2, OCCURRENCE_3]);
  });

  it('puts an occurrence listed before its series in the same page into it', () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [moved, series] }));
    expect(eventRow(moved.externalId).seriesId).toBe(eventIdOf(series.externalId));
  });

  it('a changed occurrence moves into a series that is new in the same page', () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [moved] }));

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...moved, title: 'Moved again', updatedAt: V2 }, series] }),
    );

    // the new series is inserted before the occurrence is updated to point at it
    expect(summary).toMatchObject({ inserted: 1, updated: 1 });
    expect(eventRow(moved.externalId)).toMatchObject({
      title: 'Moved again',
      seriesId: eventIdOf(series.externalId),
    });
  });

  it('adopts the occurrences of several series arriving in one page', async () => {
    const first = seriesItem();
    const second = seriesItem({ title: 'Standup' });
    const waiting = [
      occurrenceOf(first, OCCURRENCE_2),
      occurrenceOf(first, OCCURRENCE_3, { cancelled: true }),
      occurrenceOf(second, OCCURRENCE_2, { cancelled: true }),
      occurrenceOf(second, OCCURRENCE_3),
    ];
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: waiting }));
    expect(count(externalEventExceptions)).toBe(2);

    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [first, second] }));

    expect(count(externalEventExceptions)).toBe(0);
    expect(eventRow(waiting[0].externalId).seriesId).toBe(eventIdOf(first.externalId));
    expect(eventRow(waiting[3].externalId).seriesId).toBe(eventIdOf(second.externalId));
    expect(await exdatesOf(first.externalId)).toEqual([OCCURRENCE_2, OCCURRENCE_3]);
    expect(await exdatesOf(second.externalId)).toEqual([OCCURRENCE_2, OCCURRENCE_3]);
  });

  it('keeps what a series no longer has when its rule changes', async () => {
    const series = seriesItem();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [series, occurrenceOf(series, OCCURRENCE_3, { cancelled: true })] }),
    );

    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, recurrenceRule: `${WEEKLY};COUNT=10`, updatedAt: V2 }] }),
    );

    expect(eventRow(series.externalId).recurrenceRule).toBe(`${WEEKLY};COUNT=10`);
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_3]);
  });

  it('records nothing twice when the same page comes again, e.g. after a full resync', async () => {
    const series = seriesItem();
    const items = [
      series,
      occurrenceOf(series, OCCURRENCE_2),
      occurrenceOf(series, OCCURRENCE_3, { cancelled: true }),
    ];
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: items }));

    const summary = applyEventPage(scope, sourceId, CALENDAR.id, page({ events: items }));

    expect(summary).toEqual({ inserted: 0, updated: 0, removed: 0, changed: [] });
    expect(count(eventExceptions)).toBe(1);
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_2, OCCURRENCE_3]);
  });

  it('removes a moved occurrence that is then cancelled, keeping it out of the series', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved] }));

    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [{ ...moved, cancelled: true }] }));

    expect(linkOf(moved.externalId)).toBeUndefined();
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_2]);
  });

  it('removes a cancelled series with its overrides and what it recorded', () => {
    const series = seriesItem();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          series,
          occurrenceOf(series, OCCURRENCE_2),
          occurrenceOf(series, OCCURRENCE_3, { cancelled: true }),
        ],
      }),
    );

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ cancelledIds: [series.externalId] }),
    );

    expect(summary).toMatchObject({ removed: 2, changed: ['event'] });
    expect(count(eventsTable)).toBe(0);
    expect(count(eventExceptions)).toBe(0);
  });

  it('forgets what was parked for a series that is cancelled before it arrives', () => {
    const series = seriesItem();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [occurrenceOf(series, OCCURRENCE_3, { cancelled: true })] }),
    );
    applyEventPage(scope, sourceId, CALENDAR.id, page({ cancelledIds: [series.externalId] }));
    expect(count(externalEventExceptions)).toBe(0);
  });

  it('keeps a series and the occurrence a note links to when the series goes', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    const other = occurrenceOf(series, OCCURRENCE_3);
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved, other] }));
    // linked from the occurrence's row, so stored as its series and original start
    const note = await createNote(scope, { linkedEventId: eventIdOf(moved.externalId) });
    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: eventIdOf(series.externalId),
      linkedEventOriginalStart: OCCURRENCE_2,
    });

    applyEventPage(scope, sourceId, CALENDAR.id, page({ cancelledIds: [series.externalId] }));

    // the series is what the note names, and the row is its occurrence: both kept, as removed
    expect(linkOf(series.externalId)!.state).toBe(LinkState.REMOVED);
    expect(linkOf(moved.externalId)!.state).toBe(LinkState.REMOVED);
    expect(eventRow(moved.externalId).seriesId).toBe(eventIdOf(series.externalId));
  });
});

// docs/calendar/occurrence-links.md, "Keeping refs on their occurrence": sync moves a link with its
// occurrence, and never drops one
describe('Sync writes, events — keeping links on their occurrence', () => {
  it('moves the links to a row that arrived before its series onto the series, at the same start', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [moved] }));
    // a one-off until its series arrives, so linked by itself
    const rowId = eventIdOf(moved.externalId);
    const note = await createNote(scope, { linkedEventId: rowId });
    const task = createTask(scope, { title: 'Follow up', linkedEventId: rowId });
    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: rowId,
      linkedEventOriginalStart: OCCURRENCE_2,
    });

    const summary = applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series] }));

    const seriesId = eventIdOf(series.externalId);
    for (const link of [getNote(scope.db, note.id), getTask(scope, task.id)]) {
      expect(link).toMatchObject({
        linkedEventId: seriesId,
        linkedEventOriginalStart: OCCURRENCE_2,
      });
    }
    expect(resolve(db, { eventId: seriesId, originalStart: OCCURRENCE_2 }).event.id).toBe(rowId);
    expect(summary.changed).toEqual(expect.arrayContaining(['event', 'note', 'task']));
  });

  it('keeps the links to an occurrence the provider cancels', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved] }));
    const seriesId = eventIdOf(series.externalId);
    const onRow = await createNote(scope, { linkedEventId: eventIdOf(moved.externalId) });
    const expanded = createTask(scope, {
      title: 'Follow up',
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_3,
    });

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          occurrenceOf(series, OCCURRENCE_2, { cancelled: true }),
          occurrenceOf(series, OCCURRENCE_3, { cancelled: true }),
        ],
      }),
    );

    expect(getNote(scope.db, onRow.id)).toMatchObject({
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_2,
    });
    expect(getTask(scope, expanded.id)).toMatchObject({
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_3,
    });
    // the row is kept, hidden, for its note, and is no longer an occurrence the series has
    expect(linkOf(moved.externalId)!.state).toBe(LinkState.REMOVED);
    expect(getEvent(db, seriesId).overrideStarts).toEqual([]);
    expect(summary.changed).not.toContain('note');
  });

  it('keeps the links to every occurrence when a series loses its rule, and drops its exceptions as Google does', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    const cancelled = occurrenceOf(series, OCCURRENCE_3, { cancelled: true });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved, cancelled] }));
    const seriesId = eventIdOf(series.externalId);
    const first = await createNote(scope, {
      linkedEventId: seriesId,
      linkedEventOriginalStart: SERIES_START,
    });
    const task = createTask(scope, {
      title: 'Follow up',
      linkedEventId: eventIdOf(moved.externalId),
    });
    const OCCURRENCE_4 = new Date(OCCURRENCE_3.getTime() + 7 * 86_400_000);
    const later = await createNote(scope, {
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_4,
    });

    // Google discards every exception: the override comes back as a cancelled id
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [{ ...series, recurrenceRule: null, updatedAt: V2 }],
        cancelledIds: [moved.externalId, cancelled.externalId],
      }),
    );

    // the event is its first occurrence, and all there is
    expect(eventRow(series.externalId)).toMatchObject({
      recurrenceRule: null,
      originalStartAt: SERIES_START,
    });
    expect(count(eventsTable)).toBe(1);
    expect(count(eventExceptions)).toBe(0);
    expect(await visibleTitles()).toEqual(['Weekly sync']);
    expect(getNote(scope.db, first.id)).toMatchObject({
      linkedEventId: seriesId,
      linkedEventOriginalStart: SERIES_START,
    });
    // the others stay, naming starts it no longer has: no longer in the series
    for (const [linked, at] of [
      [getTask(scope, task.id), OCCURRENCE_2],
      [getNote(scope.db, later.id), OCCURRENCE_4],
    ] as const) {
      expect(linked).toMatchObject({ linkedEventId: seriesId, linkedEventOriginalStart: at });
      expect(instanceOf(db, { eventId: seriesId, originalStart: at })).toMatchObject({
        cancelled: true,
        notInSeries: true,
      });
    }
  });
});

describe('Sync writes, events — a series whose time changes in Google', () => {
  // Google discards every exception of a series whose time changes, and sends each back cancelled
  // under its old id with neither its series nor its original start, which the mapper passes on as
  // a cancelled id (checked against the live API; the recorded run is in event-engine.test.ts)
  const later = (at: Date) => new Date(at.getTime() + 30 * 60_000);
  const OCCURRENCE_4 = new Date(OCCURRENCE_3.getTime() + 7 * 86_400_000);

  function seriesWithExceptions() {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    const cancelled = occurrenceOf(series, OCCURRENCE_3, { cancelled: true });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved, cancelled] }));
    return { series, moved, cancelled, seriesId: eventIdOf(series.externalId) };
  }

  function movedSeries(series: ExternalEvent): ExternalEvent {
    return {
      ...series,
      startAt: later(series.startAt),
      endAt: later(series.endAt),
      updatedAt: V2,
    };
  }

  it('moves the links with their occurrences, and drops the exceptions Google discarded', async () => {
    const { series, moved, cancelled, seriesId } = seriesWithExceptions();
    const note = await createNote(scope, { linkedEventId: eventIdOf(moved.externalId) });
    const task = createTask(scope, {
      title: 'Follow up',
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_4,
    });

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [movedSeries(series)],
        cancelledIds: [moved.externalId, cancelled.externalId],
      }),
    );

    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: seriesId,
      linkedEventOriginalStart: later(OCCURRENCE_2),
    });
    expect(getTask(scope, task.id).linkedEventOriginalStart).toEqual(later(OCCURRENCE_4));
    // nothing links to the discarded override now, so it goes; the cancellation does too
    expect(linkOf(moved.externalId)).toBeUndefined();
    expect(count(eventsTable)).toBe(1);
    expect(await exdatesOf(series.externalId)).toEqual([]);
    expect(await visibleTitles()).toEqual(['Weekly sync']);
    // the note's meeting is the series' own at 11:00 now
    expect(instanceOf(db, { eventId: seriesId, originalStart: later(OCCURRENCE_2) })).toMatchObject(
      { event: { id: seriesId }, start: later(OCCURRENCE_2), cancelled: false },
    );
    // a mention of the old start names a meeting the series no longer has
    expect(instanceOf(db, { eventId: seriesId, originalStart: OCCURRENCE_4 })).toMatchObject({
      cancelled: true,
      notInSeries: true,
    });
    expect(summary.changed).toEqual(expect.arrayContaining(['event', 'note', 'task']));
  });

  it('deletes an override Google discarded a page before the series, its links kept on its meeting', async () => {
    const { series, moved, seriesId } = seriesWithExceptions();
    const note = await createNote(scope, { linkedEventId: eventIdOf(moved.externalId) });

    // a cancelled id for an override: Google discarded it, so it goes though a note links to it
    applyEventPage(scope, sourceId, CALENDAR.id, page({ cancelledIds: [moved.externalId] }));
    expect(linkOf(moved.externalId)).toBeUndefined();
    expect(getNote(scope.db, note.id).linkedEventOriginalStart).toEqual(OCCURRENCE_2);

    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [movedSeries(series)] }));

    expect(getNote(scope.db, note.id).linkedEventOriginalStart).toEqual(later(OCCURRENCE_2));
    expect(count(eventsTable)).toBe(1);
    expect(seriesId).toBe(eventIdOf(series.externalId));
  });

  it('moves nothing when only its length or its title changes', async () => {
    const { series, moved, seriesId } = seriesWithExceptions();
    const task = createTask(scope, {
      title: 'Follow up',
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_4,
    });

    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [{ ...series, title: 'Weekly 1:1', endAt: later(series.endAt), updatedAt: V2 }],
      }),
    );

    expect(getTask(scope, task.id).linkedEventOriginalStart).toEqual(OCCURRENCE_4);
    expect(eventRow(moved.externalId).originalStartAt).toEqual(OCCURRENCE_2);
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_2, OCCURRENCE_3]);
  });
});

describe('Sync writes, events — a series whose zone or start moves in Google', () => {
  // Google keeps each exception whose original start the series still has (checked against the
  // live API; the recorded runs are in event-engine.test.ts)
  const OCCURRENCE_4 = new Date(OCCURRENCE_3.getTime() + 7 * 86_400_000);

  it('keeps everything when the zone changes but the times stay the same', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    const cancelled = occurrenceOf(series, OCCURRENCE_3, { cancelled: true });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved, cancelled] }));
    const seriesId = eventIdOf(series.externalId);
    const task = createTask(scope, {
      title: 'Agenda',
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_4,
    });

    // New York to Toronto: the same instants
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, timeZone: 'America/Toronto', updatedAt: V2 }] }),
    );

    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_2, OCCURRENCE_3]);
    expect(getTask(scope, task.id).linkedEventOriginalStart).toEqual(OCCURRENCE_4);
    expect(instanceOf(db, { eventId: seriesId, originalStart: OCCURRENCE_4 }).cancelled).toBe(
      false,
    );
  });

  it('keeps the meetings it still has when its start moves along the same days', async () => {
    const series = seriesItem();
    const cancelled = occurrenceOf(series, OCCURRENCE_2, { cancelled: true });
    const edited = occurrenceOf(series, OCCURRENCE_4, { title: 'Edited' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, cancelled, edited] }));
    const seriesId = eventIdOf(series.externalId);
    const onFirst = await createNote(scope, {
      linkedEventId: seriesId,
      linkedEventOriginalStart: SERIES_START,
    });
    const onEdited = await createNote(scope, { linkedEventId: eventIdOf(edited.externalId) });

    // from Oct 19 instead of Oct 5: Oct 5 and Oct 12 are gone, Oct 26 is still a meeting
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          {
            ...series,
            startAt: OCCURRENCE_3,
            endAt: new Date(OCCURRENCE_3.getTime() + 30 * 60_000),
            updatedAt: V2,
          },
        ],
        cancelledIds: [cancelled.externalId],
      }),
    );

    // the cancellation at a start it no longer has goes; the edit it still has stays
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_4]);
    expect(eventRow(edited.externalId).title).toBe('Edited');
    expect(getNote(scope.db, onEdited.id).linkedEventOriginalStart).toEqual(OCCURRENCE_4);
    // Oct 5 isn't moved onto Oct 19, which was a meeting of its own: it is no longer in the series
    expect(getNote(scope.db, onFirst.id).linkedEventOriginalStart).toEqual(SERIES_START);
    expect(instanceOf(db, { eventId: seriesId, originalStart: SERIES_START })).toMatchObject({
      cancelled: true,
      notInSeries: true,
    });
  });
});

describe('Sync writes, events — a series whose rule changes in Google', () => {
  const OCCURRENCE_4 = new Date(OCCURRENCE_3.getTime() + 7 * 86_400_000);

  function seriesWithExceptions() {
    const series = seriesItem();
    const edited = occurrenceOf(series, OCCURRENCE_2);
    const cancelled = occurrenceOf(series, OCCURRENCE_3, { cancelled: true });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, edited, cancelled] }));
    return { series, edited, cancelled, seriesId: eventIdOf(series.externalId) };
  }

  it('keeps the exceptions the new repeat still has, and drops those it no longer has, as Google does', async () => {
    const { series, edited, cancelled, seriesId } = seriesWithExceptions();
    const note = await createNote(scope, { linkedEventId: eventIdOf(edited.externalId) });

    // every other Monday from Oct 5: Oct 19 (cancelled) is still a meeting, Oct 12 (edited) isn't.
    // Google keeps the cancellation, sending it again, and discards the override
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          { ...series, recurrenceRule: 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', updatedAt: V2 },
          { ...cancelled, updatedAt: V2 },
        ],
        cancelledIds: [edited.externalId],
      }),
    );

    expect(count(eventsTable)).toBe(1);
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_3]);
    // the note's meeting isn't one the series has now
    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_2,
    });
    expect(instanceOf(db, { eventId: seriesId, originalStart: OCCURRENCE_2 })).toMatchObject({
      cancelled: true,
      notInSeries: true,
    });
  });

  it('keeps every exception when the new repeat has all the old meetings', async () => {
    const { series, edited, seriesId } = seriesWithExceptions();
    const note = await createNote(scope, { linkedEventId: eventIdOf(edited.externalId) });

    // Mondays and Wednesdays now: Google discards nothing
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [{ ...series, recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE', updatedAt: V2 }],
      }),
    );

    expect(count(eventsTable)).toBe(2);
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_2, OCCURRENCE_3]);
    expect(getNote(scope.db, note.id).linkedEventOriginalStart).toEqual(OCCURRENCE_2);
    expect(instanceOf(db, { eventId: seriesId, originalStart: OCCURRENCE_2 })).toMatchObject({
      event: { id: eventIdOf(edited.externalId) },
      cancelled: false,
    });
  });

  it('shows a link to a meeting the new repeat no longer has as not in the series', async () => {
    const { series, seriesId } = seriesWithExceptions();
    const task = createTask(scope, {
      title: 'Follow up',
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_4,
    });

    // every other Monday from Oct 5: Oct 26 is no longer one
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          { ...series, recurrenceRule: 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', updatedAt: V2 },
        ],
      }),
    );

    expect(getTask(scope, task.id).linkedEventOriginalStart).toEqual(OCCURRENCE_4);
    expect(instanceOf(db, { eventId: seriesId, originalStart: OCCURRENCE_4 })).toMatchObject({
      cancelled: true,
      notInSeries: true,
    });
  });

  it('keeps the exceptions when only its end changes, and drops an override past the new end', async () => {
    const { series, edited } = seriesWithExceptions();
    const past = occurrenceOf(series, OCCURRENCE_4, { title: 'Past the end' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [past] }));

    // ends before Oct 26: Google discards that override and keeps the rest
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [{ ...series, recurrenceRule: `${WEEKLY};UNTIL=20261025T235959Z`, updatedAt: V2 }],
        cancelledIds: [past.externalId],
      }),
    );

    expect(eventRow(edited.externalId).originalStartAt).toEqual(OCCURRENCE_2);
    expect(await exdatesOf(series.externalId)).toEqual([OCCURRENCE_2, OCCURRENCE_3]);
    expect(linkOf(past.externalId)).toBeUndefined();
  });
});

describe('Sync writes, events — a series split in two', () => {
  // "This and following" from Oct 19: the old series ends before it, and a new one starts there
  // and takes the later exceptions. Ids are opaque: nothing ties the new one's to the old one's
  const OCCURRENCE_4 = new Date(OCCURRENCE_3.getTime() + 7 * 86_400_000);
  const CUT = `${WEEKLY};UNTIL=20261019T035959Z`;
  const MINUTE = 60_000;
  const at = (date: Date, minutes: number) => new Date(date.getTime() + minutes * MINUTE);

  // the new series, from `start` (Oct 19 at 14:00 by default), last changed at `updatedAt`
  function newSeries(overrides: Partial<ExternalEvent> = {}): ExternalEvent {
    const start = overrides.startAt ?? OCCURRENCE_3;
    return seriesItem({
      externalId: `${CALENDAR.id}:q7r2kx9mvd`,
      title: 'Weekly sync (new)',
      startAt: start,
      endAt: at(start, 30),
      updatedAt: V2,
      ...overrides,
    });
  }

  // the series, and a task linked to its fourth occurrence (Oct 26)
  function seriesWithTask() {
    const series = seriesItem();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series] }));
    const oldId = eventIdOf(series.externalId);
    const task = createTask(scope, {
      title: 'Agenda',
      linkedEventId: oldId,
      linkedEventOriginalStart: OCCURRENCE_4,
    });
    return { series, oldId, task };
  }

  it('moves the links from the split on to the new series, and leaves the earlier ones', async () => {
    const series = seriesItem();
    const before = occurrenceOf(series, OCCURRENCE_2, { title: 'Before' });
    const after = occurrenceOf(series, OCCURRENCE_4, { title: 'After' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, before, after] }));
    const oldId = eventIdOf(series.externalId);
    const onBefore = await createNote(scope, { linkedEventId: eventIdOf(before.externalId) });
    const onAfter = await createNote(scope, { linkedEventId: eventIdOf(after.externalId) });
    const atSplit = createTask(scope, {
      title: 'Agenda',
      linkedEventId: oldId,
      linkedEventOriginalStart: OCCURRENCE_3,
    });

    const split = newSeries();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          { ...series, recurrenceRule: CUT, updatedAt: V2 },
          split,
          // the later override, now the new series'
          {
            ...after,
            recurringEventExternalId: split.externalId,
            title: 'Weekly sync (new)',
            updatedAt: V2,
          },
        ],
      }),
    );

    const newId = eventIdOf(split.externalId);
    expect(getNote(scope.db, onBefore.id)).toMatchObject({
      linkedEventId: oldId,
      linkedEventOriginalStart: OCCURRENCE_2,
    });
    expect(getNote(scope.db, onAfter.id)).toMatchObject({
      linkedEventId: newId,
      linkedEventOriginalStart: OCCURRENCE_4,
    });
    expect(getTask(scope, atSplit.id)).toMatchObject({
      linkedEventId: newId,
      linkedEventOriginalStart: OCCURRENCE_3,
    });
    expect(eventRow(after.externalId).seriesId).toBe(newId);
    expect(resolve(db, { eventId: newId, originalStart: OCCURRENCE_4 }).event.id).toBe(
      eventIdOf(after.externalId),
    );
    expect(instanceOf(db, { eventId: newId, originalStart: OCCURRENCE_3 }).cancelled).toBe(false);
  });

  it('moves the links by the time the split changed', () => {
    const { series, task } = seriesWithTask();
    // from Oct 19 at 15:00 instead of 14:00
    const split = newSeries({ startAt: at(OCCURRENCE_3, 60) });
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, recurrenceRule: CUT, updatedAt: V2 }, split] }),
    );

    expect(getTask(scope, task.id)).toMatchObject({
      linkedEventId: eventIdOf(split.externalId),
      linkedEventOriginalStart: at(OCCURRENCE_4, 60),
    });
  });

  it('finds the split when an app sends the new series in an earlier run than the cut', () => {
    const { series, task } = seriesWithTask();
    const split = newSeries({ updatedAt: at(V2, 1) });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [split] }));
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, recurrenceRule: CUT, updatedAt: at(V2, 2) }] }),
    );

    expect(getTask(scope, task.id)).toMatchObject({
      linkedEventId: eventIdOf(split.externalId),
      linkedEventOriginalStart: OCCURRENCE_4,
    });
  });

  it('finds the split when the cut comes in an earlier run than the new series', () => {
    const { series, task } = seriesWithTask();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, recurrenceRule: CUT, updatedAt: V2 }] }),
    );
    const split = newSeries({ updatedAt: at(V2, 3) });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [split] }));

    expect(getTask(scope, task.id)).toMatchObject({
      linkedEventId: eventIdOf(split.externalId),
    });
  });

  it('leaves the links on a series ended long before the new one was made', () => {
    const { series, oldId, task } = seriesWithTask();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, recurrenceRule: CUT, updatedAt: V2 }] }),
    );
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [newSeries({ updatedAt: at(V2, 11) })] }),
    );

    expect(getTask(scope, task.id)).toMatchObject({ linkedEventId: oldId });
    // the series ended before it
    expect(instanceOf(db, { eventId: oldId, originalStart: OCCURRENCE_4 }).cancelled).toBe(true);
  });

  it('moves the links a day on when the new series starts the day after', () => {
    const { series, task } = seriesWithTask();
    // Tuesdays from Oct 20
    const split = newSeries({
      startAt: at(OCCURRENCE_3, 24 * 60),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TU',
    });
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, recurrenceRule: CUT, updatedAt: V2 }, split] }),
    );

    expect(getTask(scope, task.id)).toMatchObject({
      linkedEventId: eventIdOf(split.externalId),
      linkedEventOriginalStart: at(OCCURRENCE_4, 24 * 60),
    });
  });

  it('moves the links a day back when the new series starts the day before', () => {
    const { series, task } = seriesWithTask();
    // Sundays from Oct 18: the series last met on Oct 12 and stopped before Oct 19
    const split = newSeries({
      startAt: at(OCCURRENCE_3, -24 * 60),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=SU',
    });
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, recurrenceRule: CUT, updatedAt: V2 }, split] }),
    );

    expect(getTask(scope, task.id)).toMatchObject({
      linkedEventId: eventIdOf(split.externalId),
      linkedEventOriginalStart: at(OCCURRENCE_4, -24 * 60),
    });
  });

  it("leaves the links when the new series starts on or before the old one's last meeting", () => {
    const { series, oldId, task } = seriesWithTask();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          { ...series, recurrenceRule: CUT, updatedAt: V2 },
          // from Oct 12, when the old series still met
          newSeries({ startAt: OCCURRENCE_2 }),
        ],
      }),
    );

    expect(getTask(scope, task.id)).toMatchObject({ linkedEventId: oldId });
  });

  it('leaves the links when another series was split in the same sitting', () => {
    const { series, oldId, task } = seriesWithTask();
    // a Sunday series, split from Oct 18 to a new one: its new half starts between the Monday
    // series' last meeting (Oct 12) and its next would-be one (Oct 26)
    const SUNDAY = at(SERIES_START, -24 * 60);
    const other = seriesItem({
      externalId: `${CALENDAR.id}:sunday0series`,
      title: 'Sunday review',
      startAt: SUNDAY,
      endAt: at(SUNDAY, 30),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=SU',
    });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [other] }));
    const otherHalf = newSeries({
      externalId: `${CALENDAR.id}:sunday0split`,
      title: 'Sunday review',
      startAt: at(OCCURRENCE_3, -24 * 60),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=SU',
    });

    // the Sunday one split, then the Monday series ended minutes later, in the next run
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          {
            ...other,
            recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20261018T035959Z',
            updatedAt: V2,
          },
          otherHalf,
        ],
      }),
    );
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, recurrenceRule: CUT, updatedAt: at(V2, 3) }] }),
    );

    // the new Sunday series could continue either, so the Monday series' links don't move
    expect(getTask(scope, task.id)).toMatchObject({ linkedEventId: oldId });
  });

  it('leaves the links when the new series starts a week or more after the old one stopped', () => {
    const { series, oldId, task } = seriesWithTask();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          { ...series, recurrenceRule: CUT, updatedAt: V2 },
          // from Oct 26, the old series' next would-be meeting after Oct 19
          newSeries({ startAt: OCCURRENCE_4 }),
        ],
      }),
    );

    expect(getTask(scope, task.id)).toMatchObject({ linkedEventId: oldId });
  });

  it('leaves the links when two new series could continue the old one', () => {
    const { series, oldId, task } = seriesWithTask();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          { ...series, recurrenceRule: CUT, updatedAt: V2 },
          newSeries(),
          newSeries({ externalId: `${CALENDAR.id}:b81nc0w4zt`, startAt: at(OCCURRENCE_3, 120) }),
        ],
      }),
    );

    expect(getTask(scope, task.id)).toMatchObject({ linkedEventId: oldId });
  });

  it('moves the links of an override the provider moved to another series', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2, { title: 'Moved' });
    const other = newSeries({ externalId: `${CALENDAR.id}:other0series`, updatedAt: V1 });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved, other] }));
    const note = await createNote(scope, { linkedEventId: eventIdOf(moved.externalId) });
    const task = createTask(scope, {
      title: 'Agenda',
      linkedEventId: eventIdOf(series.externalId),
      linkedEventOriginalStart: OCCURRENCE_3,
    });

    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [{ ...moved, recurringEventExternalId: other.externalId, updatedAt: V2 }],
      }),
    );

    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: eventIdOf(other.externalId),
      linkedEventOriginalStart: OCCURRENCE_2,
    });
    // the old series wasn't cut, so its other links stay
    expect(getTask(scope, task.id)).toMatchObject({
      linkedEventId: eventIdOf(series.externalId),
    });
  });

  it('keeps the links of an override moved to a series that arrives later', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_4, { title: 'Moved' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved] }));
    const note = await createNote(scope, { linkedEventId: eventIdOf(moved.externalId) });

    const split = newSeries({ updatedAt: at(V2, 30) });
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [{ ...moved, recurringEventExternalId: split.externalId, updatedAt: V2 }],
      }),
    );
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [split] }));

    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: eventIdOf(split.externalId),
      linkedEventOriginalStart: OCCURRENCE_4,
    });
  });
});

describe('Sync writes, events — search rebuild', () => {
  it('rebuilding gives the index sync left: live, updated, cancelled and kept-for-a-note', async () => {
    const live = event({ title: 'Design review', description: 'Agenda' });
    const updated = event({ title: 'Standup' });
    const cancelled = event({ title: 'Lunch' });
    const linked = event({ title: 'Interview' });
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [live, updated, cancelled, linked, series, moved] }),
    );
    await createNote(scope, { linkedEventId: eventIdOf(linked.externalId) });
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [{ ...updated, title: 'Standup moved', updatedAt: V2 }],
        cancelledIds: [cancelled.externalId, linked.externalId],
      }),
    );
    // kept for its note, but no longer searchable
    expect(linkOf(linked.externalId)!.state).toBe(LinkState.REMOVED);
    const synced = syncedEntries();
    expect(synced).toHaveLength(4);

    await rebuildSearch(testScope(db, { notesPath: path.join(workspacePath, 'notes') }));

    expect(syncedEntries()).toEqual(synced);
  });
});

describe('Sync writes, events — search of a repeating event', () => {
  it('indexes an occurrence Google sends only while its text differs from its series', async () => {
    const series = seriesItem();
    // moved, with the series' text, and renamed
    const moved = occurrenceOf(series, OCCURRENCE_2, { title: series.title });
    const renamed = occurrenceOf(series, OCCURRENCE_3, { title: 'Weekly sync – planning' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved, renamed] }));
    const [seriesId, renamedId] = [eventIdOf(series.externalId), eventIdOf(renamed.externalId)];
    expect(searchIds('Weekly').sort()).toEqual([seriesId, renamedId].sort());

    // the series renamed in a later page: the moved occurrence, still "Weekly sync", now differs
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...series, title: 'Team sync', updatedAt: V2 }] }),
    );
    const movedId = eventIdOf(moved.externalId);
    expect(searchIds('Team')).toEqual([seriesId]);
    expect(searchIds('Weekly').sort()).toEqual([movedId, renamedId].sort());

    // the moved occurrence renamed to match: it leaves search, alone in its page
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...moved, title: 'Team sync', updatedAt: V2 }] }),
    );
    expect(searchIds('Team')).toEqual([seriesId]);
    expect(searchIds('Weekly')).toEqual([renamedId]);

    const synced = syncedEntries();
    await rebuildSearch(testScope(db, { notesPath: path.join(workspacePath, 'notes') }));
    expect(syncedEntries()).toEqual(synced);
  });
});

// A disconnect keeps some events as the user's own copies: their links are detached and, with the
// source gone, name no source. Connecting the account again lists them, and they go back to
// syncing, as the provider has them.
describe('Sync writes, events — copies a disconnect kept, connected again', () => {
  // what a disconnect that keeps copies leaves, then a new source for the same account
  function disconnectAndConnectAgain() {
    db.update(externalLinks).set({ state: LinkState.DETACHED }).run();
    const { integrationId } = db
      .delete(externalSources)
      .where(eq(externalSources.id, sourceId))
      .returning()
      .get()!;
    sourceId = db
      .insert(externalSources)
      .values({ integrationId, sourceType: SourceType.EVENTS })
      .returning()
      .get().id;
    applyCalendarList(scope, sourceId, [CALENDAR]);
  }

  it('takes a kept event back as synced, as the provider has it, without a second copy', () => {
    const meeting = event({ title: 'Planning' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [meeting] }));
    const id = eventIdOf(meeting.externalId);
    disconnectAndConnectAgain();
    // changed while it was the user's own
    db.update(eventsTable).set({ title: 'Mine now' }).where(eq(eventsTable.id, id)).run();

    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [meeting] }));

    expect(count(eventsTable)).toBe(1);
    expect(linkOf(meeting.externalId)).toMatchObject({ state: LinkState.SYNCED, eventId: id });
    expect(eventRow(meeting.externalId).title).toBe('Planning');
    // and it follows the provider from then on
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [{ ...meeting, title: 'Planning, moved', updatedAt: V2 }] }),
    );
    expect(eventRow(meeting.externalId).title).toBe('Planning, moved');
  });

  it('takes a kept series back with its occurrences, whichever is listed first', async () => {
    const series = seriesItem();
    const moved = occurrenceOf(series, OCCURRENCE_2);
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series, moved] }));
    const seriesId = eventIdOf(series.externalId);
    const note = await createNote(scope, {
      title: 'On the moved meeting',
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_2,
    });
    disconnectAndConnectAgain();

    // the changed occurrence on a page before its series, then the series with one cancelled
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [moved] }));
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          { ...series, title: 'Renamed in Google', updatedAt: V2 },
          occurrenceOf(series, OCCURRENCE_3, { cancelled: true }),
        ],
      }),
    );

    expect(count(eventsTable)).toBe(2);
    expect(linkOf(series.externalId)).toMatchObject({ state: LinkState.SYNCED, eventId: seriesId });
    expect(linkOf(moved.externalId)).toMatchObject({ state: LinkState.SYNCED });
    expect(eventRow(series.externalId).title).toBe('Renamed in Google');
    expect(eventRow(moved.externalId).seriesId).toBe(seriesId);
    expect(count(eventExceptions)).toBe(1);
    expect(getNote(scope.db, note.id)).toMatchObject({
      linkedEventId: seriesId,
      linkedEventOriginalStart: OCCURRENCE_2,
    });
  });

  it("drops what was done to a kept copy's occurrences while it was the user's own", async () => {
    const meeting = event({
      title: 'Planning',
      startAt: SERIES_START,
      endAt: new Date(SERIES_START.getTime() + 3_600_000),
    });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [meeting] }));
    const id = eventIdOf(meeting.externalId);
    disconnectAndConnectAgain();
    // made weekly, with one meeting changed and one cancelled
    db.update(calendars).set({ sourceId: null }).where(eq(calendars.id, calendarId)).run();
    updateEvent(scope, id, { recurrenceRule: WEEKLY });
    updateOccurrence(scope, { seriesId: id, originalStartAt: OCCURRENCE_2 }, 'this', {
      title: 'Changed by me',
    });
    deleteOccurrence(scope, { seriesId: id, originalStartAt: OCCURRENCE_3 }, 'this');
    applyCalendarList(scope, sourceId, [CALENDAR]);

    // Google still has the one meeting
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [meeting] }));

    expect(await visibleTitles()).toEqual(['Planning']);
    expect(count(eventsTable)).toBe(1);
    expect(count(eventExceptions)).toBe(0);
    expect(eventRow(meeting.externalId)).toMatchObject({ recurrenceRule: null, seriesId: null });
    expect(searchIds('Changed')).toEqual([]);
  });

  it("keeps the provider's cancelled occurrence listed before its kept series", () => {
    const series = seriesItem();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series] }));
    const seriesId = eventIdOf(series.externalId);
    disconnectAndConnectAgain();
    // cancelled by the user while it was theirs
    db.insert(eventExceptions).values({ seriesId, originalStartAt: OCCURRENCE_2 }).run();

    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [occurrenceOf(series, OCCURRENCE_3, { cancelled: true })] }),
    );
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [series] }));

    expect(
      db
        .select({ at: eventExceptions.originalStartAt })
        .from(eventExceptions)
        .all()
        .map((row) => row.at),
    ).toEqual([OCCURRENCE_3]);
  });
});

describe('Sync writes, events — removal', () => {
  it('deletes a cancelled event nothing links to, and drops it from search', () => {
    const item = event({ title: 'Lunch' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ cancelledIds: [item.externalId] }),
    );

    expect(summary).toEqual({ inserted: 0, updated: 0, removed: 1, changed: ['event'] });
    expect(count(eventsTable)).toBe(0);
    expect(count(externalLinks)).toBe(0);
    expect(searchIds('Lunch')).toEqual([]);
  });

  it('keeps a cancelled event a note links to: hidden from the calendar, resolvable by id', async () => {
    const item = event({ title: 'Kickoff' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    const id = eventIdOf(item.externalId);
    const note = await createNote(scope, { title: 'Kickoff notes', linkedEventId: id });

    applyEventPage(scope, sourceId, CALENDAR.id, page({ cancelledIds: [item.externalId] }));

    expect(linkOf(item.externalId)).toMatchObject({ state: LinkState.REMOVED });
    expect(linkOf(item.externalId)!.removedAt).not.toBeNull();
    expect(await visibleTitles()).toEqual([]);
    expect(getEvent(db, id)).toMatchObject({
      title: 'Kickoff',
      external: { state: LinkState.REMOVED },
    });
    expect(getNote(scope.db, note.id).linkedEventId).toBe(id);
    // out of search, like any event out of scope
    expect(searchIds('Kickoff')).not.toContain(id);
  });

  it('keeps a cancelled event a task links to', async () => {
    const item = event();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    createTask(scope, {
      title: 'Follow up',
      dueDate: parseDateString('2026-10-20'),
      linkedEventId: eventIdOf(item.externalId),
    });

    applyEventPage(scope, sourceId, CALENDAR.id, page({ cancelledIds: [item.externalId] }));

    expect(linkOf(item.externalId)!.state).toBe(LinkState.REMOVED);
  });

  it('restores a kept event that comes back', async () => {
    const item = event({ title: 'Kickoff' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    await createNote(scope, { linkedEventId: eventIdOf(item.externalId) });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ cancelledIds: [item.externalId] }));

    // the same updatedAt: a removed link is restored whatever the time says
    const summary = applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));

    expect(summary).toMatchObject({ updated: 1 });
    expect(linkOf(item.externalId)).toMatchObject({ state: LinkState.SYNCED, removedAt: null });
    expect(await visibleTitles()).toEqual(['Kickoff']);
  });

  it('ignores ids it does not mirror, and ones already removed', async () => {
    const item = event();
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [item] }));
    await createNote(scope, { linkedEventId: eventIdOf(item.externalId) });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ cancelledIds: [item.externalId] }));

    const summary = applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ cancelledIds: [item.externalId, `${CALENDAR.id}:never-seen`] }),
    );

    expect(summary).toEqual({ inserted: 0, updated: 0, removed: 0, changed: [] });
  });
});

// SQLite refuses a statement with more than 32,766 bound parameters. A deselected calendar's
// clean-up runs with the first page of every run, so failing on it stopped the account syncing.
describe("Sync writes, events — past SQLite's parameter limit", () => {
  const MANY = 33_000;
  function seed() {
    const items = Array.from({ length: MANY }, () => event());
    for (let i = 0; i < MANY; i += 500) {
      applyEventPage(scope, sourceId, CALENDAR.id, page({ events: items.slice(i, i + 500) }));
    }
    expect(count(eventsTable)).toBe(MANY);
  }

  it('removes the events of a deselected calendar', () => {
    seed();
    removeCalendarEvents(scope, sourceId, calendarId);
    expect(count(eventsTable)).toBe(0);
  }, 240_000);

  it('sweeps the events a full pass no longer lists', () => {
    seed();
    const startedAt = new Date(Date.now() + 60_000);
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ fullPass: { startedAt, from: new Date('2026-09-01T00:00:00Z'), last: true } }),
    );
    expect(count(eventsTable)).toBe(0);
  }, 240_000);
});

describe('Sync writes, events — removeCalendarEvents', () => {
  it("removes one calendar's events by the removal rule, and forgets what was parked for it", async () => {
    const lunch = event({ title: 'Lunch' });
    const kickoff = event({ title: 'Kickoff' });
    const series = seriesItem();
    const standup = event({ calendarId: OTHER_CALENDAR.id, title: 'Standup' });
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({
        events: [
          lunch,
          kickoff,
          series,
          occurrenceOf(seriesItem(), OCCURRENCE_3, { cancelled: true }),
        ],
      }),
    );
    db.insert(calendars)
      .values({ sourceId, externalId: OTHER_CALENDAR.id, name: OTHER_CALENDAR.name })
      .run();
    applyEventPage(scope, sourceId, OTHER_CALENDAR.id, page({ events: [standup] }));
    await createNote(scope, { linkedEventId: eventIdOf(kickoff.externalId) });
    expect(count(externalEventExceptions)).toBe(1);

    const summary = removeCalendarEvents(scope, sourceId, calendarId);

    expect(summary).toEqual({ inserted: 0, updated: 0, removed: 3, changed: ['event'] });
    expect(linkOf(lunch.externalId)).toBeUndefined();
    expect(linkOf(series.externalId)).toBeUndefined();
    expect(linkOf(kickoff.externalId)!.state).toBe(LinkState.REMOVED);
    expect(linkOf(standup.externalId)!.state).toBe(LinkState.SYNCED);
    expect(count(externalEventExceptions)).toBe(0);
    expect(await visibleTitles()).toEqual(['Standup']);
  });

  it("refuses a calendar that is not this source's", () => {
    expect(() => removeCalendarEvents(scope, sourceId, 'cal_default' as CalendarId)).toThrow(
      NotFoundError,
    );
  });
});

describe('Sync writes, events — applyCalendarList', () => {
  it("brings the source's rows up to date, keeping selection and visibility", () => {
    db.update(calendars)
      .set({ name: 'Old name', visible: false })
      .where(eq(calendars.id, calendarId))
      .run();

    const summary = applyCalendarList(scope, sourceId, [CALENDAR]);

    expect(summary).toEqual({ inserted: 0, updated: 0, removed: 0, changed: ['calendar'] });
    expect(calendarRow(CALENDAR.id)).toMatchObject({
      name: CALENDAR.name,
      color: CALENDAR.color,
      timeZone: CALENDAR.timeZone,
      isPrimary: true,
      selected: true,
      visible: false,
    });
    // unchanged: nothing to tell the renderer
    expect(applyCalendarList(scope, sourceId, [CALENDAR]).changed).toEqual([]);
  });

  it('inserts a calendar it has not seen unselected, and keeps one no longer listed', () => {
    applyCalendarList(scope, sourceId, [OTHER_CALENDAR]);

    expect(calendarRow(OTHER_CALENDAR.id)).toMatchObject({
      name: 'Team',
      color: '#42d692',
      timeZone: 'Europe/London',
      isPrimary: false,
      selected: false,
      visible: true,
    });
    expect(calendarRow(CALENDAR.id)).toBeDefined();
  });

  it("selects the primary calendar on a source's first listing only", () => {
    db.delete(calendars).where(eq(calendars.sourceId, sourceId)).run();

    applyCalendarList(scope, sourceId, [CALENDAR, OTHER_CALENDAR]);
    expect(calendarRow(CALENDAR.id)!.selected).toBe(true);
    expect(calendarRow(OTHER_CALENDAR.id)!.selected).toBe(false);

    // a primary calendar that appears later starts unselected, like any other
    const another = { ...CALENDAR, id: 'grace@example.com' };
    applyCalendarList(scope, sourceId, [CALENDAR, OTHER_CALENDAR, another]);
    expect(calendarRow(another.id)!.selected).toBe(false);
  });
});

describe('Sync writes, events — removeDeselectedCalendars', () => {
  it('removes the events of every unselected calendar still in use', async () => {
    db.insert(calendars)
      .values({ sourceId, externalId: OTHER_CALENDAR.id, name: OTHER_CALENDAR.name })
      .run();
    const lunch = event({ title: 'Lunch' });
    const kickoff = event({ title: 'Kickoff' });
    const standup = event({ calendarId: OTHER_CALENDAR.id, title: 'Standup' });
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [lunch, kickoff] }));
    applyEventPage(scope, sourceId, OTHER_CALENDAR.id, page({ events: [standup] }));
    await createNote(scope, { linkedEventId: eventIdOf(kickoff.externalId) });
    db.update(calendars).set({ selected: false }).where(eq(calendars.id, calendarId)).run();

    const removed = removeDeselectedCalendars(scope, sourceId);

    expect(removed).toEqual({ inserted: 0, updated: 0, removed: 2, changed: ['event'] });
    expect(linkOf(lunch.externalId)).toBeUndefined();
    expect(linkOf(kickoff.externalId)!.state).toBe(LinkState.REMOVED);
    // the selected calendar's events stay
    expect(linkOf(standup.externalId)!.state).toBe(LinkState.SYNCED);

    // done: the kept event's link is removed, so there is nothing left to remove
    expect(removeDeselectedCalendars(scope, sourceId).removed).toBe(0);
  });

  it("forgets how far back a removed calendar's history was fetched", () => {
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [event()] }));
    const loaded = new Date('2024-01-01T00:00:00.000Z');
    db.update(calendars)
      .set({ selected: false, historyLoadedFrom: loaded })
      .where(eq(calendars.id, calendarId))
      .run();

    removeDeselectedCalendars(scope, sourceId);

    const row = db.select().from(calendars).where(eq(calendars.id, calendarId)).get()!;
    expect(row.historyLoadedFrom).toBeNull();
  });

  it('forgets what is parked for an unselected calendar with no events', () => {
    const series = seriesItem();
    applyEventPage(
      scope,
      sourceId,
      CALENDAR.id,
      page({ events: [occurrenceOf(series, OCCURRENCE_2, { cancelled: true })] }),
    );
    expect(count(externalEventExceptions)).toBe(1);
    db.update(calendars).set({ selected: false }).where(eq(calendars.id, calendarId)).run();

    removeDeselectedCalendars(scope, sourceId);
    expect(count(externalEventExceptions)).toBe(0);
  });

  it('leaves selected calendars, and unselected ones with nothing to remove, alone', () => {
    applyEventPage(scope, sourceId, CALENDAR.id, page({ events: [event()] }));
    db.insert(calendars)
      .values({ sourceId, externalId: OTHER_CALENDAR.id, name: 'Team', selected: false })
      .run();

    expect(removeDeselectedCalendars(scope, sourceId)).toEqual({
      inserted: 0,
      updated: 0,
      removed: 0,
      changed: [],
    });
    expect(count(eventsTable)).toBe(1);
  });
});
