import { describe, it, expect, beforeEach } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { EventId, ExternalSourceId, ProjectId, TaskId } from '@common/ids';
import { integrations, externalSources, externalLinks } from '@main/db/schema/integrations';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { eq } from 'drizzle-orm';
import { createDb, testScope, noHistory } from '../utils';
import {
  createSubtask,
  createTask,
  demoteTask,
  getTask,
  getTasksByIds,
  listSubtasks,
  listTasks,
  promoteSubtask,
  updateTask,
  updateTaskLinks,
  updateTaskProject,
  updateTaskStatus,
} from '../../tasks';
import { ProjectService } from '../../projects/service';
import {
  createEvent,
  getEvent,
  getEventsByIds,
  listEventsForCalendar,
  updateEvent,
} from '../../events';
import { ArchiveService } from '../../archive/service';
import {
  AuthType,
  LinkState,
  Page,
  ProjectStatus,
  Provider,
  SourceType,
  Task,
  TaskStatus,
} from '@common/types';
import { TaskSortOptions } from '../../tasks/types';
import { getRefs } from '../../integrations/refs';
import { PageOptions } from '../../shared/pagination';
import { toDateString } from '@common/dates';

// The `external` field on read models and the `origin` filter. Nothing writes links yet
// (SyncWriter does, later), so these tests insert link rows directly.

const TOMORROW = new Date(Date.now() + 86_400_000);
const TOMORROW_DAY = toDateString(TOMORROW);
const SYNCED_AT = new Date('2026-10-01T12:00:00Z');

let db: BetterSQLite3Database;
let scope: ReturnType<typeof testScope>;
let projects: ProjectService;
let sourceId: ExternalSourceId;
let linkCount = 0;

type Entity = { taskId: TaskId } | { projectId: ProjectId } | { eventId: EventId };

function link(entity: Entity, values: Partial<typeof externalLinks.$inferInsert> = {}) {
  linkCount += 1;
  db.insert(externalLinks)
    .values({
      sourceId,
      provider: Provider.LINEAR,
      externalId: `item-${linkCount}`,
      externalKey: `ENG-${linkCount}`,
      externalUrl: `https://linear.app/acme/issue/ENG-${linkCount}`,
      externalUpdatedAt: SYNCED_AT,
      lastSyncedAt: SYNCED_AT,
      ...entity,
      ...values,
    })
    .run();
}

function allPages(list: (page: PageOptions) => Page<Task>): Task[] {
  const items: Task[] = [];
  let cursor: string | undefined;
  do {
    const page = list({ cursor, limit: 2 });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}

const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

beforeEach(() => {
  db = createDb();
  scope = testScope(db);
  projects = new ProjectService(scope);
  const integrationId = db
    .insert(integrations)
    .values({
      provider: Provider.LINEAR,
      authType: AuthType.API_KEY,
      accountId: 'org:user',
      accountLabel: 'Ada, Acme',
      credentials: Buffer.from('ciphertext'),
    })
    .returning()
    .get().id;
  sourceId = db
    .insert(externalSources)
    .values({ integrationId, sourceType: SourceType.TASKS })
    .returning()
    .get().id;
});

describe('refs — tasks', () => {
  let synced: Task;
  let local: Task;

  beforeEach(async () => {
    synced = createTask(scope, { title: 'Synced', dueDate: TOMORROW_DAY });
    local = createTask(scope, { title: 'Local', dueDate: TOMORROW_DAY });
    link(
      { taskId: synced.id },
      {
        externalKey: 'ENG-123',
        externalUrl: 'https://linear.app/acme/issue/ENG-123',
        metadata: { statusLabel: 'In Review', priorityLabel: 'Urgent' },
      },
    );
  });

  const expectedRef = {
    provider: Provider.LINEAR,
    state: LinkState.SYNCED,
    key: 'ENG-123',
    url: 'https://linear.app/acme/issue/ENG-123',
    statusLabel: 'In Review',
    priorityLabel: 'Urgent',
    lastSyncedAt: SYNCED_AT,
  };

  it('getById returns the ref of a synced task and null for a local one', async () => {
    expect(getTask(db, synced.id).external).toEqual(expectedRef);
    expect(getTask(db, local.id).external).toBeNull();
  });

  it('getByIds fills each task', async () => {
    const rows = getTasksByIds(db, [synced.id, local.id]);
    const byId = new Map(rows.map((r) => [r.id, r.external]));
    expect(byId.get(synced.id)).toEqual(expectedRef);
    expect(byId.get(local.id)).toBeNull();
  });

  it('listTasks fills each task', async () => {
    const { items } = listTasks(db);
    const byId = new Map(items.map((r) => [r.id, r.external]));
    expect(byId.get(synced.id)).toEqual(expectedRef);
    expect(byId.get(local.id)).toBeNull();
  });

  it('listSubtasks fills each subtask', async () => {
    const child = createSubtask(scope, local.id, { title: 'Child' });
    link({ taskId: child.id }, { externalKey: 'ENG-124' });
    const { items } = listSubtasks(db, local.id);
    expect(items).toHaveLength(1);
    expect(items[0].external).toMatchObject({ key: 'ENG-124', state: LinkState.SYNCED });
  });

  it('keeps the ref of a detached task, with its state', async () => {
    const detached = createTask(scope, { title: 'Detached', dueDate: TOMORROW_DAY });
    link({ taskId: detached.id }, { state: LinkState.DETACHED });
    expect(getTask(db, detached.id).external?.state).toBe(LinkState.DETACHED);
  });

  it('reads missing labels as null', async () => {
    const bare = createTask(scope, { title: 'Bare', dueDate: TOMORROW_DAY });
    link({ taskId: bare.id }, { externalKey: null });
    expect(getTask(db, bare.id).external).toMatchObject({
      key: null,
      statusLabel: null,
      priorityLabel: null,
    });
  });

  it('an unreadable metadata blob costs only the labels', async () => {
    const odd = createTask(scope, { title: 'Odd', dueDate: TOMORROW_DAY });
    link({ taskId: odd.id }, { metadata: { statusLabel: 42 } });
    expect(getTask(db, odd.id).external).toMatchObject({
      key: expect.any(String),
      statusLabel: null,
      priorityLabel: null,
    });
  });
});

describe('refs — projects', () => {
  it('getById, getByIds and listProjects return the ref, with the status label only', async () => {
    const synced = projects.createProject({ title: 'Synced', dueDate: TOMORROW_DAY });
    const local = projects.createProject({ title: 'Local', dueDate: TOMORROW_DAY });
    link(
      { projectId: synced.id },
      { externalKey: null, metadata: { statusLabel: 'Planned', priorityLabel: 'Ignored' } },
    );
    const expectedRef = {
      provider: Provider.LINEAR,
      state: LinkState.SYNCED,
      key: null,
      url: expect.any(String),
      statusLabel: 'Planned',
      priorityLabel: null,
      lastSyncedAt: SYNCED_AT,
    };

    expect(projects.getById(synced.id).external).toEqual(expectedRef);
    expect(projects.getById(local.id).external).toBeNull();

    const fromIds = new Map(
      projects.getByIds([synced.id, local.id]).map((r) => [r.id, r.external]),
    );
    expect(fromIds.get(synced.id)).toEqual(expectedRef);
    expect(fromIds.get(local.id)).toBeNull();

    const fromList = new Map(projects.listProjects().items.map((r) => [r.id, r.external]));
    expect(fromList.get(synced.id)).toEqual(expectedRef);
    expect(fromList.get(local.id)).toBeNull();
  });
});

describe('refs — events', () => {
  const start = new Date('2026-10-05T09:00:00Z');
  const end = new Date('2026-10-05T10:00:00Z');
  const range = [new Date('2026-10-01T00:00:00Z'), new Date('2026-10-31T00:00:00Z')] as const;

  it('getById, getByIds and listForCalendar return the ref, with no labels', async () => {
    const synced = createEvent(scope, { title: 'Synced', startAt: start, endAt: end });
    const local = createEvent(scope, { title: 'Local', startAt: start, endAt: end });
    link(
      { eventId: synced.id },
      {
        provider: Provider.GOOGLE_CALENDAR,
        externalKey: null,
        metadata: { calendarId: 'primary', response: 'accepted' },
      },
    );
    const expectedRef = {
      provider: Provider.GOOGLE_CALENDAR,
      state: LinkState.SYNCED,
      key: null,
      url: expect.any(String),
      statusLabel: null,
      priorityLabel: null,
      lastSyncedAt: SYNCED_AT,
    };

    expect(getEvent(db, synced.id).external).toEqual(expectedRef);
    expect(getEvent(db, local.id).external).toBeNull();

    const fromIds = new Map(
      getEventsByIds(db, [synced.id, local.id]).map((r) => [r.id, r.external]),
    );
    expect(fromIds.get(synced.id)).toEqual(expectedRef);
    expect(fromIds.get(local.id)).toBeNull();

    const fromRange = new Map(
      (await listEventsForCalendar(scope, noHistory, ...range)).map((r) => [r.id, r.external]),
    );
    expect(fromRange.get(synced.id)).toEqual(expectedRef);
    expect(fromRange.get(local.id)).toBeNull();
  });

  it('listForCalendar leaves out removed events and keeps every other kind', async () => {
    const removed = createEvent(scope, { title: 'Removed', startAt: start, endAt: end });
    const synced = createEvent(scope, { title: 'Synced', startAt: start, endAt: end });
    const local = createEvent(scope, { title: 'Local', startAt: start, endAt: end });
    link({ eventId: removed.id }, { state: LinkState.REMOVED, removedAt: SYNCED_AT });
    link({ eventId: synced.id });

    const items = await listEventsForCalendar(scope, noHistory, ...range);
    expect(ids(items)).toEqual(ids([synced, local]));
    // still readable directly, for the notes linked to it
    expect(getEvent(db, removed.id).external?.state).toBe(LinkState.REMOVED);
  });
});

describe('refs — getRefs', () => {
  it('returns an empty map for no ids, without a query', () => {
    expect(getRefs(db, []).size).toBe(0);
  });

  it('rejects ids of different entity types', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const project = projects.createProject({ title: 'Project', dueDate: TOMORROW_DAY });
    expect(() => getRefs<TaskId | ProjectId>(db, [task.id, project.id])).toThrow(
      'one entity type at a time',
    );
  });
});

describe('tasks — listTasks origin filter', () => {
  let synced: Task;
  let detached: Task;
  let removed: Task;
  let local: Task;

  beforeEach(async () => {
    synced = createTask(scope, { title: 'Synced', dueDate: TOMORROW_DAY });
    detached = createTask(scope, { title: 'Detached', dueDate: TOMORROW_DAY });
    removed = createTask(scope, { title: 'Removed', dueDate: TOMORROW_DAY });
    local = createTask(scope, { title: 'Local', dueDate: TOMORROW_DAY });
    link({ taskId: synced.id });
    link({ taskId: detached.id }, { state: LinkState.DETACHED });
    link({ taskId: removed.id }, { state: LinkState.REMOVED, removedAt: SYNCED_AT });
  });

  it('external returns only synced tasks', async () => {
    const { items } = listTasks(db, { origin: 'external' });
    expect(ids(items)).toEqual(ids([synced]));
  });

  it('local returns every task without a synced link, detached ones included', async () => {
    const { items } = listTasks(db, { origin: 'local' });
    expect(ids(items)).toEqual(ids([detached, removed, local]));
    expect(items.find((t) => t.id === detached.id)?.external?.state).toBe(LinkState.DETACHED);
  });

  it('no origin returns both', async () => {
    const { items } = listTasks(db);
    expect(items).toHaveLength(4);
  });

  it('combines with the other filters', async () => {
    const { items } = listTasks(db, { origin: 'external', excludeSubtasks: true });
    expect(ids(items)).toEqual(ids([synced]));
  });
});

describe('tasks — listTasks origin filter pagination', () => {
  let external: Task[];
  let localTasks: Task[];

  beforeEach(async () => {
    external = [];
    localTasks = [];
    // the two kinds interleave, so page boundaries fall between them; due dates repeat to force
    // id tiebreaks, and every fifth task is undated so the dueDate sort crosses its null boundary
    for (let i = 0; i < 12; i++) {
      const task = createTask(scope, {
        title: `Task ${i}`,
        dueDate: toDateString(new Date(TOMORROW.getTime() + (i % 3) * 86_400_000)),
      });
      if (i % 5 === 0)
        db.update(tasksTable).set({ dueDate: null }).where(eq(tasksTable.id, task.id)).run();
      if (i % 2 === 0) {
        link({ taskId: task.id });
        external.push(task);
      } else {
        // every other local task is a detached copy
        if (i % 4 === 1) link({ taskId: task.id }, { state: LinkState.DETACHED });
        localTasks.push(task);
      }
    }
  });

  const sorts: TaskSortOptions[] = [
    { sortBy: 'createdAt' },
    { sortBy: 'createdAt', direction: 'asc' },
    { sortBy: 'dueDate', direction: 'asc' },
    { sortBy: 'dueDate', direction: 'desc' },
    { sortBy: 'priority' },
  ];

  it.each(sorts)('pages through each side with no row skipped or repeated: %o', async (sort) => {
    for (const [origin, expected] of [
      ['external', external],
      ['local', localTasks],
    ] as const) {
      const paged = allPages((page) => listTasks(db, { origin }, sort, page));
      expect(paged.map((t) => t.id)).toHaveLength(new Set(paged.map((t) => t.id)).size);
      expect(ids(paged)).toEqual(ids(expected));

      // the same order as one unpaged read
      const { items } = listTasks(db, { origin }, sort, { limit: 200 });
      expect(paged.map((t) => t.id)).toEqual(items.map((t) => t.id));
    }
  });
});

describe('ProjectService — listProjects origin filter', () => {
  it('returns each side; a detached project counts as local; pages stay stable', async () => {
    const synced: ProjectId[] = [];
    const local: ProjectId[] = [];
    for (let i = 0; i < 7; i++) {
      const project = projects.createProject({ title: `Project ${i}`, dueDate: TOMORROW_DAY });
      if (i % 2 === 0) {
        link({ projectId: project.id });
        synced.push(project.id);
      } else {
        if (i === 1) link({ projectId: project.id }, { state: LinkState.DETACHED });
        local.push(project.id);
      }
    }

    for (const [origin, expected] of [
      ['external', synced],
      ['local', local],
    ] as const) {
      const paged: string[] = [];
      let cursor: string | undefined;
      do {
        const page = projects.listProjects(
          { origin },
          { sortBy: 'createdAt' },
          {
            cursor,
            limit: 2,
          },
        );
        paged.push(...page.items.map((p) => p.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect([...paged].sort()).toEqual([...expected].sort());
      expect(new Set(paged).size).toBe(paged.length);
    }
  });
});

// a mutation returns its row as the reads do: `external` set, null for a local row
describe('refs — mutation results', () => {
  const MONDAY = new Date('2026-10-05T14:00:00.000Z');
  const HOUR_LATER = new Date('2026-10-05T15:00:00.000Z');

  it('every task mutation returns external, null for a local task', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const other = createTask(scope, { title: 'Other', dueDate: TOMORROW_DAY });
    const subtask = createSubtask(scope, parent.id, { title: 'Sub' });
    const results = [
      parent,
      subtask,
      updateTask(scope, parent.id, { title: 'Renamed' }),
      updateTaskStatus(scope, parent.id, TaskStatus.IN_PROGRESS),
      updateTaskProject(scope, parent.id, null),
      updateTaskLinks(scope, parent.id, {}),
      promoteSubtask(scope, subtask.id),
      demoteTask(scope, other.id, parent.id),
    ];
    for (const task of results) expect(task).toHaveProperty('external', null);
  });

  it("a detached task's update returns its ref", async () => {
    const task = createTask(scope, { title: 'Detached', dueDate: TOMORROW_DAY });
    link({ taskId: task.id }, { state: LinkState.DETACHED });
    const updated = updateTask(scope, task.id, { title: 'Edited' });
    expect(updated.external?.state).toBe(LinkState.DETACHED);
    expect(updateTaskStatus(scope, task.id, TaskStatus.COMPLETED).external?.state).toBe(
      LinkState.DETACHED,
    );
  });

  it('every project mutation returns external, null for a local project', async () => {
    const project = projects.createProject({ title: 'Local', dueDate: TOMORROW_DAY });
    expect(project).toHaveProperty('external', null);
    expect(projects.updateProject(project.id, { title: 'Renamed' })).toHaveProperty(
      'external',
      null,
    );
    expect(projects.updateStatus(project.id, ProjectStatus.ACTIVE)).toHaveProperty(
      'external',
      null,
    );

    const detached = projects.createProject({ title: 'Detached', dueDate: TOMORROW_DAY });
    link({ projectId: detached.id }, { state: LinkState.DETACHED });
    expect(projects.updateProject(detached.id, { title: 'Edited' }).external?.state).toBe(
      LinkState.DETACHED,
    );
  });

  it('every event mutation returns external, null for a local event', async () => {
    const event = createEvent(scope, { title: 'Local', startAt: MONDAY, endAt: HOUR_LATER });
    expect(event).toHaveProperty('external', null);
    expect(updateEvent(scope, event.id, { title: 'Renamed' })).toHaveProperty('external', null);
  });

  it('archiving and restoring return external', async () => {
    const archive = new ArchiveService(db);
    const task = createTask(scope, { title: 'Local', dueDate: TOMORROW_DAY });
    const detached = createTask(scope, { title: 'Detached', dueDate: TOMORROW_DAY });
    link({ taskId: detached.id }, { state: LinkState.DETACHED });
    const project = projects.createProject({ title: 'Local', dueDate: TOMORROW_DAY });

    expect(archive.archiveTask(task.id)).toHaveProperty('external', null);
    expect(archive.restoreTask(task.id)).toHaveProperty('external', null);
    expect(archive.archiveTask(detached.id).external?.state).toBe(LinkState.DETACHED);
    expect(archive.restoreTask(detached.id).external?.state).toBe(LinkState.DETACHED);
    expect(archive.archiveProject(project.id)).toHaveProperty('external', null);
    expect(archive.restoreProject(project.id)).toHaveProperty('external', null);
  });
});
