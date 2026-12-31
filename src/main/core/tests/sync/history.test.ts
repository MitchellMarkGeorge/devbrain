import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { CalendarId, ExternalSourceId, IntegrationId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { events } from '@main/db/schema/events';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { FakeCipher } from '../__mocks__/fake-cipher';
import {
  AuthType,
  EventKind,
  EventStatus,
  IntegrationStatus,
  Provider as ProviderId,
  SourceType,
} from '@common/types';
import type {
  CalendarEventPage,
  EventsQuery,
  Provider,
} from '../../integrations/providers/provider';
import { ExternalEvent } from '../../integrations/types';
import { IntegrationAuthError, WorkspaceClosedError } from '../../shared/errors';
import { readSyncTarget } from '../../sync/state';
import { fetchEventHistory, readCalendarRange, readMeetings } from '../../sync/history';
import { createDb, deferred, testScope, type TestScope } from '../utils';
import { createFakeCalendarProvider } from './fake-provider';
import { getIntegration } from '../../integrations';
import { saveCredentials, sealCredentials } from '../../integrations/credentials';

// The history fetch and the reads that wait for it, against a real database and sync's writes, with a scripted calendar source.

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-03T12:00:00.000Z');
// the lower bound of the window sync keeps
const WINDOW_FROM = new Date(NOW.getTime() - 30 * DAY);
const TWO_YEARS_AGO = new Date(NOW.getTime() - 730 * DAY);
const CALENDAR = 'ada@example.com';

let db: BetterSQLite3Database;
let workspacePath: string;
let integrationId: IntegrationId;
let sourceId: ExternalSourceId;
let calendarId: CalendarId;
let provider: Provider;
// what the source answers, page by page; a function is called with the query
let pages: (Partial<CalendarEventPage> | Error | ((query: EventsQuery) => void))[];
let queries: EventsQuery[];
let logged: string[];
let ws: TestScope;

function event(overrides: Partial<ExternalEvent> = {}): ExternalEvent {
  const startAt = overrides.startAt ?? new Date(TWO_YEARS_AGO.getTime() + DAY);
  return {
    externalId: `${CALENDAR}:old-review`,
    calendarId: CALENDAR,
    url: 'https://www.google.com/calendar/event?eid=old-review',
    title: 'Old review',
    description: null,
    startAt,
    endAt: new Date(startAt.getTime() + 60 * 60 * 1000),
    allDay: false,
    startDate: null,
    endDate: null,
    timeZone: 'UTC',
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
    createdAt: startAt,
    updatedAt: startAt,
    ...overrides,
  };
}

function calendarRow() {
  return db.select().from(calendars).where(eq(calendars.id, calendarId)).get()!;
}

function titles(): string[] {
  return db
    .select({ title: events.title })
    .from(events)
    .where(eq(events.calendarId, calendarId))
    .all()
    .map((row) => row.title);
}

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-event-fetcher-'));
  integrationId = db
    .insert(integrations)
    .values({
      provider: ProviderId.GOOGLE_CALENDAR,
      authType: AuthType.OAUTH,
      accountId: 'subject-1',
      accountLabel: CALENDAR,
      credentials: Buffer.from('ciphertext'),
    })
    .returning()
    .get().id;
  sourceId = db
    .insert(externalSources)
    .values({ integrationId, sourceType: SourceType.EVENTS })
    .returning()
    .get().id;
  calendarId = db
    .insert(calendars)
    .values({ sourceId, externalId: CALENDAR, name: 'Ada', selected: true, timeZone: 'UTC' })
    .returning()
    .get().id;

  pages = [];
  queries = [];
  provider = createFakeCalendarProvider();
  provider.calendars!.getEventPage = async (_auth, _calendarId, query) => {
    queries.push(query);
    const next = pages.shift() ?? {};
    if (next instanceof Error) throw next;
    if (typeof next === 'function') {
      next(query);
      return emptyPage();
    }
    return { ...emptyPage(), ...next };
  };
  logged = [];
  // the real gate, over the rows above
  ws = testScope(db, {
    integrations: {
      providers: new Map([[ProviderId.GOOGLE_CALENDAR, provider]]),
      cipher: new FakeCipher(),
    },
    now: () => NOW,
    logger: { ...console, error: (line: string) => logged.push(line) },
  });
  const sealed = await sealCredentials(ws, {
    type: AuthType.OAUTH,
    accessToken: 'token',
    refreshToken: 'refresh',
    expiresAt: null,
  });
  saveCredentials(db, integrationId, sealed);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

function emptyPage(): CalendarEventPage {
  return {
    events: [],
    cancelledIds: [],
    skipped: 0,
    skippedIds: [],
    nextPageToken: null,
    changeToken: null,
  };
}

describe('fetchEventHistory', () => {
  it('lists the gap before the window and saves it as a sync run would', async () => {
    pages = [{ events: [event()] }];

    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([calendarId]);

    expect(queries).toEqual([
      { from: TWO_YEARS_AGO.toISOString(), until: WINDOW_FROM.toISOString() },
    ]);
    expect(titles()).toEqual(['Old review']);
    // linked to its provider event, as a synced one is
    const link = db
      .select()
      .from(externalLinks)
      .where(
        and(
          eq(externalLinks.sourceId, sourceId),
          eq(externalLinks.externalId, `${CALENDAR}:old-review`),
        ),
      )
      .get();
    expect(link?.eventId).toBeDefined();
    expect(calendarRow().historyLoadedFrom).toEqual(TWO_YEARS_AGO);
    // the sync cursor is not touched
    expect(readSyncTarget(db, sourceId).cursor).toBeNull();
  });

  it('pages with the same range, and records the history only after the last page', async () => {
    pages = [
      { events: [event()], nextPageToken: 'page-2' },
      () => expect(calendarRow().historyLoadedFrom).toBeNull(),
    ];

    await fetchEventHistory(ws, TWO_YEARS_AGO);

    const range = { from: TWO_YEARS_AGO.toISOString(), until: WINDOW_FROM.toISOString() };
    expect(queries).toEqual([range, { ...range, pageToken: 'page-2' }]);
    expect(calendarRow().historyLoadedFrom).toEqual(TWO_YEARS_AGO);
  });

  it('fetches nothing inside the window, for history already fetched, or for calendars out of the read', async () => {
    const hidden = db
      .insert(calendars)
      .values({ sourceId, externalId: 'hidden', name: 'Hidden', selected: true, visible: false })
      .returning()
      .get().id;
    db.insert(calendars)
      .values({ sourceId, externalId: 'unselected', name: 'Unselected', selected: false })
      .run();
    db.update(calendars)
      .set({ historyLoadedFrom: TWO_YEARS_AGO })
      .where(eq(calendars.id, calendarId))
      .run();

    expect(await fetchEventHistory(ws, new Date(NOW.getTime() - 10 * DAY))).toEqual([]);
    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([]);
    expect(await fetchEventHistory(ws, new Date(TWO_YEARS_AGO.getTime() + DAY))).toEqual([]);
    // the hidden one is behind, but the read asks only for the other
    expect(await fetchEventHistory(ws, TWO_YEARS_AGO, [calendarId])).toEqual([]);
    expect(queries).toEqual([]);

    // asked for directly, a hidden calendar is still left out
    expect(await fetchEventHistory(ws, TWO_YEARS_AGO, [hidden])).toEqual([]);
    expect(queries).toEqual([]);
  });

  it('fetches only the new gap when a read reaches further back', async () => {
    db.update(calendars)
      .set({ historyLoadedFrom: TWO_YEARS_AGO })
      .where(eq(calendars.id, calendarId))
      .run();
    const older = new Date(TWO_YEARS_AGO.getTime() - 30 * DAY);

    await fetchEventHistory(ws, older);

    expect(queries).toEqual([{ from: older.toISOString(), until: TWO_YEARS_AGO.toISOString() }]);
    expect(calendarRow().historyLoadedFrom).toEqual(older);
  });

  it('records the history but returns no calendar when the gap had no events', async () => {
    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([]);
    expect(calendarRow().historyLoadedFrom).toEqual(TWO_YEARS_AGO);
  });

  it('asks nothing when the provider may not be asked now', async () => {
    db.update(externalSources)
      .set({ retryAt: new Date(NOW.getTime() + 60_000) })
      .where(eq(externalSources.id, sourceId))
      .run();
    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([]);

    db.update(externalSources)
      .set({ retryAt: null, enabled: false })
      .where(eq(externalSources.id, sourceId))
      .run();
    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([]);

    expect(queries).toEqual([]);
    expect(calendarRow().historyLoadedFrom).toBeNull();
  });

  it('keeps what it saved but records nothing when a later page fails, so the next read tries again', async () => {
    pages = [{ events: [event()], nextPageToken: 'page-2' }, new Error('offline')];

    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([]);

    expect(titles()).toEqual(['Old review']);
    expect(calendarRow().historyLoadedFrom).toBeNull();
    expect(logged).toEqual([`Fetching calendar history failed calendar=${calendarId} error=Error`]);

    pages = [{ events: [event()] }];
    await fetchEventHistory(ws, TWO_YEARS_AGO);
    expect(calendarRow().historyLoadedFrom).toEqual(TWO_YEARS_AGO);
  });

  it('marks rejected credentials for re-authentication', async () => {
    pages = [new IntegrationAuthError('rejected')];

    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([]);

    expect(getIntegration(db, integrationId).status).toBe(IntegrationStatus.NEEDS_REAUTH);
    expect(calendarRow().historyLoadedFrom).toBeNull();
  });

  it('saves nothing once the workspace closes', async () => {
    let closed: Promise<void> | undefined;
    // closed while the request is in flight
    provider.calendars!.getEventPage = async (_auth, _calendarId, query) => {
      queries.push(query);
      closed = ws.jobs.shutdown();
      return { ...emptyPage(), events: [event()] };
    };
    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([]);
    expect(titles()).toEqual([]);
    expect(calendarRow().historyLoadedFrom).toBeNull();
    await closed;
  });

  it('asks nothing once the workspace has closed', async () => {
    await ws.jobs.shutdown();

    expect(await fetchEventHistory(ws, TWO_YEARS_AGO)).toEqual([]);

    expect(queries).toEqual([]);
  });

  it('closing waits for a fetch whose provider ignores cancellation, and nothing is saved', async () => {
    const answer = deferred<CalendarEventPage>();
    let signal: AbortSignal | undefined;
    provider.calendars!.getEventPage = (_auth, _calendarId, _query, options) => {
      signal = options?.signal;
      return answer.promise;
    };
    const fetching = fetchEventHistory(ws, TWO_YEARS_AGO);
    await vi.waitFor(() => expect(signal).toBeDefined());

    let settled = false;
    const closed = ws.jobs.shutdown().then(() => (settled = true));
    expect(signal?.reason).toBeInstanceOf(WorkspaceClosedError);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    answer.resolve({ ...emptyPage(), events: [event()] });
    expect(await fetching).toEqual([]);
    await closed;
    expect(titles()).toEqual([]);
  });

  it('two reads of the same gap share one fetch, which is announced once', async () => {
    const answer = deferred<CalendarEventPage>();
    provider.calendars!.getEventPage = (_auth, _calendarId, query) => {
      queries.push(query);
      return answer.promise;
    };
    const changes = recordChanges();

    const first = readCalendarRange(ws, TWO_YEARS_AGO, WINDOW_FROM);
    const second = readCalendarRange(ws, TWO_YEARS_AGO, WINDOW_FROM);
    await vi.waitFor(() => expect(queries).toHaveLength(1));
    answer.resolve({ ...emptyPage(), events: [event()] });

    // both waited for it
    for (const listed of await Promise.all([first, second])) {
      expect(listed.map((found) => found.title)).toEqual(['Old review']);
    }
    expect(queries).toHaveLength(1);
    expect(changes).toEqual([{ area: 'event', type: 'events_fetched', calendarIds: [calendarId] }]);
  });

  it('logs a failed fetch two reads shared once', async () => {
    pages = [new Error('offline')];

    await Promise.all([fetchEventHistory(ws, TWO_YEARS_AGO), fetchEventHistory(ws, TWO_YEARS_AGO)]);

    expect(queries).toHaveLength(1);
    expect(logged).toEqual([`Fetching calendar history failed calendar=${calendarId} error=Error`]);
  });

  it('a read reaching further back than the fetch under way fetches its own gap', async () => {
    const older = new Date(TWO_YEARS_AGO.getTime() - 30 * DAY);

    await Promise.all([fetchEventHistory(ws, TWO_YEARS_AGO), fetchEventHistory(ws, older)]);

    expect(queries.map((query) => 'from' in query && query.from)).toEqual([
      TWO_YEARS_AGO.toISOString(),
      older.toISOString(),
    ]);
    expect(calendarRow().historyLoadedFrom).toEqual(older);
  });
});

describe('readCalendarRange', () => {
  it('fetches history from the range start before reading, so the read returns what it saved', async () => {
    pages = [{ events: [event()] }];
    const changes = recordChanges();

    const listed = await readCalendarRange(ws, TWO_YEARS_AGO, WINDOW_FROM, {
      calendarIds: [calendarId],
    });

    expect(queries.map((query) => 'from' in query && query.from)).toEqual([
      TWO_YEARS_AGO.toISOString(),
    ]);
    expect(listed.map((found) => found.title)).toEqual(['Old review']);
    expect(changes).toEqual([{ area: 'event', type: 'events_fetched', calendarIds: [calendarId] }]);
  });

  it('announces nothing when the fetch saved nothing', async () => {
    const changes = recordChanges();

    expect(await readCalendarRange(ws, TWO_YEARS_AGO, WINDOW_FROM)).toEqual([]);
    expect(changes).toEqual([]);
  });

  it('fetches only for the calendars asked for', async () => {
    const other = db
      .insert(calendars)
      .values({ sourceId, externalId: 'other', name: 'Other', selected: true })
      .returning()
      .get().id;

    await readCalendarRange(ws, TWO_YEARS_AGO, WINDOW_FROM, { calendarIds: [other] });

    expect(queries).toHaveLength(1);
    expect(calendarRow().historyLoadedFrom).toBeNull();
  });
});

describe('readMeetings', () => {
  it("lists the meetings around the workspace's now, inside what sync keeps", async () => {
    pages = [{ events: [event({ startAt: new Date(NOW.getTime() - DAY) })] }];
    await readCalendarRange(ws, TWO_YEARS_AGO, NOW);
    queries = [];

    expect((await readMeetings(ws)).map((found) => found.event.title)).toEqual(['Old review']);
    expect(queries).toEqual([]);
  });
});

// every change sent on the scope from now on
function recordChanges(): unknown[] {
  const changes: unknown[] = [];
  ws.changes.add((change) => changes.push(change));
  return changes;
}
