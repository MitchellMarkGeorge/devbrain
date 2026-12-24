import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { EventId, ExternalSourceId, IntegrationId, ProjectId, TaskId } from '@common/ids';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { projects as projectsTable } from '@main/db/schema/projects';
import { events as eventsTable } from '@main/db/schema/events';
import { calendars as calendarsTable } from '@main/db/schema/calendars';
import { createDb } from '../utils';
import { FakeCipher } from '../__mocks__/fake-cipher';
import {
  createFakeCalendarProvider,
  createFakeProvider,
  FakeCalendarProvider,
  FakeProvider,
  fakeRegistry,
  FAKE_ACCESS_TOKEN,
  FAKE_ACCOUNT,
  FAKE_API_KEY,
  FAKE_REFRESH_TOKEN,
} from '../sync/fake-provider';
import { applyDisconnect } from '../../integrations/disconnect';
import { SyncEngine } from '../../sync/engine';
import { SyncStateManager } from '../../sync/sync-state';
import { SyncWriter } from '../../sync/writer';
import { TaskReconciler } from '../../sync/task-reconciler';
import { SyncRunOutcome, SyncSkipReason } from '../../sync/types';
import { CURSOR_OVERLAP_MS, REVOKE_TIMEOUT_MS } from '../../sync/constants';
import { SearchService } from '../../search/service';
import { CredentialStore } from '../../integrations/credential-store';
import { IntegrationChange, IntegrationService } from '../../integrations/service';
import { DetachService, TaskLinkChange } from '../../integrations/detach';
import { OAuthClient } from '../../integrations/oauth/types';
import {
  AuthType,
  EventKind,
  EventStatus,
  IntegrationStatus,
  LinkState,
  ProjectStatus,
  Provider as ProviderId,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import { ExternalEvent, ExternalProject, ExternalTask } from '../../integrations/types';
import { TaskService } from '../../tasks/service';
import { ProjectService } from '../../projects/service';
import { EventService } from '../../events/service';
import { NoteService } from '../../notes/service';
import {
  IntegrationAccountMismatchError,
  IntegrationAuthError,
  IntegrationBusyError,
  NotFoundError,
  ProviderUnavailableError,
} from '../../shared/errors';
import { toDateString } from '@common/dates';

const CREATED = new Date('2026-01-15T09:00:00Z');
const V1 = new Date('2026-10-01T12:00:00Z');
const V2 = new Date('2026-10-02T12:00:00Z');
const TOMORROW = new Date(Date.now() + 24 * 60 * 60 * 1000);
const TOMORROW_DAY = toDateString(TOMORROW);
const CALENDAR = 'ada@example.com';
const OTHER_CALENDAR = 'team@group.calendar.example.com';

let db: BetterSQLite3Database;
let workspacePath: string;
let linear: FakeProvider;
let google: FakeCalendarProvider;
let oauth: {
  authorize: ReturnType<typeof vi.fn<OAuthClient['authorize']>>;
  refresh: ReturnType<typeof vi.fn<OAuthClient['refresh']>>;
  revoke: ReturnType<typeof vi.fn<OAuthClient['revoke']>>;
};
let credentials: CredentialStore;
let service: IntegrationService;
let engine: SyncEngine;
let detach: DetachService;
let tasks: TaskService;
let projects: ProjectService;
let events: EventService;
let notes: NoteService;
let itemCount = 0;

function issue(overrides: Partial<ExternalTask> = {}): ExternalTask {
  itemCount += 1;
  return {
    externalId: `issue-${itemCount}`,
    key: `ENG-${itemCount}`,
    url: `https://linear.app/acme/issue/ENG-${itemCount}`,
    title: `Issue ${itemCount}`,
    description: null,
    status: TaskStatus.NOT_STARTED,
    priority: TaskPriority.LOW,
    statusLabel: 'Todo',
    priorityLabel: 'Low',
    startDate: null,
    dueDate: null,
    completedAt: null,
    createdAt: CREATED,
    updatedAt: V1,
    parentExternalId: null,
    parentKey: null,
    parentTitle: null,
    projectExternalId: null,
    assignedToViewer: true,
    hidden: false,
    ...overrides,
  };
}

function project(overrides: Partial<ExternalProject> = {}): ExternalProject {
  itemCount += 1;
  return {
    externalId: `project-${itemCount}`,
    url: `https://linear.app/acme/project/project-${itemCount}`,
    title: `Project ${itemCount}`,
    description: null,
    status: ProjectStatus.ACTIVE,
    statusLabel: 'Started',
    startDate: null,
    dueDate: null,
    color: null,
    completedAt: null,
    createdAt: CREATED,
    updatedAt: V1,
    ...overrides,
  };
}

function event(overrides: Partial<ExternalEvent> = {}): ExternalEvent {
  itemCount += 1;
  const calendarId = overrides.calendarId ?? CALENDAR;
  return {
    externalId: `${calendarId}:event-${itemCount}`,
    calendarId,
    url: `https://calendar.example.com/event-${itemCount}`,
    title: `Event ${itemCount}`,
    description: null,
    startAt: new Date('2026-10-20T10:00:00Z'),
    endAt: new Date('2026-10-20T11:00:00Z'),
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
    createdAt: CREATED,
    updatedAt: V1,
    ...overrides,
  };
}

async function connectLinear(): Promise<{ id: IntegrationId; sourceId: ExternalSourceId }> {
  const integration = await service.connectWithApiKey(ProviderId.LINEAR, FAKE_API_KEY);
  return { id: integration.id, sourceId: integration.sources[0].id };
}

async function connectCalendar(): Promise<{ id: IntegrationId; sourceId: ExternalSourceId }> {
  const integration = await service.connectWithOAuth(ProviderId.GOOGLE_CALENDAR);
  return { id: integration.id, sourceId: integration.sources[0].id };
}

// mirrors the issues and projects by running the engine against the fake provider
async function syncTasks(
  sourceId: ExternalSourceId,
  items: ExternalTask[],
  projectItems: ExternalProject[] = [],
  removedIds: string[] = [],
) {
  linear.tasks.script({ tasks: items, projects: projectItems, removedIds });
  const result = await engine.runSource(sourceId);
  expect(result.outcome).toBe(SyncRunOutcome.COMPLETED);
}

// mirrors the events of the primary calendar
async function syncEvents(sourceId: ExternalSourceId, items: ExternalEvent[]) {
  google.calendars.events.set(CALENDAR, items);
  const result = await engine.runSource(sourceId);
  expect(result.outcome).toBe(SyncRunOutcome.COMPLETED);
}

// an item's link by its provider id, whatever its source, now null after a disconnect
function linkOf(item: { externalId: string }) {
  return db.select().from(externalLinks).where(eq(externalLinks.externalId, item.externalId)).get();
}

function taskIdOf(item: ExternalTask): TaskId {
  return linkOf(item)!.taskId!;
}

function projectIdOf(item: ExternalProject): ProjectId {
  return linkOf(item)!.projectId!;
}

function eventIdOf(item: ExternalEvent): EventId {
  return linkOf(item)!.eventId!;
}

function taskRow(id: TaskId) {
  return db.select().from(tasksTable).where(eq(tasksTable.id, id)).get();
}

function projectRow(id: ProjectId) {
  return db.select().from(projectsTable).where(eq(projectsTable.id, id)).get();
}

function eventRow(id: EventId) {
  return db.select().from(eventsTable).where(eq(eventsTable.id, id)).get();
}

// a promise settled from outside, to hold a provider call open
function held<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => (resolve = settle));
  return { promise, resolve };
}

// whether the database connection is inside a transaction now; createDb's type leaves out $client
function inTransaction(): boolean {
  return (db as typeof db & { $client: Database.Database }).$client.inTransaction;
}

function indexed(): string[] {
  return db
    .all<{ entityId: string }>(sql`SELECT entity_id AS entityId FROM search_index`)
    .map((row) => row.entityId);
}

// every row a disconnect could touch, to show that something changed nothing
function snapshot() {
  return {
    integrations: db.select().from(integrations).all(),
    sources: db.select().from(externalSources).all(),
    links: db.select().from(externalLinks).all(),
    tasks: db.select().from(tasksTable).all(),
    projects: db.select().from(projectsTable).all(),
    events: db.select().from(eventsTable).all(),
    calendars: db.select().from(calendarsTable).all(),
  };
}

beforeEach(async () => {
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-disconnect-'));
  await fs.mkdir(path.join(workspacePath, 'notes'), { recursive: true });
  db = createDb();
  linear = createFakeProvider();
  google = createFakeCalendarProvider();
  oauth = {
    // hands out a token that never expires, without a browser
    authorize: vi.fn<OAuthClient['authorize']>(async (config) => ({
      tokens: {
        accessToken: FAKE_ACCESS_TOKEN,
        refreshToken: FAKE_REFRESH_TOKEN,
        expiresAt: null,
        scopes: config.scopes,
      },
      finish: () => {},
    })),
    refresh: vi.fn<OAuthClient['refresh']>(async () => {
      throw new Error('not refreshed in these tests');
    }),
    revoke: vi.fn<OAuthClient['revoke']>(async () => {}),
  };
  const providers = fakeRegistry(linear, google);
  credentials = new CredentialStore(db, { cipher: new FakeCipher() });
  const search = new SearchService(db, workspacePath);
  service = new IntegrationService(db, { credentials, providers, oauth });
  // as Workspace does: deleted items leave search in the disconnect's own transaction
  service.onChange((change) => {
    if (change.type !== 'disconnected') return;
    const { taskIds, projectIds, eventIds } = change.deleted;
    search.removeFromIndex([...taskIds, ...projectIds, ...eventIds]);
  });
  const writer = new SyncWriter(db, search);
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const syncState = new SyncStateManager(db);
  engine = new SyncEngine(db, { integrations: service, syncState, writer, logger });
  detach = new DetachService(db, new TaskReconciler({ db, integrations: service, writer, logger }));
  tasks = new TaskService(db);
  projects = new ProjectService(db, new TaskService(db));
  events = new EventService(db);
  notes = new NoteService(db, workspacePath);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('IntegrationService — disable and enable', () => {
  const since = new Date(V2.getTime() - CURSOR_OVERLAP_MS).toISOString();

  it('disabling a source freezes its mirrored rows; enabling it resumes from the saved cursor', async () => {
    const { sourceId } = await connectLinear();
    await syncTasks(sourceId, [issue({ updatedAt: V2 })], [project()]);
    const before = snapshot();

    service.setSourceEnabled(sourceId, false);
    const skipped = await engine.runSource(sourceId);

    expect(skipped).toMatchObject({
      outcome: SyncRunOutcome.SKIPPED,
      skipReason: SyncSkipReason.SOURCE_DISABLED,
    });
    const frozen = snapshot();
    expect({ ...frozen, sources: [] }).toEqual({ ...before, sources: [] });
    expect(frozen.sources[0].cursor).toEqual(before.sources[0].cursor);

    service.setSourceEnabled(sourceId, true);
    await syncTasks(sourceId, []);

    expect(linear.tasks.pulls).toHaveLength(2);
    expect(linear.tasks.pulls[1].query).toEqual({ changedSince: since });
    expect(snapshot().tasks).toEqual(before.tasks);
  });

  it('disabling the integration freezes every source; enabling it resumes from the saved cursors', async () => {
    const { id, sourceId } = await connectLinear();
    const item = issue({ updatedAt: V2 });
    await syncTasks(sourceId, [item]);
    const before = snapshot();

    service.setEnabled(id, false);
    const skipped = await engine.runSource(sourceId);

    expect(skipped.outcome).toBe(SyncRunOutcome.SKIPPED);
    expect(snapshot().tasks).toEqual(before.tasks);
    expect(snapshot().links).toEqual(before.links);
    expect(linkOf(item)!.state).toBe(LinkState.SYNCED);

    service.setEnabled(id, true);
    await syncTasks(sourceId, [{ ...item, title: 'Caught up', updatedAt: V2 }]);

    expect(linear.tasks.pulls[1].query).toEqual({ changedSince: since });
  });

  it('an integration with every source off stays connected and syncs nothing', async () => {
    const integration = await service.connectWithApiKey(ProviderId.LINEAR, FAKE_API_KEY, {
      enableSources: [],
    });

    const result = await engine.runSource(integration.sources[0].id);

    expect(integration.status).toBe(IntegrationStatus.CONNECTED);
    expect(result.skipReason).toBe(SyncSkipReason.SOURCE_DISABLED);
    expect(linear.tasks.pulls).toHaveLength(0);
  });
});

describe('IntegrationService — disconnect, removing synced items', () => {
  it('deletes unlinked tasks; a task with a note is detached and editable', async () => {
    const { id, sourceId } = await connectLinear();
    const plain = issue();
    const noted = issue();
    await syncTasks(sourceId, [plain, noted]);
    const plainId = taskIdOf(plain);
    const notedId = taskIdOf(noted);
    await notes.createNote({ title: 'Notes', linkedTaskId: notedId });
    expect(indexed()).toContain(plainId);

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result).toEqual({
      deleted: { tasks: 1, projects: 0, events: 0 },
      kept: { tasks: 1, projects: 0, events: 0 },
      changed: ['task'],
      revoked: false,
    });
    expect(taskRow(plainId)).toBeUndefined();
    expect(linkOf(plain)).toBeUndefined();
    expect(indexed()).not.toContain(plainId);

    const kept = tasks.getById(notedId);
    expect(kept.external).toMatchObject({
      provider: ProviderId.LINEAR,
      state: LinkState.DETACHED,
      key: noted.key,
      url: noted.url,
    });
    expect(linkOf(noted)!.sourceId).toBeNull();
    const edited = tasks.updateTask(notedId, { title: 'Mine' });
    expect(edited?.title).toBe('Mine');
  });

  it('deletes the integration, its sources and its credentials', async () => {
    const { id } = await connectLinear();

    await service.disconnect(id, { keepLocalCopies: false });

    expect(db.select().from(integrations).all()).toEqual([]);
    expect(db.select().from(externalSources).all()).toEqual([]);
    expect(() => service.getById(id)).toThrow(NotFoundError);
    expect(service.list()).toEqual([]);
  });

  it('keeps a task the user linked to a note or an event; a kept subtask outlives its parent', async () => {
    const { id, sourceId } = await connectLinear();
    const parent = issue();
    const child = issue({ parentExternalId: parent.externalId });
    const withEvent = issue();
    const withNote = issue();
    await syncTasks(sourceId, [parent, child, withEvent, withNote]);
    expect(taskRow(taskIdOf(child))!.parentTaskId).toBe(taskIdOf(parent));
    await notes.createNote({ title: 'Child notes', linkedTaskId: taskIdOf(child) });
    const meeting = events.createEvent({
      title: 'Planning',
      startAt: TOMORROW,
      endAt: new Date(TOMORROW.getTime() + 3600_000),
    });
    tasks.updateLinks(taskIdOf(withEvent), { linkedEventId: meeting.id });
    const source = await notes.createNote({ title: 'Spec' });
    tasks.updateLinks(taskIdOf(withNote), { linkedNoteId: source.id });
    const childId = taskIdOf(child);
    const parentId = taskIdOf(parent);

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result.deleted.tasks).toBe(1);
    expect(result.kept.tasks).toBe(3);
    expect(taskRow(parentId)).toBeUndefined();
    expect(taskRow(childId)!.parentTaskId).toBeNull();
    expect([child, withEvent, withNote].map((item) => linkOf(item)!.state)).toEqual([
      LinkState.DETACHED,
      LinkState.DETACHED,
      LinkState.DETACHED,
    ]);
  });

  it('a mirrored project holding a local task survives as a local project', async () => {
    const { id, sourceId } = await connectLinear();
    const mirrored = project();
    const empty = project();
    const inMirrored = issue({ projectExternalId: mirrored.externalId });
    const inEmpty = issue({ projectExternalId: empty.externalId });
    await syncTasks(sourceId, [inMirrored, inEmpty], [mirrored, empty]);
    const projectId = projectIdOf(mirrored);
    const emptyId = projectIdOf(empty);
    const local = tasks.createTask({ title: 'Mine', dueDate: TOMORROW_DAY, projectId });

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result.deleted).toEqual({ tasks: 2, projects: 1, events: 0 });
    expect(result.kept).toEqual({ tasks: 0, projects: 1, events: 0 });
    expect(projectRow(emptyId)).toBeUndefined();
    expect(indexed()).not.toContain(emptyId);
    const kept = projects.getById(projectId);
    expect(kept.external).toMatchObject({ state: LinkState.DETACHED, url: mirrored.url });
    expect(tasks.getById(local.id).projectId).toBe(projectId);
    const renamed = projects.updateProject(projectId, { title: 'Renamed' });
    expect(renamed?.title).toBe('Renamed');
  });

  it('keeps a project with a note filed under it, or a kept task in it', async () => {
    const { id, sourceId } = await connectLinear();
    const filed = project();
    const holding = project();
    const kept = issue({ projectExternalId: holding.externalId });
    // a provider reports a project for an issue in it; nothing links to this one, so it goes
    const inFiled = issue({ projectExternalId: filed.externalId });
    await syncTasks(sourceId, [kept, inFiled], [filed, holding]);
    await notes.createNote({ title: 'Filed', projectId: projectIdOf(filed) });
    await notes.createNote({ title: 'Task note', linkedTaskId: taskIdOf(kept) });

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result.deleted).toEqual({ tasks: 1, projects: 0, events: 0 });
    expect(result.kept).toEqual({ tasks: 1, projects: 2, events: 0 });
    expect(taskRow(taskIdOf(kept))!.projectId).toBe(projectIdOf(holding));
  });

  it('deletes an unlinked event and keeps a linked one, detached, in a local calendar', async () => {
    google.calendars.calendars.push({
      id: OTHER_CALENDAR,
      name: 'Team',
      primary: false,
      color: null,
      timeZone: 'UTC',
    });
    const { id, sourceId } = await connectCalendar();
    const plain = event();
    const noted = event();
    const tasked = event();
    await syncEvents(sourceId, [plain, noted, tasked]);
    const plainId = eventIdOf(plain);
    const notedId = eventIdOf(noted);
    await notes.createNote({ title: 'Meeting notes', linkedEventId: notedId });
    tasks.createTask({
      title: 'Follow up',
      dueDate: TOMORROW_DAY,
      linkedEventId: eventIdOf(tasked),
    });
    const calendarId = eventRow(notedId)!.calendarId;
    expect(indexed()).toContain(plainId);

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result.deleted).toEqual({ tasks: 0, projects: 0, events: 1 });
    expect(result.kept).toEqual({ tasks: 0, projects: 0, events: 2 });
    expect(result.changed).toEqual(expect.arrayContaining(['event', 'calendar']));
    expect(eventRow(plainId)).toBeUndefined();
    expect(indexed()).not.toContain(plainId);
    expect(events.getById(notedId).external).toMatchObject({
      provider: ProviderId.GOOGLE_CALENDAR,
      state: LinkState.DETACHED,
    });
    const edited = events.updateEvent(notedId, { title: 'Mine' });
    expect(edited.title).toBe('Mine');

    // the calendar holding them is local now; the unselected one, which held nothing, is gone
    const calendarRows = db.select().from(calendarsTable).all();
    expect(calendarRows.map((row) => row.externalId).sort()).toEqual([CALENDAR, null]);
    expect(calendarRows.find((row) => row.id === calendarId)!.sourceId).toBeNull();
  });

  it('deletes a removed task with nothing linked; one with a note stays archived and removed', async () => {
    const { id, sourceId } = await connectLinear();
    const gone = issue();
    const noted = issue();
    await syncTasks(sourceId, [gone, noted]);
    await notes.createNote({ title: 'Notes', linkedTaskId: taskIdOf(noted) });
    await syncTasks(sourceId, [], [], [gone.externalId, noted.externalId]);
    const goneId = taskIdOf(gone);
    const notedId = taskIdOf(noted);
    expect(linkOf(noted)!.state).toBe(LinkState.REMOVED);

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result.deleted.tasks).toBe(1);
    expect(result.kept.tasks).toBe(1);
    expect(taskRow(goneId)).toBeUndefined();
    expect(taskRow(notedId)!.archivedAt).not.toBeNull();
    expect(linkOf(noted)).toMatchObject({ state: LinkState.REMOVED, sourceId: null });
  });

  it("leaves detached items and other integrations' rows alone", async () => {
    const tasksSource = await connectLinear();
    const calendar = await connectCalendar();
    const detachedItem = issue();
    const synced = issue();
    await syncTasks(tasksSource.sourceId, [detachedItem, synced]);
    await syncEvents(calendar.sourceId, [event()]);
    detach.detachTask(taskIdOf(detachedItem));
    const before = snapshot();

    const result = await service.disconnect(tasksSource.id, { keepLocalCopies: false });

    expect(result.deleted.tasks).toBe(1);
    expect(result.kept.tasks).toBe(0);
    expect(taskRow(taskIdOf(detachedItem))).toEqual(
      before.tasks.find((row) => row.id === taskIdOf(detachedItem)),
    );
    const after = snapshot();
    expect(after.events).toEqual(before.events);
    expect(after.calendars).toEqual(before.calendars);
    expect(after.links.filter((link) => link.eventId)).toEqual(
      before.links.filter((link) => link.eventId),
    );
    expect(after.sources).toEqual(
      before.sources.filter((source) => source.integrationId === calendar.id),
    );
  });
});

describe('IntegrationService — disconnect, removing synced items, a kept series', () => {
  it('keeps the changed occurrences of a series it keeps', async () => {
    const { id, sourceId } = await connectCalendar();
    const series = event({
      recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=5',
      startAt: new Date('2026-10-20T10:00:00Z'),
      endAt: new Date('2026-10-20T11:00:00Z'),
    });
    // the 27 October meeting, moved to the 28th in Google
    const moved = event({
      recurringEventExternalId: series.externalId,
      originalStartAt: new Date('2026-10-27T10:00:00Z'),
      startAt: new Date('2026-10-28T15:00:00Z'),
      endAt: new Date('2026-10-28T16:00:00Z'),
    });
    await syncEvents(sourceId, [series, moved]);
    const seriesId = eventIdOf(series);
    const movedId = eventIdOf(moved);
    // notes on another of its meetings keep the series
    await notes.createNote({
      title: 'Meeting notes',
      linkedEventId: seriesId,
      linkedEventOriginalStart: new Date('2026-11-03T10:00:00Z'),
    });
    const before = events.getById(seriesId).exdates;

    expect(service.previewDisconnect(id)).toMatchObject({
      deleted: { events: 0 },
      kept: { events: 2 },
    });
    await service.disconnect(id, { keepLocalCopies: false });

    // without the row, the meeting would be back on the 27th at its original time
    expect(eventRow(movedId)).toMatchObject({ seriesId });
    expect(events.getById(seriesId).exdates).toEqual(before);
  });
});

describe('IntegrationService — disconnect, keeping local copies', () => {
  it('keeps every task and project, all detached, with their badge data', async () => {
    const { id, sourceId } = await connectLinear();
    const mirrored = project();
    const items = [issue({ projectExternalId: mirrored.externalId }), issue(), issue()];
    await syncTasks(sourceId, items, [mirrored]);
    const before = snapshot();

    const result = await service.disconnect(id, { keepLocalCopies: true });

    expect(result.deleted).toEqual({ tasks: 0, projects: 0, events: 0 });
    expect(result.kept).toEqual({ tasks: 3, projects: 1, events: 0 });
    expect(snapshot().tasks).toEqual(before.tasks);
    for (const item of items) {
      const task = tasks.getById(taskIdOf(item));
      expect(task.external).toEqual({
        provider: ProviderId.LINEAR,
        state: LinkState.DETACHED,
        key: item.key,
        url: item.url,
        statusLabel: item.statusLabel,
        priorityLabel: item.priorityLabel,
        lastSyncedAt: linkOf(item)!.lastSyncedAt,
      });
      expect(linkOf(item)!.sourceId).toBeNull();
    }
    expect(projects.getById(projectIdOf(mirrored)).external?.state).toBe(LinkState.DETACHED);
  });

  it('keeps every event, detached', async () => {
    const { id, sourceId } = await connectCalendar();
    const items = [event(), event()];
    await syncEvents(sourceId, items);

    const result = await service.disconnect(id, { keepLocalCopies: true });

    expect(result.kept.events).toBe(2);
    expect(items.map((item) => linkOf(item)!.state)).toEqual([
      LinkState.DETACHED,
      LinkState.DETACHED,
    ]);
  });
});

// SQLite refuses a statement with more than 32,766 bound parameters, and the tasks' ids were bound
// twice: past 16,383 tasks the disconnect threw, and the integration could not be removed this way
describe('applyDisconnect — past SQLite’s parameter limit', () => {
  it('deletes any number of tasks, projects and events', () => {
    const ids = <T extends string>(prefix: string) =>
      Array.from({ length: 33_000 }, (_, i) => `${prefix}_${i}` as T);
    const plan = {
      integrationId: 'int_none' as IntegrationId,
      deleted: {
        taskIds: ids<TaskId>('tsk'),
        projectIds: ids<ProjectId>('prj'),
        eventIds: ids<EventId>('evt'),
      },
      kept: { taskIds: [], projectIds: [], eventIds: [] },
    };
    expect(() => db.transaction((tx) => applyDisconnect(tx, plan))).not.toThrow();
  });
});

describe('IntegrationService — previewDisconnect', () => {
  it('counts what disconnect then deletes and keeps, and writes nothing', async () => {
    const tasksSource = await connectLinear();
    const calendar = await connectCalendar();
    const mirrored = project();
    const lonely = project();
    const noted = issue({ projectExternalId: mirrored.externalId });
    await syncTasks(
      tasksSource.sourceId,
      [noted, issue({ projectExternalId: lonely.externalId }), issue()],
      [mirrored, lonely],
    );
    const linkedEvent = event();
    await syncEvents(calendar.sourceId, [linkedEvent, event(), event()]);
    await notes.createNote({ title: 'Task note', linkedTaskId: taskIdOf(noted) });
    await notes.createNote({ title: 'Event note', linkedEventId: eventIdOf(linkedEvent) });
    const before = snapshot();

    const taskPreview = service.previewDisconnect(tasksSource.id);
    const eventPreview = service.previewDisconnect(calendar.id);

    expect(snapshot()).toEqual(before);
    expect(taskPreview).toEqual({
      deleted: { tasks: 2, projects: 1, events: 0 },
      kept: { tasks: 1, projects: 1, events: 0 },
    });
    expect(eventPreview).toEqual({
      deleted: { tasks: 0, projects: 0, events: 2 },
      kept: { tasks: 0, projects: 0, events: 1 },
    });

    const taskResult = await service.disconnect(tasksSource.id, { keepLocalCopies: false });
    const eventResult = await service.disconnect(calendar.id, { keepLocalCopies: false });

    expect(taskResult).toMatchObject(taskPreview);
    expect(eventResult).toMatchObject(eventPreview);
    const after = snapshot();
    expect(after.tasks).toHaveLength(before.tasks.length - 2);
    expect(after.projects).toHaveLength(before.projects.length - 1);
    expect(after.events).toHaveLength(before.events.length - 2);
  });

  it('throws NotFoundError for an unknown integration', async () => {
    expect(() => service.previewDisconnect('int_missing' as IntegrationId)).toThrow(NotFoundError);
  });
});

describe('IntegrationService — disconnect, the disconnected change', () => {
  it('is sent once, inside the removal, once the rows are gone', async () => {
    const { id, sourceId } = await connectLinear();
    const item = issue();
    await syncTasks(sourceId, [item]);
    const taskId = taskIdOf(item);
    // what the listener saw: whether it ran inside the transaction, and what was still there
    const seen: unknown[] = [];
    service.onChange((change: IntegrationChange) =>
      seen.push({
        change,
        inTransaction: inTransaction(),
        integrations: db.select().from(integrations).all().length,
        link: linkOf(item)?.state,
      }),
    );

    await service.disconnect(id, { keepLocalCopies: false });

    expect(seen).toEqual([
      {
        change: {
          type: 'disconnected',
          integrationId: id,
          sourceIds: [sourceId],
          deleted: { taskIds: [taskId], projectIds: [], eventIds: [] },
          changed: ['task'],
        },
        // so a listener's database writes, such as search dropping the ids, commit with it
        inTransaction: true,
        integrations: 0,
        link: undefined,
      },
    ]);
    expect(inTransaction()).toBe(false);
  });

  it('a listener that throws does not stop the disconnect', async () => {
    const { id } = await connectLinear();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    service.onChange(() => {
      throw new Error('listener failed');
    });

    await service.disconnect(id, { keepLocalCopies: false });

    expect(db.select().from(integrations).all()).toEqual([]);
    expect(error).toHaveBeenCalled();
  });
});

describe('IntegrationService — disconnect, revoking credentials', () => {
  it('revokes an OAuth grant at the provider once the rows are gone and sync has stopped', async () => {
    const { id } = await connectCalendar();
    const order: string[] = [];
    service.onChange((change) => order.push(change.type));
    let integrationsAtRevoke: number | null = null;
    oauth.revoke.mockImplementationOnce(async () => {
      order.push('revoked');
      integrationsAtRevoke = db.select().from(integrations).all().length;
    });

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result.revoked).toBe(true);
    expect(oauth.revoke).toHaveBeenCalledOnce();
    const [config, tokens, opts] = oauth.revoke.mock.calls[0];
    expect(config).toBe(google.oauth);
    expect(tokens).toMatchObject({
      accessToken: FAKE_ACCESS_TOKEN,
      refreshToken: FAKE_REFRESH_TOKEN,
    });
    expect(opts?.signal).toBeInstanceOf(AbortSignal);
    // with the tokens read before the transaction deleted them
    expect(order).toEqual(['disconnected', 'revoked']);
    expect(integrationsAtRevoke).toBe(0);
  });

  it('a revoke that never answers is given up on after the timeout', async () => {
    const { id } = await connectCalendar();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // ignores the signal, so only the timeout ends the wait
      oauth.revoke.mockImplementationOnce(() => new Promise(() => {}));

      const disconnecting = service.disconnect(id, { keepLocalCopies: false });
      await vi.advanceTimersByTimeAsync(REVOKE_TIMEOUT_MS);

      await expect(disconnecting).resolves.toMatchObject({ revoked: false });
      expect(db.select().from(integrations).all()).toEqual([]);
      // a timeout is the provider being unreachable, as for any other request
      expect(warn).toHaveBeenCalledWith(
        'Revoking credentials at the provider failed error=ProviderUnavailableError',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('a revocation failure does not block the disconnect', async () => {
    const { id, sourceId } = await connectCalendar();
    const item = event();
    await syncEvents(sourceId, [item]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    oauth.revoke.mockRejectedValueOnce(new ProviderUnavailableError('provider is down'));

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result).toMatchObject({ revoked: false, deleted: { events: 1 } });
    expect(db.select().from(integrations).all()).toEqual([]);
    expect(linkOf(item)).toBeUndefined();
    // the error's name only: a message could quote a token
    expect(warn).toHaveBeenCalledWith(
      'Revoking credentials at the provider failed error=ProviderUnavailableError',
    );
  });

  it('disconnects with credentials that can no longer be read, revoking nothing', async () => {
    const { id } = await connectCalendar();
    db.update(integrations)
      .set({ credentials: Buffer.from('not ciphertext') })
      .where(eq(integrations.id, id))
      .run();

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result.revoked).toBe(false);
    expect(oauth.revoke).not.toHaveBeenCalled();
    expect(db.select().from(integrations).all()).toEqual([]);
  });

  it('revokes nothing for an API key', async () => {
    const { id } = await connectLinear();

    const result = await service.disconnect(id, { keepLocalCopies: false });

    expect(result.revoked).toBe(false);
    expect(oauth.revoke).not.toHaveBeenCalled();
  });

  it('throws NotFoundError for an unknown integration, emitting nothing', async () => {
    const changes: IntegrationChange[] = [];
    service.onChange((change) => changes.push(change));

    await expect(
      service.disconnect('int_missing' as IntegrationId, { keepLocalCopies: false }),
    ).rejects.toThrow(NotFoundError);
    expect(changes).toEqual([]);
  });
});

describe('IntegrationService — connecting the same account again', () => {
  it('reconnect after keep: the next sync re-points links by externalId; no duplicates', async () => {
    const first = await connectLinear();
    const mirrored = project();
    const inProject = issue({ projectExternalId: mirrored.externalId });
    const loose = issue();
    await syncTasks(first.sourceId, [inProject, loose], [mirrored]);
    const before = snapshot();
    await service.disconnect(first.id, { keepLocalCopies: true });

    const second = await connectLinear();
    await syncTasks(second.sourceId, [inProject, loose], [mirrored]);

    const after = snapshot();
    expect(after.tasks.map((row) => row.id)).toEqual(before.tasks.map((row) => row.id));
    expect(after.projects.map((row) => row.id)).toEqual(before.projects.map((row) => row.id));
    expect(after.links.map((link) => link.id)).toEqual(before.links.map((link) => link.id));
    expect(after.links.every((link) => link.sourceId === second.sourceId)).toBe(true);
    // the tasks stay the user's copies until reattached, and so does the project: it holds no
    // synced task, only a detached copy, so the run's end leaves it detached
    expect(linkOf(loose)!.state).toBe(LinkState.DETACHED);
    expect(linkOf(mirrored)!.state).toBe(LinkState.DETACHED);

    linear.tasks.respondToLookup = ({ externalIds }) => ({
      tasks: externalIds.includes(loose.externalId) ? [{ ...loose, title: 'Fresh' }] : [],
    });
    const reattached = await detach.reattachTask(taskIdOf(loose));
    expect(reattached).toMatchObject({ title: 'Fresh', external: { state: LinkState.SYNCED } });

    // reattaching its task brings the project back into scope, synced again
    linear.tasks.respondToLookup = ({ externalIds }) => ({
      tasks: externalIds.includes(inProject.externalId) ? [inProject] : [],
      projects: [mirrored],
    });
    await detach.reattachTask(taskIdOf(inProject));
    expect(linkOf(mirrored)!.state).toBe(LinkState.SYNCED);
  });

  it('reconnect after remove: kept copies are matched and deleted items come back once', async () => {
    const first = await connectLinear();
    const noted = issue();
    const plain = issue();
    await syncTasks(first.sourceId, [noted, plain]);
    const notedId = taskIdOf(noted);
    await notes.createNote({ title: 'Notes', linkedTaskId: notedId });
    await service.disconnect(first.id, { keepLocalCopies: false });

    const second = await connectLinear();
    await syncTasks(second.sourceId, [noted, plain]);

    expect(db.select().from(tasksTable).all()).toHaveLength(2);
    expect(db.select().from(externalLinks).all()).toHaveLength(2);
    expect(linkOf(noted)).toMatchObject({ sourceId: second.sourceId, taskId: notedId });
    expect(linkOf(plain)).toMatchObject({ sourceId: second.sourceId, state: LinkState.SYNCED });
  });

  it('a removed task left by a disconnect is restored when it returns', async () => {
    const first = await connectLinear();
    const noted = issue();
    await syncTasks(first.sourceId, [noted]);
    await notes.createNote({ title: 'Notes', linkedTaskId: taskIdOf(noted) });
    await syncTasks(first.sourceId, [], [], [noted.externalId]);
    await service.disconnect(first.id, { keepLocalCopies: true });

    const second = await connectLinear();
    await syncTasks(second.sourceId, [{ ...noted, updatedAt: V2 }]);

    expect(linkOf(noted)).toMatchObject({ sourceId: second.sourceId, state: LinkState.SYNCED });
    expect(taskRow(taskIdOf(noted))!.archivedAt).toBeNull();
    expect(db.select().from(tasksTable).all()).toHaveLength(1);
  });

  it('reconnecting a calendar account matches its calendars and events through OAuth', async () => {
    const first = await connectCalendar();
    const items = [event(), event()];
    await syncEvents(first.sourceId, items);
    const before = snapshot();
    await service.disconnect(first.id, { keepLocalCopies: true });

    const second = await connectCalendar();
    await syncEvents(second.sourceId, items);

    const after = snapshot();
    expect(after.events.map((row) => row.id)).toEqual(before.events.map((row) => row.id));
    expect(after.calendars.map((row) => row.id)).toEqual(before.calendars.map((row) => row.id));
    expect(after.calendars.find((row) => row.externalId === CALENDAR)!.sourceId).toBe(
      second.sourceId,
    );
    expect(after.links.every((link) => link.sourceId === second.sourceId)).toBe(true);
  });

  it("does not match another provider's copies", async () => {
    const first = await connectCalendar();
    const shared = event({ externalId: 'issue-shared' });
    await syncEvents(first.sourceId, [shared]);
    await service.disconnect(first.id, { keepLocalCopies: true });

    const tasksSource = await connectLinear();
    await syncTasks(tasksSource.sourceId, [issue({ externalId: 'issue-shared' })]);

    const links = db.select().from(externalLinks).all();
    expect(links).toHaveLength(2);
    expect(links.find((link) => link.eventId)!.sourceId).toBeNull();
  });
});

describe('DetachService — kept copies after connecting the same account again', () => {
  // answers a reattach's lookup with these items, by external id; anything else is gone
  function provide(...items: ExternalTask[]) {
    linear.tasks.respondToLookup = ({ externalIds }) => ({
      tasks: items.filter((item) => externalIds.includes(item.externalId)),
      gone: externalIds.filter((id) => !items.some((item) => item.externalId === id)),
    });
  }

  it('counts the tasks a disconnect kept once a sync matches them, not the ones the user detached', async () => {
    const first = await connectLinear();
    const parent = issue();
    const child = issue({ parentExternalId: parent.externalId });
    const ownChoice = issue();
    await syncTasks(first.sourceId, [parent, child, ownChoice]);
    detach.detachTask(taskIdOf(ownChoice));
    await service.disconnect(first.id, { keepLocalCopies: true });

    const second = await connectLinear();
    // not matched yet: the copies have no source until the first sync sees them
    expect(detach.keptCopies(second.id)).toEqual({ tasks: 0 });
    await syncTasks(second.sourceId, [parent, child, ownChoice]);

    expect(detach.keptCopies(second.id)).toEqual({ tasks: 2 });
  });

  it('counts a task kept for its note when the disconnect removed the rest', async () => {
    const first = await connectLinear();
    const noted = issue();
    await syncTasks(first.sourceId, [noted, issue()]);
    await notes.createNote({ title: 'Notes', linkedTaskId: taskIdOf(noted) });
    await service.disconnect(first.id, { keepLocalCopies: false });

    const second = await connectLinear();
    await syncTasks(second.sourceId, [noted]);

    expect(detach.keptCopies(second.id)).toEqual({ tasks: 1 });
  });

  it('reattaches each kept task with its subtasks, replacing local edits', async () => {
    const first = await connectLinear();
    const parent = issue();
    const child = issue({ parentExternalId: parent.externalId });
    const loose = issue();
    await syncTasks(first.sourceId, [parent, child, loose]);
    await service.disconnect(first.id, { keepLocalCopies: true });
    tasks.updateTask(taskIdOf(loose), { title: 'Edited after the disconnect' });
    const second = await connectLinear();
    await syncTasks(second.sourceId, [parent, child, loose]);
    provide(parent, child, { ...loose, title: 'From Linear' });
    const changes: TaskLinkChange[] = [];
    detach.onChange((change) => changes.push(change));

    const lookupsBefore = linear.tasks.lookups.length;

    const result = await detach.reattachKept(second.id);

    expect(result).toEqual({ reattached: 3, failed: [] });
    // one provider lookup for both kept tasks and the subtask
    expect(linear.tasks.lookups.slice(lookupsBefore).map((lookup) => lookup.externalIds)).toEqual([
      [parent.externalId, child.externalId, loose.externalId],
    ]);
    for (const item of [parent, child, loose]) {
      expect(linkOf(item)!.state).toBe(LinkState.SYNCED);
    }
    expect(taskRow(taskIdOf(child))!.parentTaskId).toBe(taskIdOf(parent));
    expect(taskRow(taskIdOf(loose))!.title).toBe('From Linear');
    // one reattach per top-level kept task; the subtask goes with its parent
    expect(changes.map((change) => [change.type, 'taskId' in change && change.taskId])).toEqual([
      ['reattached', taskIdOf(parent)],
      ['reattached', taskIdOf(loose)],
    ]);
    expect(detach.keptCopies(second.id)).toEqual({ tasks: 0 });
    // the marker went with the reattach, so a later detach is the user's own
    detach.detachTask(taskIdOf(loose));
    expect(detach.keptCopies(second.id)).toEqual({ tasks: 0 });
  });

  it('leaves a task whose issue is gone local, reports why, and offers it no more', async () => {
    const first = await connectLinear();
    const kept = issue();
    const gone = issue();
    await syncTasks(first.sourceId, [kept, gone]);
    await service.disconnect(first.id, { keepLocalCopies: true });
    const second = await connectLinear();
    await syncTasks(second.sourceId, [kept, gone]);
    provide(kept);
    const changes: TaskLinkChange[] = [];
    detach.onChange((change) => changes.push(change));

    const result = await detach.reattachKept(second.id);

    expect(result).toEqual({
      reattached: 1,
      failed: [
        {
          taskId: taskIdOf(gone),
          message: `Task ${gone.key} can't be reattached because it was deleted`,
        },
      ],
    });
    expect(linkOf(gone)!.state).toBe(LinkState.DETACHED);
    // refused for good: no longer offered, as if kept local
    expect(detach.keptCopies(second.id)).toEqual({ tasks: 0 });
    expect(changes).toContainEqual({
      type: 'kept_local',
      integrationId: second.id,
      taskIds: [taskIdOf(gone)],
    });
  });

  it('still offers what is refused only while its source is switched off', async () => {
    const first = await connectLinear();
    const kept = issue();
    await syncTasks(first.sourceId, [kept]);
    await service.disconnect(first.id, { keepLocalCopies: true });
    const second = await connectLinear();
    await syncTasks(second.sourceId, [kept]);
    service.setSourceEnabled(second.sourceId, false);

    const result = await detach.reattachKept(second.id);

    expect(result.failed).toHaveLength(1);
    expect(detach.keptCopies(second.id)).toEqual({ tasks: 1 });
  });

  it('stops on rejected credentials, moving nothing more', async () => {
    const first = await connectLinear();
    const items = [issue(), issue()];
    await syncTasks(first.sourceId, items);
    await service.disconnect(first.id, { keepLocalCopies: true });
    const second = await connectLinear();
    await syncTasks(second.sourceId, items);
    linear.tasks.respondToLookup = () => {
      throw new IntegrationAuthError('rejected');
    };

    const changes: TaskLinkChange[] = [];
    detach.onChange((change) => changes.push(change));

    await expect(detach.reattachKept(second.id)).rejects.toThrow(IntegrationAuthError);
    // both asked for in the one lookup, and the integration moved to needs_reauth
    expect(linear.tasks.lookups.at(-1)!.externalIds).toEqual(items.map((item) => item.externalId));
    expect(changes).toEqual([]);
    expect(service.getById(second.id).status).toBe(IntegrationStatus.NEEDS_REAUTH);
    expect(detach.keptCopies(second.id)).toEqual({ tasks: 2 });
  });

  it('writes nothing when the provider is down', async () => {
    const first = await connectLinear();
    const items = [issue(), issue()];
    await syncTasks(first.sourceId, items);
    await service.disconnect(first.id, { keepLocalCopies: true });
    const second = await connectLinear();
    await syncTasks(second.sourceId, items);
    linear.tasks.respondToLookup = () => {
      throw new ProviderUnavailableError('Linear is down');
    };
    const changes: TaskLinkChange[] = [];
    detach.onChange((change) => changes.push(change));

    await expect(detach.reattachKept(second.id)).rejects.toThrow(ProviderUnavailableError);

    expect(detach.keptCopies(second.id)).toEqual({ tasks: 2 });
    expect(items.map((item) => linkOf(item)!.state)).toEqual([
      LinkState.DETACHED,
      LinkState.DETACHED,
    ]);
    expect(changes).toEqual([]);
  });

  it('keeping them local stops offering them and leaves the tasks as they are', async () => {
    const first = await connectLinear();
    const item = issue();
    await syncTasks(first.sourceId, [item]);
    await service.disconnect(first.id, { keepLocalCopies: true });
    const second = await connectLinear();
    await syncTasks(second.sourceId, [item]);
    const before = taskRow(taskIdOf(item));
    const changes: TaskLinkChange[] = [];
    detach.onChange((change) => changes.push(change));

    detach.keepKeptLocal(second.id);

    expect(detach.keptCopies(second.id)).toEqual({ tasks: 0 });
    expect(linkOf(item)!.state).toBe(LinkState.DETACHED);
    expect(taskRow(taskIdOf(item))).toEqual(before);
    expect(changes).toEqual([
      { type: 'kept_local', integrationId: second.id, taskIds: [taskIdOf(item)] },
    ]);
    // nothing left to keep: no change
    detach.keepKeptLocal(second.id);
    expect(changes).toHaveLength(1);
  });

  it('throws NotFoundError for an unknown integration', async () => {
    const missing = 'int_missing' as IntegrationId;
    expect(() => detach.keptCopies(missing)).toThrow(NotFoundError);
    expect(() => detach.keepKeptLocal(missing)).toThrow(NotFoundError);
    await expect(detach.reattachKept(missing)).rejects.toThrow(NotFoundError);
  });
});

describe('IntegrationService — reconnect', () => {
  it('stores a new API key, keeps the sources and cursors, and asks for a sync', async () => {
    const { id, sourceId } = await connectLinear();
    const item = issue({ updatedAt: V2 });
    await syncTasks(sourceId, [item]);
    service.markNeedsReauth(id);
    const sourcesBefore = snapshot().sources;
    linear.getAccount = async (auth) => {
      expect(auth.authorization).toBe('new_api_key');
      return FAKE_ACCOUNT;
    };
    const changes: IntegrationChange[] = [];
    service.onChange((change) => changes.push(change));

    const reconnected = await service.reconnect(id, {
      type: AuthType.API_KEY,
      apiKey: ' new_api_key ',
    });

    expect(reconnected).toMatchObject({ id, status: IntegrationStatus.CONNECTED });
    expect(snapshot().sources).toEqual(sourcesBefore);
    expect(changes).toEqual([
      {
        type: 'status_changed',
        integrationId: id,
        status: IntegrationStatus.CONNECTED,
        previous: IntegrationStatus.NEEDS_REAUTH,
      },
    ]);
    await expect(credentials.getAuth(id)).resolves.toEqual({ authorization: 'new_api_key' });
    expect(linkOf(item)!.state).toBe(LinkState.SYNCED);
  });

  it('with a different account is rejected and changes nothing', async () => {
    const { id, sourceId } = await connectLinear();
    await syncTasks(sourceId, [issue()]);
    service.markNeedsReauth(id);
    const before = snapshot();
    linear.getAccount = async () => ({
      accountId: 'org-2:user-9',
      label: 'Grace Hopper, Navy',
      userId: 'user-9',
    });
    const changes: IntegrationChange[] = [];
    service.onChange((change) => changes.push(change));

    await expect(
      service.reconnect(id, { type: AuthType.API_KEY, apiKey: 'someone_elses_key' }),
    ).rejects.toThrow(IntegrationAccountMismatchError);

    expect(snapshot()).toEqual(before);
    expect(changes).toEqual([]);
    await expect(credentials.getAuth(id)).resolves.toEqual({ authorization: FAKE_API_KEY });
  });

  it('a rejected key changes nothing', async () => {
    const { id } = await connectLinear();
    service.markNeedsReauth(id);
    const before = snapshot();

    await expect(
      service.reconnect(id, { type: AuthType.API_KEY, apiKey: 'bad_key' }),
    ).rejects.toThrow();

    expect(snapshot()).toEqual(before);
  });

  it("runs the provider's OAuth flow again for an OAuth integration", async () => {
    const { id } = await connectCalendar();
    service.markNeedsReauth(id);
    oauth.authorize.mockResolvedValueOnce({
      tokens: {
        accessToken: FAKE_ACCESS_TOKEN,
        refreshToken: 'refresh_after_reconnect',
        expiresAt: null,
        scopes: ['calendar'],
      },
      finish: () => {},
    });

    const reconnected = await service.reconnect(id, { type: AuthType.OAUTH });

    expect(reconnected.status).toBe(IntegrationStatus.CONNECTED);
    expect(oauth.authorize).toHaveBeenCalledTimes(2);
    expect(oauth.authorize.mock.calls[1][0]).toBe(google.oauth);
    await service.disconnect(id, { keepLocalCopies: true });
    expect(oauth.revoke.mock.calls[0][1].refreshToken).toBe('refresh_after_reconnect');
  });

  it('a disabled integration stays disabled with its new credentials', async () => {
    const { id } = await connectLinear();
    service.setEnabled(id, false);
    const changes: IntegrationChange[] = [];
    service.onChange((change) => changes.push(change));

    const reconnected = await service.reconnect(id, {
      type: AuthType.API_KEY,
      apiKey: FAKE_API_KEY,
    });

    expect(reconnected.status).toBe(IntegrationStatus.DISABLED);
    expect(reconnected.sources.every((source) => !source.enabled)).toBe(true);
    expect(changes).toEqual([]);
  });

  it('chooses the status from the row as it is when it writes, not as it was before the wait', async () => {
    const { id } = await connectLinear();
    service.markNeedsReauth(id);
    // the account query is held open while the integration is disabled behind the service's back
    // (setEnabled refuses while the reconnect runs; see the next test)
    const account = held<typeof FAKE_ACCOUNT>();
    linear.getAccount = () => account.promise;
    const changes: IntegrationChange[] = [];
    service.onChange((change) => changes.push(change));

    const reconnecting = service.reconnect(id, { type: AuthType.API_KEY, apiKey: 'new_api_key' });
    await vi.waitFor(() => expect(service['reconnecting'].has(id)).toBe(true));
    db.update(integrations)
      .set({ status: IntegrationStatus.DISABLED })
      .where(eq(integrations.id, id))
      .run();
    account.resolve(FAKE_ACCOUNT);
    const reconnected = await reconnecting;

    expect(reconnected.status).toBe(IntegrationStatus.DISABLED);
    // the disable stands, so there is no status change to announce
    expect(changes).toEqual([]);
    await expect(credentials.getAuth(id)).resolves.toEqual({ authorization: 'new_api_key' });
  });

  it('announces the status the row had when it wrote as `previous`', async () => {
    const { id } = await connectLinear();
    const account = held<typeof FAKE_ACCOUNT>();
    linear.getAccount = () => account.promise;
    const changes: IntegrationChange[] = [];
    service.onChange((change) => changes.push(change));

    // connected when read; the sync engine finds the old key rejected meanwhile
    const reconnecting = service.reconnect(id, { type: AuthType.API_KEY, apiKey: 'new_api_key' });
    await vi.waitFor(() => expect(service['reconnecting'].has(id)).toBe(true));
    service.markNeedsReauth(id);
    account.resolve(FAKE_ACCOUNT);
    await reconnecting;

    expect(changes.at(-1)).toEqual({
      type: 'status_changed',
      integrationId: id,
      status: IntegrationStatus.CONNECTED,
      previous: IntegrationStatus.NEEDS_REAUTH,
    });
  });

  it('refuses switching the integration or its sources while an API-key reconnect runs', async () => {
    const { id, sourceId } = await connectLinear();
    service.markNeedsReauth(id);
    const account = held<typeof FAKE_ACCOUNT>();
    linear.getAccount = () => account.promise;

    const reconnecting = service.reconnect(id, { type: AuthType.API_KEY, apiKey: 'new_api_key' });
    await vi.waitFor(() => expect(service['reconnecting'].has(id)).toBe(true));
    expect(() => service.setEnabled(id, false)).toThrow(IntegrationBusyError);
    expect(() => service.setSourceEnabled(sourceId, false)).toThrow(IntegrationBusyError);
    await expect(
      service.reconnect(id, { type: AuthType.API_KEY, apiKey: 'new_api_key' }),
    ).rejects.toThrow(IntegrationBusyError);
    account.resolve(FAKE_ACCOUNT);
    await reconnecting;

    // free again once it has ended
    expect(service.setSourceEnabled(sourceId, false)).toMatchObject({ enabled: false });
    expect(service.setEnabled(id, false).status).toBe(IntegrationStatus.DISABLED);
  });

  it('refuses switching while an OAuth reconnect waits on the browser, and after it fails', async () => {
    const { id, sourceId } = await connectCalendar();
    service.markNeedsReauth(id);
    const browser = held<void>();
    oauth.authorize.mockImplementationOnce(async () => {
      await browser.promise;
      throw new ProviderUnavailableError('The sign-in page did not load');
    });

    const reconnecting = service.reconnect(id, { type: AuthType.OAUTH });
    await vi.waitFor(() => expect(oauth.authorize).toHaveBeenCalledTimes(2));
    expect(() => service.setEnabled(id, false)).toThrow(IntegrationBusyError);
    expect(() => service.setSourceEnabled(sourceId, false)).toThrow(IntegrationBusyError);
    browser.resolve();
    await expect(reconnecting).rejects.toThrow(ProviderUnavailableError);

    expect(service.setSourceEnabled(sourceId, false)).toMatchObject({ enabled: false });
  });

  it('throws NotFoundError for an unknown integration', async () => {
    await expect(
      service.reconnect('int_missing' as IntegrationId, {
        type: AuthType.API_KEY,
        apiKey: FAKE_API_KEY,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});
