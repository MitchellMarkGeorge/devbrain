import { SyncStateManager } from '../../sync/sync-state';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { CalendarId, ExternalSourceId, IntegrationId } from '@common/ids';
import {
  externalEventExceptions,
  externalLinks,
  externalSources,
  integrations,
} from '@main/db/schema/integrations';
import { events as eventsTable } from '@main/db/schema/events';
import { calendars } from '@main/db/schema/calendars';
import { createDb } from '../utils';
import { FakeCipher } from '../__mocks__/fake-cipher';
import { eventsPage, scriptedFetch } from '../integrations/google-calendar/fake-fetch';
import { jsonResponse } from '../integrations/linear/fake-fetch';
import calendarListFixture from '../integrations/fixtures/google-calendar/calendar-list.json';
import primaryFixture from '../integrations/fixtures/google-calendar/primary-calendar.json';
import userInfoFixture from '../integrations/fixtures/google-calendar/userinfo.json';
import timedFixture from '../integrations/fixtures/google-calendar/event-timed.json';
import allDayFixture from '../integrations/fixtures/google-calendar/event-all-day.json';
import seriesFixture from '../integrations/fixtures/google-calendar/event-recurring-series.json';
import cancelledInstanceFixture from '../integrations/fixtures/google-calendar/event-cancelled-instance.json';
import modifiedInstanceFixture from '../integrations/fixtures/google-calendar/event-modified-instance.json';
import declinedFixture from '../integrations/fixtures/google-calendar/event-declined.json';
import meetFixture from '../integrations/fixtures/google-calendar/event-meet-link.json';
import cancelledFixture from '../integrations/fixtures/google-calendar/event-cancelled.json';
import expiredFixture from '../integrations/fixtures/google-calendar/error-sync-token-expired.json';
import insufficientScopeFixture from '../integrations/fixtures/google-calendar/error-insufficient-scope.json';
import rateLimitedFixture from '../integrations/fixtures/google-calendar/error-rate-limited.json';
import forbiddenFixture from '../integrations/fixtures/google-calendar/error-forbidden.json';
import recordedBefore from '../integrations/fixtures/google-calendar/recorded/series-time-change-before.json';
import recordedAfter from '../integrations/fixtures/google-calendar/recorded/series-time-change-after.json';
import splitBefore from '../integrations/fixtures/google-calendar/recorded/series-split-before.json';
import splitAfter from '../integrations/fixtures/google-calendar/recorded/series-split-after.json';
import shortenedBefore from '../integrations/fixtures/google-calendar/recorded/series-shortened-before.json';
import shortenedAfter from '../integrations/fixtures/google-calendar/recorded/series-shortened-after.json';
import zoneChangeBefore from '../integrations/fixtures/google-calendar/recorded/series-zone-change-before.json';
import zoneChangeAfter from '../integrations/fixtures/google-calendar/recorded/series-zone-change-after.json';
import startLaterBefore from '../integrations/fixtures/google-calendar/recorded/series-start-later-before.json';
import startLaterAfter from '../integrations/fixtures/google-calendar/recorded/series-start-later-after.json';
import everyOtherWeekBefore from '../integrations/fixtures/google-calendar/recorded/series-every-other-week-before.json';
import everyOtherWeekAfter from '../integrations/fixtures/google-calendar/recorded/series-every-other-week-after.json';
import noRepeatBefore from '../integrations/fixtures/google-calendar/recorded/series-no-repeat-before.json';
import noRepeatAfter from '../integrations/fixtures/google-calendar/recorded/series-no-repeat-after.json';
import splitTimeBefore from '../integrations/fixtures/google-calendar/recorded/series-split-time-before.json';
import splitTimeAfter from '../integrations/fixtures/google-calendar/recorded/series-split-time-after.json';
import splitDayBefore from '../integrations/fixtures/google-calendar/recorded/series-split-day-before.json';
import splitDayAfter from '../integrations/fixtures/google-calendar/recorded/series-split-day-after.json';
import splitAllDayBefore from '../integrations/fixtures/google-calendar/recorded/series-split-all-day-before.json';
import splitAllDayAfter from '../integrations/fixtures/google-calendar/recorded/series-split-all-day-after.json';
import { TaskService } from '../../tasks/service';
import { instanceOf } from '../../events/refs';
import { eventExceptions } from '@main/db/schema/events';
import { SyncEngine } from '../../sync/engine';
import { SyncWriter } from '../../sync/writer';
import { SyncMode, SyncRunOutcome, SyncSkipReason } from '../../sync/types';
import { EVENT_HISTORY_WINDOW_MS } from '../../sync/constants';
import { SearchService } from '../../search/service';
import { EventService } from '../../events/service';
import { NoteService } from '../../notes/service';
import { CredentialStore } from '../../integrations/credential-store';
import { IntegrationService } from '../../integrations/service';
import { OAuthClient } from '../../integrations/oauth/types';
import { createGoogleCalendarProvider } from '../../integrations/providers/google-calendar';
import { Provider } from '../../integrations/providers/provider';
import { ProviderRegistry } from '../../integrations/providers/registry';
import {
  EventResponse,
  IntegrationStatus,
  LinkState,
  Provider as ProviderId,
  SourceType,
} from '@common/types';
import { ExternalReadOnlyError, IntegrationAuthError } from '../../shared/errors';
import { GoogleApiError } from '../../integrations/providers/google-calendar/client';
import { CalendarService } from '../../calendars/service';
import { MIRRORED_EVENT_TYPES } from '../../integrations/providers/google-calendar/requests';
import { toDateString } from '@common/dates';

const PRIMARY = 'ada@example.com';
const TEAM = 'c_team0123456789@group.calendar.google.com';
const NOW = new Date('2026-10-09T12:00:00Z');
const TIME_MIN = new Date(NOW.getTime() - EVENT_HISTORY_WINDOW_MS).toISOString();
const CALENDARS = { body: calendarListFixture };
const LOGGER = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

let db: BetterSQLite3Database;
let workspacePath: string;
let fetch: ReturnType<typeof scriptedFetch>;
let service: IntegrationService;
let engine: SyncEngine;
// the time the provider, the writer and the engine read; NOW unless a test moves it
let clock: Date;
const now = () => clock;
// what engine was built with, so a test can build one with a lower page cap
let engineOptions: ConstructorParameters<typeof SyncEngine>[1];
let events: EventService;
let notes: NoteService;
let integrationId: IntegrationId;
let sourceId: ExternalSourceId;
let writer: SyncWriter;
let calendarService: CalendarService;
// what connecting alone asked Google for and stored, before setup lists the calendars
let connectRequests: string[];
let calendarsAfterConnect: number;

// an OAuth client that skips the browser and hands out a token that never expires
const oauth: OAuthClient = {
  authorize: async (config) => ({
    tokens: {
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresAt: null,
      scopes: config.scopes,
    },
    finish: () => {},
  }),
  refresh: async () => {
    throw new Error('not refreshed in these tests');
  },
  revoke: async () => {},
};

// Connecting asks for the account (its subject id, then its email from the primary calendar) and
// stores no calendars. Setup then stores a first listing, as a source's first run does, which
// selects the primary one, so every test starts with the calendar rows in place.
async function setup() {
  fetch = scriptedFetch([{ body: userInfoFixture }, { body: primaryFixture }, CALENDARS]);
  clock = NOW;
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-event-engine-'));
  const provider = createGoogleCalendarProvider({
    fetch,
    now,
    client: { clientId: 'id', clientSecret: 'secret' },
  });
  const providers: ProviderRegistry = new Map<ProviderId, Provider>([[provider.id, provider]]);
  const credentials = new CredentialStore(db, { cipher: new FakeCipher() });
  const search = new SearchService(db, workspacePath);
  writer = new SyncWriter(db, search, now);
  service = new IntegrationService(db, { credentials, providers, oauth });
  calendarService = new CalendarService(db);
  engineOptions = {
    integrations: service,
    syncState: new SyncStateManager(db),
    writer,
    logger: LOGGER,
    now,
  };
  engine = new SyncEngine(db, engineOptions);
  events = new EventService(db);
  notes = new NoteService(db, workspacePath);

  const integration = await service.connectWithOAuth(ProviderId.GOOGLE_CALENDAR);
  integrationId = integration.id;
  sourceId = integration.sources[0].id;
  connectRequests = fetch.requests.map((request) => request.url.pathname);
  calendarsAfterConnect = calendarRows().length;
  writer.applyCalendarList(
    sourceId,
    await provider.calendars!.listCalendars({ authorization: 'Bearer access-1' }),
  );
}

function script(...steps: Parameters<typeof scriptedFetch>[0]) {
  fetch.requests.length = 0;
  fetch.steps.push(...steps);
}

function sourceRow() {
  return db.select().from(externalSources).where(eq(externalSources.id, sourceId)).get()!;
}

function linkOf(calendarId: string, eventId: string) {
  return db
    .select()
    .from(externalLinks)
    .where(
      and(
        eq(externalLinks.sourceId, sourceId),
        eq(externalLinks.externalId, `${calendarId}:${eventId}`),
      ),
    )
    .get();
}

function eventCount(): number {
  return db
    .select({ n: sql<number>`count(*)` })
    .from(eventsTable)
    .get()!.n;
}

// the events requests of the last run, as calendar id and query parameters
function eventRequests() {
  return fetch.requests
    .filter((request) => request.url.pathname.endsWith('/events'))
    .map((request) => ({
      calendarId: decodeURIComponent(request.url.pathname.split('/').at(-2)!),
      // eventTypes repeats, which an object cannot hold; its value is checked on its own
      params: Object.fromEntries(
        [...request.url.searchParams].filter(([key]) => key !== 'eventTypes'),
      ),
      eventTypes: request.url.searchParams.getAll('eventTypes'),
    }))
    .map(({ eventTypes, ...request }) => {
      expect(eventTypes).toEqual(MIRRORED_EVENT_TYPES);
      return request;
    });
}

// what the calendar view gets: each event's title, rule and exdates
async function visible() {
  const listed = await events.listForCalendar(
    new Date('2026-09-01T00:00:00Z'),
    new Date('2027-01-01T00:00:00Z'),
  );
  return listed
    .map(({ title, recurrenceRule, exdates }) => ({ title, recurrenceRule, exdates }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

// a calendar's row id, by its Google id
function calendarIdOf(externalId: string): CalendarId {
  return db
    .select()
    .from(calendars)
    .where(and(eq(calendars.sourceId, sourceId), eq(calendars.externalId, externalId)))
    .get()!.id;
}

// the source's calendar rows, by Google id and whether each is selected
function calendarRows() {
  return db
    .select({ externalId: calendars.externalId, selected: calendars.selected })
    .from(calendars)
    .where(eq(calendars.sourceId, sourceId))
    .all();
}

// the Google ids of the source's selected calendars: the primary first, then by name
function selected(): string[] {
  return db
    .select({ externalId: calendars.externalId })
    .from(calendars)
    .where(and(eq(calendars.sourceId, sourceId), eq(calendars.selected, true)))
    .orderBy(desc(calendars.isPrimary), asc(calendars.name))
    .all()
    .map((row) => row.externalId!);
}

// selects exactly these calendars, by Google id, as the calendar picker would
async function choose(...externalIds: string[]) {
  for (const row of db.select().from(calendars).where(eq(calendars.sourceId, sourceId)).all()) {
    const wanted = externalIds.includes(row.externalId!);
    if (row.selected !== wanted) calendarService.setSelected(row.id, wanted);
  }
}

const SERIES_RULE = 'RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=MO';
// the cancelled (19 Oct) and moved (26 Oct) occurrences of the weekly series, 10:00 New York
const CANCELLED_OCCURRENCE = new Date('2026-10-19T14:00:00Z');
const MOVED_OCCURRENCE = new Date('2026-10-26T14:00:00Z');

const FULL = { singleEvents: 'false', showDeleted: 'true', maxResults: '250' };

beforeEach(setup);

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('Google Calendar sync — connect', () => {
  it('connects through OAuth, asking only for the account', async () => {
    const integration = service.getById(integrationId);
    expect(integration).toMatchObject({
      provider: ProviderId.GOOGLE_CALENDAR,
      accountLabel: PRIMARY,
      status: IntegrationStatus.CONNECTED,
      sources: [{ sourceType: SourceType.EVENTS, enabled: true }],
    });
    // the calendars are left to the events source: listed when it is first used
    expect(connectRequests).toEqual(['/v1/userinfo', '/calendar/v3/users/me/calendarList/primary']);
    expect(calendarsAfterConnect).toBe(0);
    // the selection is in calendars, not in the source's config
    expect(sourceRow().config).toEqual({});
    expect(fetch.requests[0].headers.authorization).toBe('Bearer access-1');
    // the subject id, which survives a change of email
    const row = db.select().from(integrations).where(eq(integrations.id, integrationId)).get()!;
    expect(row.accountId).toBe(userInfoFixture.sub);
  });
});

describe('Google Calendar sync — initial and incremental', () => {
  it('lists the calendars on the first run of a source that has none, selecting the primary', async () => {
    db.delete(calendars).where(eq(calendars.sourceId, sourceId)).run();
    // one listing, at the start of the run, stores the calendars and gives the run its own
    script(CALENDARS, { body: eventsPage([timedFixture], { nextSyncToken: 'sync-1' }) });

    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({
      outcome: SyncRunOutcome.COMPLETED,
      inserted: 1,
      changed: ['calendar', 'event'],
    });
    expect(fetch.requests).toHaveLength(2);
    expect(calendarRows()).toEqual([
      { externalId: PRIMARY, selected: true },
      { externalId: TEAM, selected: false },
      { externalId: 'en.usa#holiday@group.v.calendar.google.com', selected: false },
    ]);
    expect(eventRequests()).toEqual([
      { calendarId: PRIMARY, params: { ...FULL, timeMin: TIME_MIN } },
    ]);
  });

  it('mirrors every fixture on the initial sync and stores the sync token', async () => {
    script(CALENDARS, {
      body: eventsPage([timedFixture, allDayFixture, seriesFixture, declinedFixture, meetFixture], {
        nextSyncToken: 'sync-1',
      }),
    });

    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({
      outcome: SyncRunOutcome.COMPLETED,
      mode: SyncMode.INITIAL,
      pages: 1,
      inserted: 5,
      changed: ['event'],
    });
    expect(eventRequests()).toEqual([
      { calendarId: PRIMARY, params: { ...FULL, timeMin: TIME_MIN } },
    ]);
    expect(sourceRow().cursor).toEqual({
      calendars: { [PRIMARY]: { syncToken: 'sync-1', pageToken: null } },
    });
    expect(sourceRow().initialSyncCompletedAt).toEqual(NOW);

    const offsite = events.getById(linkOf(PRIMARY, allDayFixture.id)!.eventId!);
    expect(offsite).toMatchObject({
      calendarId: calendarIdOf(PRIMARY),
      allDay: true,
      startDate: '2026-10-14',
      endDate: '2026-10-16',
      startAt: new Date(2026, 9, 14),
    });
    const meet = events.getById(linkOf(PRIMARY, meetFixture.id)!.eventId!);
    expect(meet).toMatchObject({
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      response: EventResponse.TENTATIVE,
    });
    expect(events.getById(linkOf(PRIMARY, declinedFixture.id)!.eventId!)).toMatchObject({
      response: EventResponse.DECLINED,
    });
    expect(events.getById(linkOf(PRIMARY, seriesFixture.id)!.eventId!)).toMatchObject({
      timeZone: 'America/New_York',
      recurrenceRule: SERIES_RULE,
    });
  });

  it('sends only the sync token on the next run', async () => {
    script(CALENDARS, { body: eventsPage([timedFixture], { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);

    script(CALENDARS, {
      body: eventsPage(
        [{ ...timedFixture, summary: 'Design review v2', updated: '2026-10-08T09:00:00Z' }],
        {
          nextSyncToken: 'sync-2',
        },
      ),
    });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ mode: SyncMode.INCREMENTAL, updated: 1 });
    expect(eventRequests()).toEqual([
      { calendarId: PRIMARY, params: { ...FULL, syncToken: 'sync-1' } },
    ]);
    expect((await visible()).map((event) => event.title)).toEqual(['Design review v2']);
    expect(sourceRow().cursor).toEqual({
      calendars: { [PRIMARY]: { syncToken: 'sync-2', pageToken: null } },
    });
  });

  it('commits page by page, resuming a full pass from its page token', async () => {
    script(
      CALENDARS,
      { body: eventsPage([timedFixture], { nextPageToken: 'page-2' }) },
      { error: new TypeError('fetch failed') },
    );
    const failed = await engine.runSource(sourceId);
    expect(failed).toMatchObject({ outcome: SyncRunOutcome.FAILED, pages: 1, inserted: 1 });

    // every run lists the calendars afresh, a resumed one too, then picks up the page token
    script(CALENDARS, { body: eventsPage([allDayFixture], { nextSyncToken: 'sync-1' }) });
    const resumed = await engine.runSource(sourceId);

    expect(resumed).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, mode: SyncMode.INITIAL });
    expect(fetch.requests).toHaveLength(2);
    expect(eventRequests()[0].params).toEqual({ ...FULL, timeMin: TIME_MIN, pageToken: 'page-2' });
    expect(eventCount()).toBe(2);
  });

  it('resyncs a calendar fully on 410, with no duplicate rows and linked notes intact', async () => {
    script(CALENDARS, {
      body: eventsPage([timedFixture, seriesFixture, cancelledInstanceFixture], {
        nextSyncToken: 'sync-1',
      }),
    });
    await engine.runSource(sourceId);
    const eventId = linkOf(PRIMARY, timedFixture.id)!.eventId!;
    const note = await notes.createNote({ title: 'Review notes', linkedEventId: eventId });
    const series = events.getById(linkOf(PRIMARY, seriesFixture.id)!.eventId!);

    script(
      CALENDARS,
      { status: 410, body: expiredFixture },
      {
        body: eventsPage([timedFixture, seriesFixture, cancelledInstanceFixture], {
          nextSyncToken: 'sync-fresh',
        }),
      },
    );
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, inserted: 0 });
    expect(eventRequests()).toEqual([
      { calendarId: PRIMARY, params: { ...FULL, syncToken: 'sync-1' } },
      { calendarId: PRIMARY, params: { ...FULL, timeMin: TIME_MIN } },
    ]);
    expect(eventCount()).toBe(2);
    expect(linkOf(PRIMARY, timedFixture.id)!.eventId).toBe(eventId);
    expect(notes.getById(note.id).linkedEventId).toBe(eventId);
    expect(events.getById(series.id)).toMatchObject({
      recurrenceRule: series.recurrenceRule,
      exdates: [CANCELLED_OCCURRENCE],
    });
    expect(sourceRow().cursor).toEqual({
      calendars: { [PRIMARY]: { syncToken: 'sync-fresh', pageToken: null } },
    });
  });
});

describe('Google Calendar sync — what a full pass no longer lists', () => {
  // an hour after the first sync, when the 410 comes
  const LATER = new Date(NOW.getTime() + 60 * 60 * 1000);
  const LATER_TIME_MIN = new Date(LATER.getTime() - EVENT_HISTORY_WINDOW_MS).toISOString();

  // a first full pass of these events, then, an hour later, a 410 on the next run's sync token, so
  // the calendar starts a full pass again; returns the next run's steps after the 410
  async function syncThenExpire(...items: unknown[]) {
    script(CALENDARS, { body: eventsPage(items, { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);
    clock = LATER;
    return (...pages: Parameters<typeof scriptedFetch>[0]) =>
      script(CALENDARS, { status: 410, body: expiredFixture }, ...pages);
  }

  it('removes an event the full pass after a 410 does not list', async () => {
    const expire = await syncThenExpire(timedFixture, declinedFixture);

    // timedFixture is unchanged, so only its link's lastSyncedAt moves, on the pass's last page
    expire({ body: eventsPage([timedFixture], { nextSyncToken: 'sync-fresh' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, removed: 1 });
    expect(linkOf(PRIMARY, declinedFixture.id)).toBeUndefined();
    expect(linkOf(PRIMARY, timedFixture.id)).toMatchObject({
      state: LinkState.SYNCED,
      lastSyncedAt: LATER,
    });
    expect((await visible()).map((event) => event.title)).toEqual(['Design review']);
    // the pass's start goes with the pass
    expect(sourceRow().cursor).toEqual({
      calendars: { [PRIMARY]: { syncToken: 'sync-fresh', pageToken: null } },
    });
  });

  it('keeps an event the full pass lists but cannot read, as it was', async () => {
    const expire = await syncThenExpire(timedFixture, declinedFixture);
    const before = events.getById(linkOf(PRIMARY, declinedFixture.id)!.eventId!);

    // listed with no end time, so it fails validation and is skipped
    const unreadable = { ...declinedFixture, summary: 'Renamed', end: undefined };
    expire({ body: eventsPage([timedFixture, unreadable], { nextSyncToken: 'sync-fresh' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, skipped: 1, removed: 0 });
    expect(linkOf(PRIMARY, declinedFixture.id)).toMatchObject({
      state: LinkState.SYNCED,
      lastSyncedAt: LATER,
    });
    expect(events.getById(before.id)).toMatchObject({ title: before.title });
  });

  it('keeps an event a note links to, hidden, when the full pass does not list it', async () => {
    const expire = await syncThenExpire(timedFixture);
    const eventId = linkOf(PRIMARY, timedFixture.id)!.eventId!;
    const note = await notes.createNote({ title: 'Review notes', linkedEventId: eventId });

    expire({ body: eventsPage([], { nextSyncToken: 'sync-fresh' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, removed: 1 });
    expect(await visible()).toEqual([]);
    expect(events.getById(eventId)).toMatchObject({
      title: 'Design review',
      external: { state: LinkState.REMOVED },
    });
    expect(notes.getById(note.id).linkedEventId).toBe(eventId);
  });

  it('removes only what none of the pages of a full pass list', async () => {
    const expire = await syncThenExpire(timedFixture, declinedFixture, meetFixture, allDayFixture);

    expire(
      { body: eventsPage([timedFixture], { nextPageToken: 'page-2' }) },
      { body: eventsPage([meetFixture], { nextPageToken: 'page-3' }) },
      { body: eventsPage([], { nextSyncToken: 'sync-fresh' }) },
    );
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, pages: 3, removed: 2 });
    expect(linkOf(PRIMARY, declinedFixture.id)).toBeUndefined();
    expect(linkOf(PRIMARY, allDayFixture.id)).toBeUndefined();
    expect(eventCount()).toBe(2);
  });

  it('removes nothing until a full pass cut short is resumed to its end', async () => {
    const expire = await syncThenExpire(timedFixture, declinedFixture, allDayFixture);

    // the pass's first page commits, then the run fails
    expire(
      { body: eventsPage([timedFixture], { nextPageToken: 'page-2' }) },
      { error: new TypeError('fetch failed') },
    );
    const failed = await engine.runSource(sourceId);
    expect(failed).toMatchObject({ outcome: SyncRunOutcome.FAILED, pages: 1, removed: 0 });
    expect(eventCount()).toBe(3);
    // the pass's start is kept for the run that resumes it
    expect(sourceRow().cursor).toEqual({
      calendars: {
        [PRIMARY]: {
          syncToken: null,
          pageToken: 'page-2',
          timeMin: LATER_TIME_MIN,
          startedAt: LATER.toISOString(),
        },
      },
      pending: [PRIMARY],
    });

    // the next run, a day later, resumes the same pass; what its first page listed counts as listed
    clock = new Date(LATER.getTime() + 24 * 60 * 60 * 1000);
    script(CALENDARS, { body: eventsPage([allDayFixture], { nextSyncToken: 'sync-fresh' }) });
    const resumed = await engine.runSource(sourceId);

    expect(eventRequests()[0].params).toEqual({
      ...FULL,
      timeMin: LATER_TIME_MIN,
      pageToken: 'page-2',
    });
    expect(resumed).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, removed: 1 });
    expect(linkOf(PRIMARY, declinedFixture.id)).toBeUndefined();
    expect(linkOf(PRIMARY, timedFixture.id)!.state).toBe(LinkState.SYNCED);
    expect(linkOf(PRIMARY, allDayFixture.id)!.state).toBe(LinkState.SYNCED);
  });

  it('keeps what a full pass lists when the clock is set back while it pages', async () => {
    const expire = await syncThenExpire(timedFixture, declinedFixture, allDayFixture);
    expire(
      { body: eventsPage([timedFixture], { nextPageToken: 'page-2' }) },
      { error: new TypeError('fetch failed') },
    );
    await engine.runSource(sourceId);

    // set back half an hour: before the pass started, though after the first sync
    clock = new Date(LATER.getTime() - 30 * 60 * 1000);
    script(CALENDARS, { body: eventsPage([allDayFixture], { nextSyncToken: 'sync-fresh' }) });
    const resumed = await engine.runSource(sourceId);

    expect(resumed).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, removed: 1 });
    expect(linkOf(PRIMARY, declinedFixture.id)).toBeUndefined();
    // written as of the pass's start, not the earlier time the clock gave
    expect(linkOf(PRIMARY, allDayFixture.id)).toMatchObject({
      state: LinkState.SYNCED,
      lastSyncedAt: LATER,
    });
  });

  it('removes nothing when a run stops at the page cap part-way through a full pass', async () => {
    const expire = await syncThenExpire(timedFixture, declinedFixture);
    const capped = new SyncEngine(db, { ...engineOptions, maxPagesPerRun: 1 });

    expire({ body: eventsPage([timedFixture], { nextPageToken: 'page-2' }) });
    const result = await capped.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.FAILED, pages: 1, removed: 0 });
    expect(linkOf(PRIMARY, declinedFixture.id)!.state).toBe(LinkState.SYNCED);
  });

  it('leaves an event that ended before the full pass looked', async () => {
    // mirrored by an earlier pass, from further back than this one looks
    const old = {
      ...timedFixture,
      id: 'old0123456789',
      summary: 'Kickoff',
      start: { dateTime: '2026-08-03T10:00:00-04:00', timeZone: 'America/New_York' },
      end: { dateTime: '2026-08-03T11:00:00-04:00', timeZone: 'America/New_York' },
    };
    const expire = await syncThenExpire(old, timedFixture);

    expire({ body: eventsPage([], { nextSyncToken: 'sync-fresh' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, removed: 1 });
    expect(linkOf(PRIMARY, old.id)!.state).toBe(LinkState.SYNCED);
    expect(linkOf(PRIMARY, timedFixture.id)).toBeUndefined();
  });

  it('removes a moved occurrence the full pass no longer lists, leaving cancelled dates as recorded', async () => {
    // a cancellation parked for a series that is not mirrored
    const orphaned = {
      ...cancelledInstanceFixture,
      id: 'orphan0123456789_20261019T140000Z',
      recurringEventId: 'orphan0123456789',
    };
    const expire = await syncThenExpire(
      seriesFixture,
      cancelledInstanceFixture,
      modifiedInstanceFixture,
      orphaned,
    );
    expect((await visible())[0].exdates).toEqual([CANCELLED_OCCURRENCE, MOVED_OCCURRENCE]);

    // the moved occurrence was put back while the stale token kept Google from saying so
    expire({ body: eventsPage([seriesFixture], { nextSyncToken: 'sync-fresh' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, removed: 1 });
    expect(linkOf(PRIMARY, modifiedInstanceFixture.id)).toBeUndefined();
    // cancelled dates have no lastSyncedAt, so a full pass leaves them, and the parked one, alone
    expect(await visible()).toEqual([
      { title: 'Weekly sync', recurrenceRule: SERIES_RULE, exdates: [CANCELLED_OCCURRENCE] },
    ]);
    expect(db.select().from(externalEventExceptions).all()).toHaveLength(1);
  });
});

describe('Google Calendar sync — a weekly series', () => {
  it('mirrors a series with a moved and a cancelled occurrence', async () => {
    script(CALENDARS, {
      body: eventsPage([seriesFixture, modifiedInstanceFixture, cancelledInstanceFixture], {
        nextSyncToken: 'sync-1',
      }),
    });
    await engine.runSource(sourceId);

    // what FullCalendar gets: the rule as Google sent it, and the two occurrences it no longer has
    expect(await visible()).toEqual([
      {
        title: 'Weekly sync',
        recurrenceRule: SERIES_RULE,
        exdates: [CANCELLED_OCCURRENCE, MOVED_OCCURRENCE],
      },
      { title: 'Weekly sync (moved to Tuesday)', recurrenceRule: null, exdates: [] },
    ]);
    expect(events.getById(linkOf(PRIMARY, modifiedInstanceFixture.id)!.eventId!)).toMatchObject({
      seriesId: linkOf(PRIMARY, seriesFixture.id)!.eventId,
      originalStartAt: MOVED_OCCURRENCE,
    });
  });

  it('excludes an occurrence cancelled later, and one moved later, which also gets a row', async () => {
    script(CALENDARS, { body: eventsPage([seriesFixture], { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);

    script(CALENDARS, {
      body: eventsPage([cancelledInstanceFixture], { nextSyncToken: 'sync-2' }),
    });
    await engine.runSource(sourceId);
    expect((await visible())[0]).toMatchObject({
      recurrenceRule: SERIES_RULE,
      exdates: [CANCELLED_OCCURRENCE],
    });

    script(CALENDARS, { body: eventsPage([modifiedInstanceFixture], { nextSyncToken: 'sync-3' }) });
    await engine.runSource(sourceId);
    expect(eventCount()).toBe(2);
    expect((await visible())[0]).toMatchObject({
      recurrenceRule: SERIES_RULE,
      exdates: [CANCELLED_OCCURRENCE, MOVED_OCCURRENCE],
    });
  });

  it('applies overrides and cancellations that came a page before their series', async () => {
    script(
      CALENDARS,
      {
        body: eventsPage([cancelledInstanceFixture, modifiedInstanceFixture], {
          nextPageToken: 'page-2',
        }),
      },
      { body: eventsPage([seriesFixture], { nextSyncToken: 'sync-1' }) },
    );
    await engine.runSource(sourceId);

    expect((await visible())[0]).toMatchObject({
      recurrenceRule: SERIES_RULE,
      exdates: [CANCELLED_OCCURRENCE, MOVED_OCCURRENCE],
    });
  });
});

describe('Google Calendar sync — a series whose time changes (recorded)', () => {
  // A weekly 1:1 on Tuesdays at 10:30 Toronto time (15:30Z), with Dec 15 retitled, Dec 22 moved to
  // Wednesday, Dec 29 made longer and Jan 5 deleted; then the series moved to 11:00. Recorded from
  // the live API (fixtures/google-calendar/recorded): Google discards every exception and sends
  // each back cancelled under its old id, with no recurringEventId or originalStartTime.
  const at = (iso: string) => new Date(iso);

  it('keeps each note and task on its meeting at 11:00, and mirrors the reset series', async () => {
    script(CALENDARS, { body: eventsPage(recordedBefore.items, { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);
    const seriesId = linkOf(PRIMARY, '1on1series0abcdefghijklmno')!.eventId!;
    expect(eventCount()).toBe(4);
    expect(events.getById(seriesId).exdates).toHaveLength(4);

    // Dec 15's note (its override, by its series and start); Dec 8's task (no override)
    const note = await notes.createNote({
      linkedEventId: seriesId,
      linkedEventOriginalStart: at('2026-12-15T15:30:00Z'),
    });
    const task = new TaskService(db).createTask({
      title: 'Follow up',
      linkedEventId: seriesId,
      linkedEventOriginalStart: at('2026-12-08T15:30:00Z'),
    });

    script(CALENDARS, { body: eventsPage(recordedAfter.items, { nextSyncToken: 'sync-2' }) });
    await engine.runSource(sourceId);

    expect(notes.getById(note.id).linkedEventOriginalStart).toEqual(at('2026-12-15T16:00:00Z'));
    expect(new TaskService(db).getById(task.id).linkedEventOriginalStart).toEqual(
      at('2026-12-08T16:00:00Z'),
    );
    // as Google draws it: six plain meetings at 11:00, nothing excluded
    expect(eventCount()).toBe(1);
    expect(events.getById(seriesId)).toMatchObject({
      startAt: at('2026-12-08T16:00:00Z'),
      exdates: [],
    });
    expect(db.select().from(eventExceptions).all()).toEqual([]);
    expect(
      instanceOf(db, { eventId: seriesId, originalStart: at('2026-12-15T16:00:00Z') }),
    ).toMatchObject({ event: { id: seriesId }, cancelled: false });
  });
});

describe('Google Calendar sync — what Google keeps of a changed series (recorded)', () => {
  // Recorded from the live API (Dec 2026, fixtures/google-calendar/recorded): whatever changes,
  // Google keeps each exception whose original start the series still has and discards the
  // others, sending them back cancelled without recurringEventId or originalStartTime. Toronto
  // time throughout.
  const at = (iso: string) => new Date(iso);
  const tasksOf = () => new TaskService(db);

  async function before(items: unknown[], externalId: string) {
    script(CALENDARS, { body: eventsPage(items, { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);
    return linkOf(PRIMARY, externalId)!.eventId!;
  }

  async function after(items: unknown[]) {
    script(CALENDARS, { body: eventsPage(items, { nextSyncToken: 'sync-2' }) });
    await engine.runSource(sourceId);
  }

  it('keeps everything when only the zone changes, the times staying the same', async () => {
    // Tuesdays 10:00 (15:00Z) from Dec 8: Dec 15 retitled, Dec 22 deleted; then Vancouver, 07:00
    const id = await before(zoneChangeBefore.items, 'zonechange0abcdefghijklmn');
    const task = tasksOf().createTask({
      title: 'Agenda',
      linkedEventId: id,
      linkedEventOriginalStart: at('2026-12-29T15:00:00Z'),
    });

    await after(zoneChangeAfter.items);

    expect(events.getById(id)).toMatchObject({
      timeZone: 'America/Vancouver',
      exdates: [at('2026-12-15T15:00:00Z'), at('2026-12-22T15:00:00Z')],
    });
    expect(tasksOf().getById(task.id).linkedEventOriginalStart).toEqual(at('2026-12-29T15:00:00Z'));
  });

  it('keeps the meetings it still has when its start moves a week on', async () => {
    // Tuesdays 15:00 (20:00Z) from Dec 8: Dec 8 and Dec 22 retitled; then from Dec 15
    const id = await before(startLaterBefore.items, 'startlater0abcdefghijklmn');
    const ref = (iso: string) => ({ linkedEventId: id, linkedEventOriginalStart: at(iso) });
    const onFirst = await notes.createNote(ref('2026-12-08T20:00:00Z'));
    const onLater = await notes.createNote(ref('2026-12-22T20:00:00Z'));

    await after(startLaterAfter.items);

    expect(eventCount()).toBe(2);
    expect(notes.getById(onLater.id).linkedEventOriginalStart).toEqual(at('2026-12-22T20:00:00Z'));
    expect(
      instanceOf(db, { eventId: id, originalStart: at('2026-12-22T20:00:00Z') }),
    ).toMatchObject({ event: { title: 'Edited later' }, cancelled: false });
    // Dec 8 isn't one of its meetings now
    expect(notes.getById(onFirst.id).linkedEventOriginalStart).toEqual(at('2026-12-08T20:00:00Z'));
    expect(
      instanceOf(db, { eventId: id, originalStart: at('2026-12-08T20:00:00Z') }),
    ).toMatchObject({ cancelled: true, notInSeries: true });
  });

  it('keeps the exceptions on the dates every other week still has', async () => {
    // Tuesdays 17:00 (22:00Z) from Dec 8: Dec 15 and Dec 22 retitled, Dec 29 and Jan 5 deleted;
    // then every other week
    const id = await before(everyOtherWeekBefore.items, 'otherweek0abcdefghijklmno');
    const onOffWeek = await notes.createNote({
      linkedEventId: id,
      linkedEventOriginalStart: at('2026-12-15T22:00:00Z'),
    });

    await after(everyOtherWeekAfter.items);

    expect(eventCount()).toBe(2);
    expect(events.getById(id).exdates).toEqual([
      at('2026-12-22T22:00:00Z'),
      at('2027-01-05T22:00:00Z'),
    ]);
    expect(
      instanceOf(db, { eventId: id, originalStart: at('2026-12-22T22:00:00Z') }),
    ).toMatchObject({ event: { title: 'Edited, on week' } });
    expect(notes.getById(onOffWeek.id).linkedEventOriginalStart).toEqual(
      at('2026-12-15T22:00:00Z'),
    );
    expect(
      instanceOf(db, { eventId: id, originalStart: at('2026-12-15T22:00:00Z') }),
    ).toMatchObject({ cancelled: true, notInSeries: true });
  });

  it('keeps the links of a series that stops repeating, its exceptions gone', async () => {
    // Thursdays 9:00 (14:00Z) from Dec 10: Dec 17 retitled, Dec 24 deleted, Dec 31 moved to 13:00;
    // then "Does not repeat"
    const id = await before(noRepeatBefore.items, 'norepeat00abcdefghijklmno');
    const note = await notes.createNote({
      linkedEventId: id,
      linkedEventOriginalStart: at('2026-12-17T14:00:00Z'),
    });

    await after(noRepeatAfter.items);

    expect(eventCount()).toBe(1);
    expect(events.getById(id)).toMatchObject({ recurrenceRule: null });
    expect(db.select().from(eventExceptions).all()).toEqual([]);
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: id,
      linkedEventOriginalStart: at('2026-12-17T14:00:00Z'),
    });
    expect(
      instanceOf(db, { eventId: id, originalStart: at('2026-12-17T14:00:00Z') }),
    ).toMatchObject({ cancelled: true, notInSeries: true });
  });

  it.each([
    // Mondays 9:00 (14:00Z) from Dec 7; "This and following" from Dec 28 at 10:00
    [
      'also moves the time',
      splitTimeBefore,
      splitTimeAfter,
      'splittime0abcdefghijklmno',
      '4kq0vz8xw2ncma7rj1tbyheuds',
      '14:00',
      60 * 60_000,
    ],
    // Mondays 12:00 (17:00Z) from Dec 7; "This and following" from Dec 28 to Tuesday Dec 29
    [
      'also moves the day',
      splitDayBefore,
      splitDayAfter,
      'splitday00abcdefghijklmno',
      'm3hx7c0pq9dwz5rkt2gvyb6nea',
      '17:00',
      24 * 60 * 60_000,
    ],
  ])(
    'follows a split that %s: Google discards the later exceptions, and links move to the new series',
    async (_, beforePage, afterPage, oldExternalId, newExternalId, time, shift) => {
      // Jan 4 retitled and Jan 11 deleted after the split; the new series has an id of its own
      const id = await before(beforePage.items, oldExternalId);
      const iso = (date: string) => `${date}T${time}:00Z`;
      const moved = (date: string) => new Date(at(iso(date)).getTime() + shift);
      const ref = (date: string) => ({
        linkedEventId: id,
        linkedEventOriginalStart: at(iso(date)),
      });
      const earlier = await notes.createNote(ref('2026-12-21'));
      const atSplit = tasksOf().createTask({ title: 'Agenda', ...ref('2026-12-28') });
      const onEdited = await notes.createNote(ref('2027-01-04'));

      await after(afterPage.items);

      const newId = linkOf(PRIMARY, newExternalId)!.eventId!;
      expect(notes.getById(earlier.id)).toMatchObject({ linkedEventId: id });
      expect(tasksOf().getById(atSplit.id)).toMatchObject({
        linkedEventId: newId,
        linkedEventOriginalStart: moved('2026-12-28'),
      });
      expect(notes.getById(onEdited.id)).toMatchObject({
        linkedEventId: newId,
        linkedEventOriginalStart: moved('2027-01-04'),
      });
      // the later exceptions are gone: the deleted Jan 11 is back
      expect(events.getById(newId).exdates).toEqual([]);
      expect(instanceOf(db, { eventId: newId, originalStart: moved('2027-01-04') })).toMatchObject({
        event: { id: newId },
        cancelled: false,
      });
    },
  );

  it('follows an all-day split that keeps the dates: the later exceptions move to the new series', async () => {
    // all-day Mondays from Dec 7: Dec 14 and Jan 4 retitled, Jan 11 deleted; then renamed with
    // "This and following" from Dec 28
    const id = await before(splitAllDayBefore.items, 'splitall00abcdefghijklmno');
    // an all-day occurrence is identified by its day
    const day = (y: number, m: number, d: number) => toDateString(new Date(y, m - 1, d));
    const note = await notes.createNote({
      linkedEventId: id,
      linkedEventOriginalStart: day(2027, 1, 4),
    });
    const task = tasksOf().createTask({
      title: 'Agenda',
      linkedEventId: id,
      linkedEventOriginalStart: day(2026, 12, 28),
    });

    await after(splitAllDayAfter.items);

    const newId = linkOf(PRIMARY, 'splitall00abcdefghijklmno_R20261228')!.eventId!;
    expect(events.getById(id).recurrenceRule).toBe('RRULE:FREQ=WEEKLY;UNTIL=20261227');
    expect(notes.getById(note.id)).toMatchObject({
      linkedEventId: newId,
      linkedEventOriginalStart: day(2027, 1, 4),
    });
    expect(tasksOf().getById(task.id)).toMatchObject({
      linkedEventId: newId,
      linkedEventOriginalStart: day(2026, 12, 28),
    });
    expect(events.getById(newId).exdates).toEqual([day(2027, 1, 4), day(2027, 1, 11)]);
    expect(instanceOf(db, { eventId: newId, originalStart: day(2027, 1, 4) })).toMatchObject({
      event: { title: 'Split C (renamed)' },
      cancelled: false,
    });
  });
});

describe('Google Calendar sync — a series split or cut short (recorded)', () => {
  const at = (iso: string) => new Date(iso);
  const SPLIT = '1on1split0abcdefghijklmno';

  // the new series' id as Google gave it, and as an opaque one: sync reads nothing from its form
  const GOOGLE_NEW_ID = `${SPLIT}_R20261229T153000`;
  const OPAQUE_NEW_ID = '3vq8m1zk0c9wpe2hb7ytn4lfgs';
  const withNewId = (items: unknown[], id: string): unknown[] =>
    JSON.parse(JSON.stringify(items).replaceAll(GOOGLE_NEW_ID, id));

  it.each([
    ['as Google names it', GOOGLE_NEW_ID],
    ['with an opaque id', OPAQUE_NEW_ID],
  ])(
    'follows a split, the new series %s: links from the split on move to it, the earlier ones stay',
    async (_, newExternalId) => {
      // a weekly 1:1, Tuesdays 10:30 Toronto (15:30Z): Dec 15 retitled, Dec 22 deleted, Jan 5
      // retitled, Jan 12 deleted; then Dec 29 retitled "1:1 (new)" with "This and following"
      script(CALENDARS, { body: eventsPage(splitBefore.items, { nextSyncToken: 'sync-1' }) });
      await engine.runSource(sourceId);
      const oldId = linkOf(PRIMARY, SPLIT)!.eventId!;
      const ref = (iso: string) => ({ linkedEventId: oldId, linkedEventOriginalStart: at(iso) });
      const before = await notes.createNote(ref('2026-12-15T15:30:00Z'));
      const after = await notes.createNote(ref('2027-01-05T15:30:00Z'));
      const task = new TaskService(db).createTask({
        title: 'Agenda',
        ...ref('2026-12-29T15:30:00Z'),
      });

      script(CALENDARS, {
        body: eventsPage(withNewId(splitAfter.items, newExternalId), { nextSyncToken: 'sync-2' }),
      });
      await engine.runSource(sourceId);

      const newId = linkOf(PRIMARY, newExternalId)!.eventId!;
      expect(notes.getById(before.id)).toMatchObject({ linkedEventId: oldId });
      expect(notes.getById(after.id)).toMatchObject({
        linkedEventId: newId,
        linkedEventOriginalStart: at('2027-01-05T15:30:00Z'),
      });
      expect(new TaskService(db).getById(task.id)).toMatchObject({
        linkedEventId: newId,
        linkedEventOriginalStart: at('2026-12-29T15:30:00Z'),
      });
      // the earlier exceptions stay on the old series; the later ones are the new series'
      expect(events.getById(oldId).exdates).toEqual(
        expect.arrayContaining([at('2026-12-15T15:30:00Z'), at('2026-12-22T15:30:00Z')]),
      );
      expect(events.getById(newId).exdates).toEqual([
        at('2027-01-05T15:30:00Z'),
        at('2027-01-12T15:30:00Z'),
      ]);
      expect(
        instanceOf(db, { eventId: newId, originalStart: at('2027-01-05T15:30:00Z') }),
      ).toMatchObject({ event: { title: '1:1 (new)' }, cancelled: false });
    },
  );

  it('follows a series cut short: earlier exceptions kept, the override past the end gone', async () => {
    // a weekly standup, Wednesdays 9:00 Toronto (14:00Z): Dec 16 retitled, Dec 23 deleted, Jan 6
    // retitled; then its repeat set to end on Dec 29
    script(CALENDARS, { body: eventsPage(shortenedBefore.items, { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);
    const standupId = linkOf(PRIMARY, 'standup0shortabcdefghijkl')!.eventId!;
    const task = new TaskService(db).createTask({
      title: 'Retro notes',
      linkedEventId: standupId,
      linkedEventOriginalStart: at('2027-01-06T14:00:00Z'),
    });

    script(CALENDARS, { body: eventsPage(shortenedAfter.items, { nextSyncToken: 'sync-2' }) });
    await engine.runSource(sourceId);

    expect(events.getById(standupId).exdates).toEqual([
      at('2026-12-16T14:00:00Z'),
      at('2026-12-23T14:00:00Z'),
    ]);
    expect(linkOf(PRIMARY, 'standup0shortabcdefghijkl_20270106T140000Z')).toBeUndefined();
    expect(linkOf(PRIMARY, 'standup0shortabcdefghijkl_20261216T140000Z')).toBeDefined();
    // the series no longer has Jan 6
    expect(
      instanceOf(db, { eventId: standupId, originalStart: at('2027-01-06T14:00:00Z') }).cancelled,
    ).toBe(true);
    expect(new TaskService(db).getById(task.id).linkedEventId).toBe(standupId);
  });
});

describe('Google Calendar sync — removal and read-only', () => {
  it('hides a cancelled event with a linked note, which still resolves it by id', async () => {
    script(CALENDARS, {
      body: eventsPage([timedFixture, declinedFixture], { nextSyncToken: 'sync-1' }),
    });
    await engine.runSource(sourceId);
    const eventId = linkOf(PRIMARY, timedFixture.id)!.eventId!;
    await notes.createNote({ linkedEventId: eventId });

    script(CALENDARS, {
      body: eventsPage(
        [
          { ...cancelledFixture, id: timedFixture.id },
          { ...cancelledFixture, id: declinedFixture.id },
        ],
        { nextSyncToken: 'sync-2' },
      ),
    });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ removed: 2 });
    expect(await visible()).toEqual([]);
    expect(events.getById(eventId)).toMatchObject({
      title: 'Design review',
      external: { state: LinkState.REMOVED },
    });
    // nothing linked to the declined one, so it is gone
    expect(linkOf(PRIMARY, declinedFixture.id)).toBeUndefined();
    expect(eventCount()).toBe(1);
  });

  it('refuses updateEvent and deleteEvent on a synced event', async () => {
    script(CALENDARS, { body: eventsPage([timedFixture], { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);
    const eventId = linkOf(PRIMARY, timedFixture.id)!.eventId!;

    expect(() => events.updateEvent(eventId, { title: 'Mine' })).toThrow(ExternalReadOnlyError);
    expect(() => events.deleteEvent(eventId)).toThrow(ExternalReadOnlyError);
  });
});

describe('Google Calendar sync — calendar selection', () => {
  it('asks the other calendars before one an earlier run failed on', async () => {
    await choose(PRIMARY, TEAM);
    script(
      CALENDARS,
      { body: eventsPage([timedFixture], { nextSyncToken: 'primary-1' }) },
      { status: 403, body: forbiddenFixture },
    );
    expect(await engine.runSource(sourceId)).toMatchObject({ outcome: SyncRunOutcome.FAILED });

    // the team calendar is still refused, and the primary one has a change waiting
    script(
      CALENDARS,
      { body: eventsPage([meetFixture], { nextSyncToken: 'primary-2' }) },
      { status: 403, body: forbiddenFixture },
    );
    const again = await engine.runSource(sourceId);

    expect(eventRequests().map((request) => request.calendarId)).toEqual([PRIMARY, TEAM]);
    expect(again).toMatchObject({ outcome: SyncRunOutcome.FAILED, inserted: 1 });
  });

  it('syncs a calendar selected since a run was cut short, in the run that finishes it', async () => {
    script(
      CALENDARS,
      { body: eventsPage([timedFixture], { nextPageToken: 'page-2' }) },
      { error: new TypeError('fetch failed') },
    );
    await engine.runSource(sourceId);
    await choose(PRIMARY, TEAM);

    script(
      CALENDARS,
      { body: eventsPage([meetFixture], { nextSyncToken: 'team-1' }) },
      { body: eventsPage([allDayFixture], { nextSyncToken: 'primary-1' }) },
    );
    const result = await engine.runSource(sourceId);

    expect(result.outcome).toBe(SyncRunOutcome.COMPLETED);
    expect(eventRequests().map((request) => request.calendarId)).toEqual([TEAM, PRIMARY]);
  });

  it('refreshes the calendar rows at the start of each run, saying so only when one changed', async () => {
    script(CALENDARS, { body: eventsPage([], { nextSyncToken: 'sync-1' }) });
    const unchanged = await engine.runSource(sourceId);
    expect(unchanged.changed).toEqual([]);

    // recoloured in Google since the last run
    const recoloured = {
      body: {
        ...calendarListFixture,
        items: calendarListFixture.items.map((item) =>
          item.id === PRIMARY ? { ...item, backgroundColor: '#000000' } : item,
        ),
      },
    };
    script(recoloured, { body: eventsPage([], { nextSyncToken: 'sync-2' }) });
    const result = await engine.runSource(sourceId);

    expect(result.changed).toEqual(['calendar']);
    expect(
      db
        .select()
        .from(calendars)
        .where(eq(calendars.id, calendarIdOf(PRIMARY)))
        .get(),
    ).toMatchObject({ color: '#000000', selected: true });
  });

  it('passes over a selected calendar the account no longer lists, keeping its row', async () => {
    await choose(PRIMARY, TEAM);
    const withoutTeam = {
      body: {
        ...calendarListFixture,
        items: calendarListFixture.items.filter((item) => item.id !== TEAM),
      },
    };
    script(withoutTeam, { body: eventsPage([timedFixture], { nextSyncToken: 'sync-1' }) });

    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, inserted: 1 });
    expect(eventRequests().map((request) => request.calendarId)).toEqual([PRIMARY]);
    expect(selected()).toEqual([PRIMARY, TEAM]);
  });

  it('refreshes the rows a run lists, which CalendarService returns with the selected ones marked', async () => {
    db.update(calendars).set({ name: 'Stale name' }).where(eq(calendars.externalId, TEAM)).run();
    script(CALENDARS, { body: eventsPage([], { nextSyncToken: 'sync-1' }) });

    await engine.runSource(sourceId);
    const listed = calendarService.list().filter((calendar) => calendar.sourceId === sourceId);

    expect(
      listed.map((calendar) => [
        calendar.name,
        calendar.isPrimary,
        calendar.selected,
        calendar.visible,
      ]),
    ).toEqual([
      [PRIMARY, true, true, true],
      ['Holidays in United States', false, false, true],
      ['Team', false, false, true],
    ]);
  });

  it('syncs only an added calendar fully', async () => {
    script(CALENDARS, { body: eventsPage([timedFixture], { nextSyncToken: 'primary-1' }) });
    await engine.runSource(sourceId);

    await choose(PRIMARY, TEAM);
    expect(selected()).toEqual([PRIMARY, TEAM]);

    script(
      CALENDARS,
      { body: eventsPage([], { nextSyncToken: 'primary-2' }) },
      { body: eventsPage([meetFixture], { nextSyncToken: 'team-1' }) },
    );
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, pages: 2, inserted: 1 });
    expect(eventRequests()).toEqual([
      { calendarId: PRIMARY, params: { ...FULL, syncToken: 'primary-1' } },
      { calendarId: TEAM, params: { ...FULL, timeMin: TIME_MIN } },
    ]);
    expect(events.getById(linkOf(TEAM, meetFixture.id)!.eventId!)).toMatchObject({
      calendarId: calendarIdOf(TEAM),
    });
  });

  it("removes a deselected calendar's unlinked events at the next run, and resyncs it fully if picked again", async () => {
    await choose(PRIMARY, TEAM);
    script(
      CALENDARS,
      { body: eventsPage([timedFixture], { nextSyncToken: 'primary-1' }) },
      { body: eventsPage([meetFixture, declinedFixture], { nextSyncToken: 'team-1' }) },
    );
    await engine.runSource(sourceId);
    const linked = linkOf(TEAM, meetFixture.id)!.eventId!;
    await notes.createNote({ linkedEventId: linked });

    await choose(PRIMARY);
    // deselecting only flips the column: the events stay until a run
    expect(selected()).toEqual([PRIMARY]);
    expect(linkOf(TEAM, declinedFixture.id)!.state).toBe(LinkState.SYNCED);

    script(CALENDARS, { body: eventsPage([], { nextSyncToken: 'primary-2' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, removed: 2 });
    expect(linkOf(TEAM, declinedFixture.id)).toBeUndefined();
    expect(linkOf(TEAM, meetFixture.id)!.state).toBe(LinkState.REMOVED);
    expect(linkOf(PRIMARY, timedFixture.id)!.state).toBe(LinkState.SYNCED);
    expect((await visible()).map((event) => event.title)).toEqual(['Design review']);
    expect(eventRequests().map((request) => request.calendarId)).toEqual([PRIMARY]);
    // the team calendar's progress is forgotten
    expect(sourceRow().cursor).toEqual({
      calendars: { [PRIMARY]: { syncToken: 'primary-2', pageToken: null } },
    });

    // picked again: a full pass, which restores the kept event
    await choose(PRIMARY, TEAM);
    script(
      CALENDARS,
      { body: eventsPage([], { nextSyncToken: 'primary-3' }) },
      { body: eventsPage([meetFixture], { nextSyncToken: 'team-2' }) },
    );
    await engine.runSource(sourceId);

    expect(eventRequests()[1]).toEqual({
      calendarId: TEAM,
      params: { ...FULL, timeMin: TIME_MIN },
    });
    expect(linkOf(TEAM, meetFixture.id)).toMatchObject({
      state: LinkState.SYNCED,
      eventId: linked,
    });
  });

  it("applies a deselection with the run's first page, so a run that fails before it changes nothing", async () => {
    await choose(PRIMARY, TEAM);
    script(
      CALENDARS,
      { body: eventsPage([timedFixture], { nextSyncToken: 'primary-1' }) },
      { body: eventsPage([meetFixture], { nextSyncToken: 'team-1' }) },
    );
    await engine.runSource(sourceId);
    await choose(PRIMARY);
    const before = sourceRow().cursor;

    // offline: the calendar listing fails, before any page
    script({ error: new TypeError('fetch failed') });
    const failed = await engine.runSource(sourceId);

    // nothing written: the events and the calendar's progress stay together
    expect(failed).toMatchObject({ outcome: SyncRunOutcome.FAILED, removed: 0 });
    expect(linkOf(TEAM, meetFixture.id)!.state).toBe(LinkState.SYNCED);
    expect(sourceRow().cursor).toEqual(before);

    // the next run that gets a page applies it, removal and dropped progress in one transaction
    script(CALENDARS, { body: eventsPage([], { nextSyncToken: 'primary-2' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, removed: 1 });
    expect(linkOf(TEAM, meetFixture.id)).toBeUndefined();
    expect(sourceRow().cursor).toEqual({
      calendars: { [PRIMARY]: { syncToken: 'primary-2', pageToken: null } },
    });
  });

  it('moves the integration to needs_reauth when listing calendars is refused', async () => {
    script({ status: 401, body: { error: { code: 401 } } });
    const result = await engine.runSource(sourceId);
    expect(result).toMatchObject({ outcome: SyncRunOutcome.FAILED });
    expect(service.getById(integrationId).status).toBe(IntegrationStatus.NEEDS_REAUTH);
  });

  // a token granted without the events scope: the user unticked it on the consent screen of a
  // connection made before DevBrain checked the granted scopes
  it('moves the integration to needs_reauth when Google says the token lacks a scope', async () => {
    script(CALENDARS, { status: 403, body: insufficientScopeFixture });
    const result = await engine.runSource(sourceId);
    expect(result).toMatchObject({ outcome: SyncRunOutcome.FAILED });
    expect(result.error).toBeInstanceOf(IntegrationAuthError);
    expect(service.getById(integrationId).status).toBe(IntegrationStatus.NEEDS_REAUTH);
    // so the next run waits for a reconnect instead of backing off and failing again
    expect(await engine.runSource(sourceId)).toMatchObject({
      outcome: SyncRunOutcome.SKIPPED,
      skipReason: SyncSkipReason.NEEDS_REAUTH,
    });
  });

  it('keeps a rate-limited 403 a rate limit, and any other 403 a failure, staying connected', async () => {
    script(CALENDARS, { status: 403, body: rateLimitedFixture });
    expect(await engine.runSource(sourceId)).toMatchObject({
      outcome: SyncRunOutcome.RATE_LIMITED,
    });
    expect(service.getById(integrationId).status).toBe(IntegrationStatus.CONNECTED);

    clock = new Date(NOW.getTime() + 60 * 60_000);
    script(CALENDARS, { status: 403, body: forbiddenFixture });
    const result = await engine.runSource(sourceId);
    expect(result).toMatchObject({ outcome: SyncRunOutcome.FAILED });
    expect(result.error).toBeInstanceOf(GoogleApiError);
    expect(service.getById(integrationId).status).toBe(IntegrationStatus.CONNECTED);
  });
});

describe('Google Calendar sync — unsupported', () => {
  it('has no reconcile pass, and says so to the scheduler', async () => {
    expect(engine.hasReconcile(SourceType.EVENTS)).toBe(false);
    const result = await engine.reconcileSource(sourceId);
    expect(result).toMatchObject({
      outcome: SyncRunOutcome.SKIPPED,
      skipReason: SyncSkipReason.UNSUPPORTED,
    });
  });

  it('skips an events source whose provider serves no calendars', async () => {
    const bare = { ...createGoogleCalendarProvider({ fetch, client: null }), calendars: undefined };
    const other = new SyncEngine(db, {
      // the same rows, through a registry whose provider serves no calendars
      integrations: new IntegrationService(db, {
        credentials: new CredentialStore(db, { cipher: new FakeCipher() }),
        providers: new Map([[bare.id, bare]]),
      }),
      syncState: new SyncStateManager(db),
      writer,
      logger: LOGGER,
    });
    const result = await other.runSource(sourceId);
    expect(result).toMatchObject({
      outcome: SyncRunOutcome.SKIPPED,
      skipReason: SyncSkipReason.UNSUPPORTED,
    });
  });
});

describe('Google Calendar sync — abort', () => {
  it('cancels the calendar listing in flight on abort, writing nothing', async () => {
    script({ hang: true });
    const before = sourceRow();
    const controller = new AbortController();

    const running = engine.runSource(sourceId, { signal: controller.signal });
    await vi.waitFor(() => expect(fetch.requests).toHaveLength(1));
    controller.abort();

    // the request would otherwise wait for its 30-second timeout, past the test's own
    await expect(running).resolves.toMatchObject({ outcome: SyncRunOutcome.ABORTED, pages: 0 });
    expect(fetch.requests[0].signal?.aborted).toBe(true);
    expect(sourceRow()).toEqual(before);
  });

  it('cancels the events page in flight on abort, writing nothing', async () => {
    script(CALENDARS, { hang: true });
    const before = sourceRow();
    const controller = new AbortController();

    const running = engine.runSource(sourceId, { signal: controller.signal });
    await vi.waitFor(() => expect(fetch.requests).toHaveLength(2));
    controller.abort();

    await expect(running).resolves.toMatchObject({ outcome: SyncRunOutcome.ABORTED, pages: 0 });
    expect(fetch.requests[1].signal?.aborted).toBe(true);
    expect(sourceRow()).toEqual(before);
    expect(db.select().from(eventsTable).all()).toEqual([]);
  });
});

// The whole path, through IntegrationService and the engine: a disconnect that keeps copies, then
// the same account connected again and its first run. The kept events are Google's again.
describe('Google Calendar sync — copies a disconnect kept, connected again', () => {
  const LISTED = [timedFixture, seriesFixture, modifiedInstanceFixture, cancelledInstanceFixture];
  const LOCALLY_CANCELLED = new Date('2026-10-12T14:00:00Z');

  it('syncs the kept events again, as Google has them, with their links', async () => {
    script(CALENDARS, { body: eventsPage(LISTED, { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);
    const timedId = linkOf(PRIMARY, timedFixture.id)!.eventId!;
    const seriesId = linkOf(PRIMARY, seriesFixture.id)!.eventId!;
    const calendarId = calendarIdOf(PRIMARY);
    const onTimed = await notes.createNote({ title: 'Review notes', linkedEventId: timedId });
    const onMoved = await notes.createNote({
      title: 'Sync notes',
      linkedEventId: seriesId,
      linkedEventOriginalStart: MOVED_OCCURRENCE,
    });
    const synced = await visible();
    const rows = eventCount();

    await service.disconnect(integrationId, { keepLocalCopies: true });

    // what the disconnect leaves: the events, theirs now, with links that name no source
    expect(eventCount()).toBe(rows);
    expect(
      db
        .select({ state: externalLinks.state, sourceId: externalLinks.sourceId })
        .from(externalLinks)
        .all(),
    ).toEqual(Array.from({ length: rows }, () => ({ state: LinkState.DETACHED, sourceId: null })));
    // and changed while they are: one renamed, one meeting of the series cancelled
    events.updateEvent(timedId, { title: 'Mine now' });
    events.deleteOccurrence({ seriesId, originalStartAt: LOCALLY_CANCELLED }, 'this');
    expect(await visible()).not.toEqual(synced);

    // the same account again: a new integration and source
    script({ body: userInfoFixture }, { body: primaryFixture });
    const again = await service.connectWithOAuth(ProviderId.GOOGLE_CALENDAR);
    expect(again.id).not.toBe(integrationId);
    integrationId = again.id;
    sourceId = again.sources[0].id;
    script(CALENDARS, { body: eventsPage(LISTED, { nextSyncToken: 'sync-2' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, inserted: 0 });
    // the same rows, in the same calendar, synced again
    expect(eventCount()).toBe(rows);
    expect(calendarIdOf(PRIMARY)).toBe(calendarId);
    expect(linkOf(PRIMARY, timedFixture.id)).toMatchObject({
      state: LinkState.SYNCED,
      eventId: timedId,
    });
    expect(linkOf(PRIMARY, seriesFixture.id)).toMatchObject({
      state: LinkState.SYNCED,
      eventId: seriesId,
    });
    expect(linkOf(PRIMARY, modifiedInstanceFixture.id)).toMatchObject({ state: LinkState.SYNCED });
    // as Google has them: the rename and the cancelled meeting are gone, Google's own are back
    expect(await visible()).toEqual(synced);
    expect(
      db
        .select({ at: eventExceptions.originalStartAt })
        .from(eventExceptions)
        .where(eq(eventExceptions.seriesId, seriesId))
        .all()
        .map((row) => row.at),
    ).toEqual([CANCELLED_OCCURRENCE]);
    // read-only again
    expect(() => events.updateEvent(timedId, { title: 'Mine again' })).toThrow(
      ExternalReadOnlyError,
    );
    // the notes are where they were
    expect(notes.getById(onTimed.id).linkedEventId).toBe(timedId);
    expect(notes.getById(onMoved.id)).toMatchObject({
      linkedEventId: seriesId,
      linkedEventOriginalStart: MOVED_OCCURRENCE,
    });
  });

  // connects an account again, as the one setup connected unless another is given
  async function connectAgain(account: { sub: string; primary: string } | null = null) {
    script(
      { body: account ? { sub: account.sub } : userInfoFixture },
      {
        body: account
          ? { ...primaryFixture, id: account.primary, summary: account.primary }
          : primaryFixture,
      },
    );
    const again = await service.connectWithOAuth(ProviderId.GOOGLE_CALENDAR);
    integrationId = again.id;
    sourceId = again.sources[0].id;
  }

  it('syncs a kept all-day event again, on the days Google has it', async () => {
    script(CALENDARS, { body: eventsPage([allDayFixture], { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);
    const id = linkOf(PRIMARY, allDayFixture.id)!.eventId!;
    const note = await notes.createNote({ title: 'Offsite plan', linkedEventId: id });
    const synced = events.getById(id);
    expect(synced).toMatchObject({ allDay: true, startDate: '2026-10-14' });

    await service.disconnect(integrationId, { keepLocalCopies: true });
    // moved a week and renamed while it was the user's own
    events.updateEvent(id, {
      title: 'Mine now',
      startDate: toDateString(new Date(2026, 9, 21)),
      endDate: toDateString(new Date(2026, 9, 22)),
    });
    expect(events.getById(id).startDate).toBe('2026-10-21');

    await connectAgain();
    script(CALENDARS, { body: eventsPage([allDayFixture], { nextSyncToken: 'sync-2' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, inserted: 0 });
    expect(eventCount()).toBe(1);
    expect(linkOf(PRIMARY, allDayFixture.id)).toMatchObject({
      state: LinkState.SYNCED,
      eventId: id,
    });
    expect(events.getById(id)).toMatchObject({
      title: synced.title,
      allDay: true,
      startDate: synced.startDate,
      endDate: synced.endDate,
    });
    expect(notes.getById(note.id).linkedEventId).toBe(id);
  });

  // A kept copy is matched by its calendar and event ids in Google, whichever account lists them:
  // another account that has the same shared calendar takes its kept events over.
  it('gives a kept event of a shared calendar to another account that has the calendar', async () => {
    const GRACE = 'grace@example.com';
    await choose(TEAM);
    script(CALENDARS, { body: eventsPage([timedFixture], { nextSyncToken: 'team-1' }) });
    await engine.runSource(sourceId);
    const id = linkOf(TEAM, timedFixture.id)!.eventId!;
    const teamCalendar = calendarIdOf(TEAM);
    const note = await notes.createNote({ title: 'Review notes', linkedEventId: id });

    await service.disconnect(integrationId, { keepLocalCopies: true });
    events.updateEvent(id, { title: 'Mine now' });

    await connectAgain({ sub: '220000000000000000001', primary: GRACE });
    expect(service.getById(integrationId).accountLabel).toBe(GRACE);
    // her own calendar, empty, and the shared one
    const pages: Record<string, unknown> = {
      [GRACE]: eventsPage([], { nextSyncToken: 'grace-1' }),
      [TEAM]: eventsPage([timedFixture], { nextSyncToken: 'team-2' }),
    };
    const page = (request: { url: URL }) =>
      jsonResponse(pages[decodeURIComponent(request.url.pathname.split('/').at(-2)!)]);
    const listing = {
      body: {
        ...calendarListFixture,
        items: [
          { ...primaryFixture, id: GRACE, summary: GRACE },
          calendarListFixture.items.find((item) => item.id === TEAM),
        ],
      },
    };
    // A source's first run syncs the calendars its first listing selects (the primary one); the
    // shared calendar is this source's from that run on, and the next one syncs it.
    script(listing, page);
    expect(await engine.runSource(sourceId)).toMatchObject({ outcome: SyncRunOutcome.COMPLETED });
    expect(eventRequests().map((request) => request.calendarId)).toEqual([GRACE]);
    script(listing, page, page);
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED, inserted: 0 });
    expect(eventRequests().map((request) => request.calendarId)).toContain(TEAM);
    expect(eventCount()).toBe(1);
    // the shared calendar and its event are this account's now, as Google has the event
    expect(calendarIdOf(TEAM)).toBe(teamCalendar);
    expect(linkOf(TEAM, timedFixture.id)).toMatchObject({ state: LinkState.SYNCED, eventId: id });
    expect(events.getById(id).title).toBe(timedFixture.summary);
    expect(notes.getById(note.id).linkedEventId).toBe(id);
  });

  // A first run asks for events from EVENT_HISTORY_WINDOW_MS back. A kept event before that is
  // not listed, so nothing matches it: it stays the user's own.
  it('leaves a kept event older than the first run asks for as a local copy', async () => {
    script(CALENDARS, { body: eventsPage([timedFixture], { nextSyncToken: 'sync-1' }) });
    await engine.runSource(sourceId);
    const id = linkOf(PRIMARY, timedFixture.id)!.eventId!;
    const note = await notes.createNote({ title: 'Review notes', linkedEventId: id });

    await service.disconnect(integrationId, { keepLocalCopies: true });
    events.updateEvent(id, { title: 'Mine now' });

    // connected again two months later: the meeting is before what the run asks for
    clock = new Date(NOW.getTime() + 60 * 24 * 60 * 60 * 1000);
    await connectAgain();
    script(CALENDARS, { body: eventsPage([], { nextSyncToken: 'sync-2' }) });
    const result = await engine.runSource(sourceId);

    expect(result).toMatchObject({ outcome: SyncRunOutcome.COMPLETED });
    const asked = new Date(eventRequests()[0].params.timeMin);
    expect(asked.getTime()).toBeGreaterThan(new Date(timedFixture.start.dateTime).getTime());
    // still there, the user's own, with its note; no link of this source names it
    expect(eventCount()).toBe(1);
    expect(linkOf(PRIMARY, timedFixture.id)).toBeUndefined();
    expect(db.select().from(externalLinks).all()).toMatchObject([
      { state: LinkState.DETACHED, sourceId: null, eventId: id },
    ]);
    expect(events.getById(id).title).toBe('Mine now');
    expect(() => events.updateEvent(id, { title: 'Still mine' })).not.toThrow();
    expect(notes.getById(note.id).linkedEventId).toBe(id);
  });
});
