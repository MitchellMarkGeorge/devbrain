import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { CalendarId, ProjectId } from '@common/ids';
import {
  AuthType,
  type Event,
  type EventMeetings,
  type FavoritedEntity,
  type Mention,
  type Note,
  type Page,
  type Project,
  type ProjectStats,
  ProjectStatus,
  Provider,
  type RecentEntity,
  type SearchCounts,
  type SearchResult,
  SourceType,
  TaskStatus,
} from '@common/types';

import { listCalendars } from '@main/core/calendars';
import { calendars } from '@main/db/schema/calendars';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { ChangeTracker } from '@main/ipc/changes';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext, openWorkspace } from './helpers';
import { toDateString } from '@common/dates';
import { search } from '@main/core/search';
import { createEvent, getEvent } from '@main/core/events';
import { createTask, updateTaskStatus } from '@main/core/tasks';
import { createProject } from '@main/core/projects';
import { createNote } from '@main/core/notes';
import type { AppScope, OpenWorkspace } from '@main/core';
import { currentWorkspace } from '@main/core/workspace';

// The notes, projects, events, favorites, recents, search and mentions routes end to end, through the transport and
// the change tracker, over a real DevBrain folder.

let app: AppScope;
let cleanup: () => Promise<void>;

const DUE = new Date('2026-11-02T00:00:00.000Z');
const DUE_DAY = toDateString(DUE);
const NINE = new Date('2026-11-02T09:00:00.000Z');
const TEN = new Date('2026-11-02T10:00:00.000Z');

beforeEach(async () => {
  ({ app, cleanup } = await tempDevBrain());
  await openWorkspace(app, await createWorkspace(app, 'Work'));
  const tracker = new ChangeTracker(vi.fn());
  tracker.watch(app);
  attachRouter(appRouter, { createContext: testContext(app), changeTracker: tracker });
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

function workspace(): OpenWorkspace {
  return currentWorkspace(app)!;
}

// what a call returned, for one that succeeded
async function data<T>(...args: Parameters<typeof call>): Promise<T> {
  const result = await call<T>(...args);
  if (!result.ok) throw new Error(`${args[0]} failed: ${JSON.stringify(result.error)}`);
  return result.data;
}

const mutate = (path: string, input: unknown) => call(path, input, 'mutation');

// Rows as sync writes them, straight into the workspace's database: nothing in core writes a link
// outside sync.

function dbOf(ws: OpenWorkspace): BetterSQLite3Database {
  return ws.scope.db as BetterSQLite3Database;
}

function source(provider: Provider, sourceType: SourceType) {
  const db = dbOf(workspace());
  const integrationId = db
    .insert(integrations)
    .values({
      provider,
      authType: provider === Provider.LINEAR ? AuthType.API_KEY : AuthType.OAUTH,
      accountId: `account-${provider}`,
      accountLabel: 'Ada',
      credentials: Buffer.from('ciphertext'),
    })
    .returning()
    .get().id;
  return db.insert(externalSources).values({ integrationId, sourceType }).returning().get().id;
}

// a project mirrored from Linear
function syncedProject(): ProjectId {
  const ws = workspace();
  const { id } = createProject(ws.scope, { title: 'Mirrored', dueDate: DUE_DAY });
  dbOf(ws)
    .insert(externalLinks)
    .values({
      sourceId: source(Provider.LINEAR, SourceType.TASKS),
      provider: Provider.LINEAR,
      externalId: 'project-1',
      externalKey: null,
      externalUrl: 'https://linear.app/acme/project/1',
      externalUpdatedAt: DUE,
      lastSyncedAt: DUE,
      projectId: id,
    })
    .run();
  return id;
}

// a calendar synced from Google
function syncedCalendar(): CalendarId {
  return dbOf(workspace())
    .insert(calendars)
    .values({
      sourceId: source(Provider.GOOGLE_CALENDAR, SourceType.EVENTS),
      externalId: 'ada@example.com',
      name: 'Ada',
    })
    .returning()
    .get().id;
}

describe('notes', () => {
  it('creates, lists a page at a time, gets and renames notes, each returning the row', async () => {
    const created = await mutate('notes.create', { title: 'Plan' });
    expect(created).toMatchObject({ ok: true, data: { title: 'Plan' }, changed: ['note'] });
    const plan = (created as { data: Note }).data;
    await data<Note>('notes.create', { title: 'Retro' }, 'mutation');

    const first = await data<Page<Note>>('notes.list', { sort: { sortBy: 'title' }, limit: 1 });
    expect(first.items.map(({ title }) => title)).toEqual(['Retro']);
    const second = await data<Page<Note>>('notes.list', {
      sort: { sortBy: 'title' },
      limit: 1,
      cursor: first.nextCursor,
    });
    expect(second.items.map(({ title }) => title)).toEqual(['Plan']);
    // as the notes list shows it: with its project and link
    expect(await call('notes.get', { id: plan.id })).toMatchObject({
      ok: true,
      data: { id: plan.id, project: null, link: null },
      changed: [],
    });

    expect(await mutate('notes.update', { id: plan.id, title: 'Q4 plan' })).toMatchObject({
      ok: true,
      data: { title: 'Q4 plan' },
      changed: ['note'],
    });
  });

  it("returns note in changed from updateContent, after the note's file is written", async () => {
    const note = await createNote(workspace().scope, { title: 'Plan' });

    const result = await mutate('notes.updateContent', { id: note.id, content: '# Goals\n\nShip' });

    expect(result).toMatchObject({
      ok: true,
      data: { preview: 'Goals\n\nShip' },
      changed: ['note'],
    });
    expect(search(workspace().scope, { query: 'ship', entityType: ['note'] })).toHaveLength(1);
  });

  it('creates a note with content and reads it back', async () => {
    const created = await mutate('notes.create', { title: 'Plan', content: '# Goals\n\nShip' });
    expect(created).toMatchObject({
      ok: true,
      data: { preview: 'Goals\n\nShip' },
      changed: ['note'],
    });
    const { id } = (created as { data: Note }).data;

    expect(await call('notes.readContent', { id })).toMatchObject({
      ok: true,
      data: '# Goals\n\nShip',
      changed: [],
    });

    await mutate('notes.updateContent', { id, content: 'Shipped' });
    expect(await data<string>('notes.readContent', { id })).toBe('Shipped');
  });

  it('reads no content for a note that does not exist', async () => {
    expect(await call('notes.readContent', { id: 'nte_missing' })).toMatchObject({
      ok: false,
      error: { data: { code: 'not_found' } },
      changed: [],
    });
    // not a note's id
    expect(await call('notes.readContent', { id: 'tsk_1' })).toMatchObject({
      ok: false,
      error: { data: { code: 'invalid_input' } },
      changed: [],
    });
  });

  it("passes core's errors through, with what committed", async () => {
    const missing = await mutate('notes.updateContent', { id: 'nte_missing', content: 'x' });
    expect(missing).toMatchObject({
      ok: false,
      error: { data: { code: 'not_found' } },
      changed: [],
    });

    // core refuses a note linked to both
    const both = await mutate('notes.create', { linkedTaskId: 'tsk_1', linkedEventId: 'evt_1' });
    expect(both).toMatchObject({
      ok: false,
      error: {
        message: 'Notes cannot be linked to both an event and a task',
        data: { code: 'invalid_input' },
      },
      changed: [],
    });
    expect(await call('notes.get', { id: 'tsk_1' })).toMatchObject({
      error: { data: { code: 'invalid_input' } },
    });
  });

  it('sets the favorite wanted, reporting nothing when it already was', async () => {
    const note = await createNote(workspace().scope, { title: 'Plan' });

    const favorited = await mutate('notes.setFavorite', { id: note.id, favorite: true });
    expect(favorited).toMatchObject({
      ok: true,
      data: { favoritedAt: expect.any(Date) },
      changed: ['note'],
    });
    expect(await mutate('notes.setFavorite', { id: note.id, favorite: true })).toMatchObject({
      ok: true,
      changed: [],
    });
    expect(await mutate('notes.setFavorite', { id: note.id, favorite: false })).toMatchObject({
      ok: true,
      data: { favoritedAt: null },
      changed: ['note'],
    });
  });
});

describe('projects', () => {
  it('creates, lists, updates and completes a project, with its task stats', async () => {
    const created = await mutate('projects.create', { title: ' Launch ', dueDate: DUE_DAY });
    expect(created).toMatchObject({
      ok: true,
      data: { title: 'Launch', status: ProjectStatus.NOT_STARTED, external: null },
      changed: ['project'],
    });
    const { id } = (created as { data: Project }).data;
    createTask(workspace().scope, { title: 'Write', dueDate: DUE_DAY, projectId: id });

    expect(await mutate('projects.update', { id, color: '#336699' })).toMatchObject({
      ok: true,
      data: { color: '#336699' },
      changed: ['project'],
    });
    const completed = await mutate('projects.updateStatus', {
      id,
      status: ProjectStatus.COMPLETED,
    });
    expect(completed).toMatchObject({
      ok: true,
      data: { status: ProjectStatus.COMPLETED, completedAt: expect.any(Date) },
      changed: ['project'],
    });

    const done = await data<Page<Project>>('projects.list', {
      filter: { status: ProjectStatus.COMPLETED },
    });
    expect(done.items.map((project) => project.id)).toEqual([id]);
    expect(await data<ProjectStats>('projects.stats', { id })).toMatchObject({
      numOfNotStarted: 1,
      totalTasks: 1,
    });
    expect(await data<Project>('projects.get', { id })).toMatchObject({ id, title: 'Launch' });
  });

  it('creates a project without a due date, and clears fields with null', async () => {
    expect(await mutate('projects.create', { title: 'Someday' })).toMatchObject({
      ok: true,
      data: { dueDate: null },
      changed: ['project'],
    });
    const { id } = createProject(workspace().scope, {
      title: 'Full',
      description: 'About',
      startDate: DUE_DAY,
      dueDate: DUE_DAY,
      color: '#336699',
    });
    expect(
      await mutate('projects.update', {
        id,
        description: null,
        startDate: null,
        dueDate: null,
        color: null,
      }),
    ).toMatchObject({
      ok: true,
      data: { title: 'Full', description: null, startDate: null, dueDate: null, color: null },
      changed: ['project'],
    });
  });

  it("refuses an edit to a synced project with core's external_read_only, but favorites it", async () => {
    const id = syncedProject();

    expect(await mutate('projects.update', { id, title: 'Mine' })).toMatchObject({
      ok: false,
      error: { data: { code: 'external_read_only' } },
      changed: [],
    });
    expect(await mutate('projects.update', { id, dueDate: null })).toMatchObject({
      ok: false,
      error: { data: { code: 'external_read_only' } },
      changed: [],
    });
    expect(await mutate('projects.setFavorite', { id, favorite: true })).toMatchObject({
      ok: true,
      changed: ['project'],
    });
    expect(await mutate('projects.setFavorite', { id, favorite: true })).toMatchObject({
      ok: true,
      changed: [],
    });
  });

  it('refuses a blank title, a colour that is not #rrggbb and an unknown status', async () => {
    const code = async (path: string, input: unknown) =>
      ((await mutate(path, input)) as { error?: { data: { code: string } } }).error?.data.code;

    expect(await code('projects.create', { title: ' ', dueDate: DUE_DAY })).toBe('invalid_input');
    expect(await code('projects.create', { title: 'X', dueDate: DUE_DAY, color: 'red' })).toBe(
      'invalid_input',
    );
    expect(await code('projects.updateStatus', { id: 'prj_1', status: 9 })).toBe('invalid_input');
    expect(await call('projects.stats', { id: 'prj_missing' })).toMatchObject({
      error: { data: { code: 'not_found' } },
    });
  });
});

describe('events', () => {
  it('creates, lists for a range, updates and deletes an event', async () => {
    const created = await mutate('events.create', {
      title: 'Standup',
      startAt: NINE,
      endAt: TEN,
      meetingUrl: 'https://meet.example/abc',
    });
    expect(created).toMatchObject({
      ok: true,
      data: { title: 'Standup', meetingUrl: 'https://meet.example/abc', exdates: [] },
      changed: ['event'],
    });
    const { id } = (created as { data: Event }).data;

    // an event comes with its calendar, its colour beside the event's own
    const calendar = listCalendars(workspace().scope.db)[0];
    expect(await data<Event>('events.get', { id })).toMatchObject({
      id,
      color: null,
      calendar: { id: calendar.id, name: calendar.name, color: calendar.color },
    });

    const inRange = await data<Event[]>('events.listForCalendar', { start: NINE, end: TEN });
    expect(inRange.map((event) => event.id)).toEqual([id]);
    expect(
      await data<Event[]>('events.listForCalendar', {
        start: new Date(TEN.getTime() + 1),
        end: DUE,
      }),
    ).toEqual([]);

    expect(await mutate('events.update', { id, location: 'Room 1', color: null })).toMatchObject({
      ok: true,
      data: { location: 'Room 1', color: null },
      changed: ['event'],
    });
    expect(await mutate('events.delete', { id })).toEqual({
      ok: true,
      data: undefined,
      changed: ['event'],
    });
    expect(await call('events.get', { id })).toMatchObject({
      error: { data: { code: 'not_found' } },
    });
  });

  it('lists the meetings around now, and gives them to a series a search finds', async () => {
    // weekly from today at 9:00: today's and the next three, in the last week and the next four
    const now = new Date();
    const at = (days: number) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9);
    const { data: series } = (await mutate('events.create', {
      title: 'Weekly sync',
      startAt: at(0),
      endAt: new Date(at(0).getTime() + 3_600_000),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    })) as { data: Event };
    const meetings = [0, 7, 14, 21].map((days) => ({ originalStart: at(days), startAt: at(days) }));
    // the first has a note
    await mutate('notes.create', {
      title: 'Agenda',
      linkedEventId: series.id,
      linkedEventOriginalStart: at(0),
    });
    const exclude = { linkedFrom: ['note'] };

    expect(await data<EventMeetings[]>('events.listMeetings', {})).toMatchObject([
      { event: { id: series.id }, meetings },
    ]);
    expect(await data<EventMeetings[]>('events.listMeetings', { exclude })).toMatchObject([
      { event: { id: series.id }, meetings: meetings.slice(1) },
    ]);
    const [found] = await data<SearchResult[]>('search.search', {
      query: 'sync',
      entityType: ['event'],
      withMeetings: true,
    });
    expect(found).toMatchObject({ entity: { id: series.id }, meetings });
    // and none unless asked
    const [plain] = await data<SearchResult[]>('search.search', {
      query: 'sync',
      entityType: ['event'],
    });
    expect(plain).not.toHaveProperty('meetings');
  });

  it("refuses an event on a synced calendar with core's external_read_only", async () => {
    const calendarId = syncedCalendar();

    expect(
      await mutate('events.create', { title: 'Mine', calendarId, startAt: NINE, endAt: TEN }),
    ).toMatchObject({ ok: false, error: { data: { code: 'external_read_only' } }, changed: [] });
  });

  it("passes core's own checks, and refuses a link that could not be opened", async () => {
    // core: the end before the start
    expect(
      await mutate('events.create', { title: 'Backwards', startAt: TEN, endAt: NINE }),
    ).toMatchObject({
      ok: false,
      error: { message: 'endAt must not be before startAt', data: { code: 'invalid_input' } },
    });
    expect(
      await mutate('events.create', {
        title: 'X',
        startAt: NINE,
        endAt: TEN,
        meetingUrl: 'javascript:alert(1)',
      }),
    ).toMatchObject({ ok: false, error: { data: { code: 'invalid_input' } } });
    expect(
      await mutate('events.create', {
        title: 'X',
        startAt: NINE,
        endAt: TEN,
        timeZone: 'Mars/Base',
      }),
    ).toMatchObject({ ok: false, error: { data: { code: 'invalid_input' } } });
  });

  it('removes a meeting link given null, and still refuses one that could not be opened', async () => {
    const event = createEvent(workspace().scope, {
      title: 'Standup',
      startAt: NINE,
      endAt: TEN,
      meetingUrl: 'https://meet.example/abc',
    });
    expect(
      await mutate('events.update', { id: event.id, meetingUrl: 'javascript:alert(1)' }),
    ).toMatchObject({ ok: false, error: { data: { code: 'invalid_input' } } });
    expect(await mutate('events.update', { id: event.id, meetingUrl: null })).toMatchObject({
      ok: true,
      data: { meetingUrl: null },
      changed: ['event'],
    });
    expect(getEvent(workspace().scope.db, event.id).meetingUrl).toBeNull();

    // and from one meeting of a series, on that meeting's own row
    const series = createEvent(workspace().scope, {
      title: 'Weekly',
      startAt: NINE,
      endAt: TEN,
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
      meetingUrl: 'https://meet.example/weekly',
    });
    expect(
      await mutate('events.updateOccurrence', {
        seriesId: series.id,
        originalStartAt: NINE,
        scope: 'this',
        meetingUrl: null,
      }),
    ).toMatchObject({ ok: true, data: { seriesId: series.id, meetingUrl: null } });
    expect(getEvent(workspace().scope.db, series.id).meetingUrl).toBe(
      'https://meet.example/weekly',
    );
  });

  it('edits and deletes single occurrences and the ones after them', async () => {
    const series = createEvent(workspace().scope, {
      title: 'Standup',
      startAt: NINE,
      endAt: TEN,
      timeZone: 'UTC',
      recurrenceRule: 'RRULE:FREQ=DAILY;COUNT=5',
    });
    const day = (n: number) => new Date(NINE.getTime() + n * 24 * 60 * 60 * 1000);

    const edited = await mutate('events.updateOccurrence', {
      seriesId: series.id,
      originalStartAt: day(1),
      scope: 'this',
      title: 'Standup, moved',
    });
    expect(edited).toMatchObject({
      ok: true,
      data: { title: 'Standup, moved', seriesId: series.id, originalStartAt: day(1) },
      changed: ['event'],
    });

    expect(
      await mutate('events.deleteOccurrence', {
        seriesId: series.id,
        originalStartAt: day(2),
        scope: 'this',
      }),
    ).toEqual({ ok: true, data: undefined, changed: ['event'] });

    const split = await mutate('events.updateOccurrence', {
      seriesId: series.id,
      originalStartAt: day(3),
      scope: 'following',
      title: 'Standup, later',
    });
    expect(split).toMatchObject({
      ok: true,
      data: { title: 'Standup, later', recurrenceRule: 'RRULE:FREQ=DAILY;COUNT=2' },
      changed: ['event'],
    });

    expect(await data<Event>('events.get', { id: series.id })).toMatchObject({
      recurrenceRule: 'RRULE:FREQ=DAILY;UNTIL=20261105T085959Z',
      exdates: [day(1), day(2)],
    });

    // "this" keeps the series' calendar and rule
    expect(
      await mutate('events.updateOccurrence', {
        seriesId: series.id,
        originalStartAt: day(0),
        scope: 'this',
        recurrenceRule: 'RRULE:FREQ=WEEKLY',
      }),
    ).toMatchObject({ ok: false, error: { data: { code: 'invalid_input' } }, changed: [] });
  });

  it('sets the favorite wanted, reporting nothing when it already was', async () => {
    const event = createEvent(workspace().scope, { title: 'Standup', startAt: NINE, endAt: TEN });

    expect(await mutate('events.setFavorite', { id: event.id, favorite: true })).toMatchObject({
      ok: true,
      data: { favoritedAt: expect.any(Date) },
      changed: ['event'],
    });
    expect(await mutate('events.setFavorite', { id: event.id, favorite: true })).toMatchObject({
      ok: true,
      changed: [],
    });
  });
});

describe('favorites', () => {
  it('lists the favorites, most recent first, a page at a time and by entity type', async () => {
    const ws = workspace();
    const note = await createNote(ws.scope, { title: 'Plan' });
    const project = createProject(ws.scope, { title: 'Launch', dueDate: DUE_DAY });
    await mutate('notes.setFavorite', { id: note.id, favorite: true });
    // favoritedAt is stored to the millisecond
    await new Promise((resolve) => setTimeout(resolve, 5));
    await mutate('projects.setFavorite', { id: project.id, favorite: true });

    const first = await call<Page<FavoritedEntity>>('favorites.list', { limit: 1 });
    expect(first).toMatchObject({
      ok: true,
      data: {
        items: [{ entityType: 'projects', entity: { id: project.id, title: 'Launch' } }],
      },
      changed: [],
    });
    const second = await data<Page<FavoritedEntity>>('favorites.list', {
      limit: 1,
      cursor: (first as { data: Page<FavoritedEntity> }).data.nextCursor,
    });
    expect(second).toMatchObject({ items: [{ entity: { id: note.id } }], nextCursor: null });
    // tRPC's infinite queries can start from a null cursor
    expect(await data<Page<FavoritedEntity>>('favorites.list', { cursor: null })).toMatchObject({
      items: [{ entity: { id: project.id } }, { entity: { id: note.id } }],
    });
    const notes = await data<Page<FavoritedEntity>>('favorites.list', { entityType: 'notes' });
    expect(notes.items.map(({ entity }) => entity.id)).toEqual([note.id]);
  });

  it("passes core's invalid_cursor, and refuses an unknown entity type", async () => {
    expect(await call('favorites.list', { cursor: 'not-a-cursor' })).toMatchObject({
      ok: false,
      error: { data: { code: 'invalid_cursor' } },
    });
    expect(await call('favorites.list', { entityType: 'calendars' })).toMatchObject({
      ok: false,
      error: { data: { code: 'invalid_input' } },
    });
  });
});

describe('recents', () => {
  it('records a view of each entity type, reporting recent alone', async () => {
    const ws = workspace();
    const task = createTask(ws.scope, { title: 'Ship', dueDate: DUE_DAY });
    const note = await createNote(ws.scope, { title: 'Plan' });
    const event = createEvent(ws.scope, { title: 'Standup', startAt: NINE, endAt: TEN });

    expect(await mutate('recents.recordView', { id: task.id })).toMatchObject({
      ok: true,
      data: {
        entityType: 'tasks',
        entity: { id: task.id, title: 'Ship' },
        viewedAt: expect.any(Date),
      },
      changed: ['recent'],
    });
    expect(await mutate('recents.recordView', { id: note.id })).toMatchObject({
      ok: true,
      data: { entityType: 'notes' },
    });
    expect(await mutate('recents.recordView', { id: event.id })).toMatchObject({
      ok: true,
      data: { entityType: 'events' },
    });
  });

  it("refuses an id of another kind, and passes core's not_found", async () => {
    const calendarId = listCalendars(workspace().scope.db)[0].id;
    expect(await mutate('recents.recordView', { id: calendarId })).toMatchObject({
      ok: false,
      error: { data: { code: 'invalid_input' } },
      changed: [],
    });
    expect(await mutate('recents.recordView', { id: 'tsk_missing' })).toMatchObject({
      ok: false,
      error: { data: { code: 'not_found' } },
      changed: [],
    });
  });

  it('lists the recents, most recent first, a page at a time and by entity type', async () => {
    const ws = workspace();
    const note = await createNote(ws.scope, { title: 'Plan' });
    const project = createProject(ws.scope, { title: 'Launch', dueDate: DUE_DAY });
    await mutate('recents.recordView', { id: note.id });
    // viewedAt is stored to the millisecond
    await new Promise((resolve) => setTimeout(resolve, 5));
    await mutate('recents.recordView', { id: project.id });

    const first = await call<Page<RecentEntity>>('recents.list', { limit: 1 });
    expect(first).toMatchObject({
      ok: true,
      data: {
        items: [{ entityType: 'projects', entity: { id: project.id, title: 'Launch' } }],
      },
      changed: [],
    });
    const second = await data<Page<RecentEntity>>('recents.list', {
      limit: 1,
      cursor: (first as { data: Page<RecentEntity> }).data.nextCursor,
    });
    expect(second).toMatchObject({ items: [{ entity: { id: note.id } }], nextCursor: null });
    expect(await data<Page<RecentEntity>>('recents.list', { cursor: null })).toMatchObject({
      items: [{ entity: { id: project.id } }, { entity: { id: note.id } }],
    });
    const notes = await data<Page<RecentEntity>>('recents.list', { entityType: 'notes' });
    expect(notes.items.map(({ entity }) => entity.id)).toEqual([note.id]);
  });

  it("passes core's invalid_cursor, and refuses an unknown entity type", async () => {
    expect(await call('recents.list', { cursor: 'not-a-cursor' })).toMatchObject({
      ok: false,
      error: { data: { code: 'invalid_cursor' } },
    });
    expect(await call('recents.list', { entityType: 'calendars' })).toMatchObject({
      ok: false,
      error: { data: { code: 'invalid_input' } },
    });
  });
});

describe('search', () => {
  it('returns matches with their text escaped and the matches alone in <b>', async () => {
    const ws = workspace();
    const note = await createNote(ws.scope, { title: '<img src=x onerror=alert(1)> roadmap' });
    createProject(ws.scope, { title: 'Roadmap review', dueDate: DUE_DAY });

    const results = await data<SearchResult[]>('search.search', { query: 'roadmap' });
    expect(results).toHaveLength(2);
    const noteResult = results.find(({ entity }) => entity.id === note.id);
    expect(noteResult?.title).toBe('&lt;img src=x onerror=alert(1)&gt; <b>roadmap</b>');

    const projects = await data<SearchResult[]>('search.search', {
      query: 'roadmap',
      entityType: ['project'],
    });
    expect(projects).toMatchObject([{ entityType: 'project', title: '<b>Roadmap</b> review' }]);
  });

  it('returns the entity each match found, as its list returns it', async () => {
    const ws = workspace();
    const task = createTask(ws.scope, { title: 'Launch checklist', dueDate: DUE_DAY });
    updateTaskStatus(ws.scope, task.id, TaskStatus.COMPLETED);
    const project = createProject(ws.scope, {
      title: 'Launch',
      dueDate: DUE_DAY,
      color: '#123456',
    });

    const results = await data<SearchResult[]>('search.search', { query: 'launch' });
    expect(results.find(({ entity }) => entity.id === task.id)).toMatchObject({
      entityType: 'task',
      entity: { status: TaskStatus.COMPLETED, project: null },
    });
    expect(results.find(({ entity }) => entity.id === project.id)).toMatchObject({
      entityType: 'project',
      entity: { color: '#123456', stats: { totalTasks: 0 } },
    });
  });

  it("returns a synced project's provider link", async () => {
    const id = syncedProject();
    const [result] = await data<SearchResult[]>('search.search', { query: 'mirrored' });
    expect(result).toMatchObject({
      entity: {
        id,
        external: { provider: Provider.LINEAR, url: 'https://linear.app/acme/project/1' },
      },
    });
  });

  it('counts the matches of each type', async () => {
    const ws = workspace();
    await createNote(ws.scope, { title: 'Roadmap notes' });
    createProject(ws.scope, { title: 'Roadmap review', dueDate: DUE_DAY });
    createProject(ws.scope, { title: 'Roadmap two', dueDate: DUE_DAY });

    expect(await data<SearchCounts>('search.counts', { query: 'roadmap' })).toEqual({
      task: 0,
      note: 1,
      project: 2,
      event: 0,
    });
  });

  it('refuses a limit that is not a whole number within a page', async () => {
    for (const limit of [0, 1.5, 201]) {
      expect(await call('search.search', { query: 'x', limit })).toMatchObject({
        ok: false,
        error: { data: { code: 'invalid_input' } },
      });
    }
  });
});

describe('mentions', () => {
  const link = (type: string, id: string, label = 'it') => `[${label}](devbrain://${type}/${id})`;

  it('lists what mentions an item, most recently changed first, as core returns it', async () => {
    const ws = workspace();
    const task = createTask(ws.scope, { title: 'Ship PKCE', dueDate: DUE_DAY });
    const note = await createNote(ws.scope, {
      title: 'ADR',
      content: `See ${link('task', task.id)}`,
    });
    const project = createProject(ws.scope, {
      title: 'Auth',
      dueDate: DUE_DAY,
      description: link('task', task.id),
    });

    const mentions = await data<Mention[]>('mentions.list', { targetId: task.id });
    expect(mentions.map(({ source }) => source.id).sort()).toEqual([note.id, project.id].sort());
    expect(mentions.find(({ source }) => source.id === note.id)).toMatchObject({
      source: { type: 'note', title: 'ADR', linkedEventId: null },
      updatedAt: expect.any(Date),
    });
    // nothing mentions the note
    expect(await data<Mention[]>('mentions.list', { targetId: note.id })).toEqual([]);
  });

  it('reports mention in changed when a save adds or removes a link, and not otherwise', async () => {
    const ws = workspace();
    const task = createTask(ws.scope, { title: 'Ship', dueDate: DUE_DAY });
    const note = await createNote(ws.scope, { title: 'Plan' });

    const linked = await mutate('notes.updateContent', {
      id: note.id,
      content: `Do ${link('task', task.id)}`,
    });
    expect(linked).toMatchObject({ ok: true });
    expect([...linked.changed].sort()).toEqual(['mention', 'note']);

    // the same link again: what mentions the task is unchanged
    const same = await mutate('notes.updateContent', {
      id: note.id,
      content: `Do ${link('task', task.id)} today`,
    });
    expect(same.changed).toEqual(['note']);

    const unlinked = await mutate('notes.updateContent', { id: note.id, content: 'Done' });
    expect([...unlinked.changed].sort()).toEqual(['mention', 'note']);
    expect(await data<Mention[]>('mentions.list', { targetId: task.id })).toEqual([]);
  });

  it('refuses an id of anything that cannot be mentioned', async () => {
    for (const targetId of ['wsp_1', 'cal_1', 'not an id', undefined]) {
      expect(await call('mentions.list', { targetId })).toMatchObject({
        ok: false,
        error: { data: { code: 'invalid_input' } },
      });
    }
  });
});
