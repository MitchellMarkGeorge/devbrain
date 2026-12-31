import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskId } from '@common/ids';

import {
  type Page,
  ProjectStatus,
  Provider,
  type Task,
  TaskPriority,
  type TaskTreeItem,
  TaskStatus,
} from '@common/types';
import { type ExternalTask } from '@main/core/integrations/types';
import { FakeCipher } from '@main/core/tests/__mocks__/fake-cipher';
import {
  createFakeProvider,
  FAKE_API_KEY,
  fakeRegistry,
  type FakeProvider,
} from '@main/core/tests/sync/fake-provider';
import { ChangeTracker } from '@main/ipc/changes';
import { appRouter } from '@main/ipc/router';
import { attachRouter } from '@main/ipc/server';
import { resetElectronMock } from '../__mocks__/electron';
import { call, createWorkspace, tempDevBrain, testContext, openWorkspace } from './helpers';
import { parseDateString } from '@common/dates';
import { createSubtask, createTask, getTask, listTasks } from '@main/core/tasks';
import { createProject, updateProjectStatus } from '@main/core/projects';
import { createNote } from '@main/core/notes';
import { connectWithApiKey } from '@main/core/integrations';
import type { AppScope, OpenWorkspace } from '@main/core';
import { currentWorkspace } from '@main/core/workspace';
import { WORKSPACE_OPTIONS } from '@main/core/tests/utils';

// The tasks router end to end, through the transport, over a real DevBrain folder whose workspace
// syncs through a fake Linear. The change tracker fills each mutation's `changed`.

let app: AppScope;
let cleanup: () => Promise<void>;
let provider: FakeProvider;

const DUE = parseDateString('2026-11-02');

beforeEach(async () => {
  provider = createFakeProvider();
  ({ app, cleanup } = await tempDevBrain());
  const workspaceOptions = {
    ...WORKSPACE_OPTIONS,
    cipher: new FakeCipher(),
    providers: fakeRegistry(provider),
  };
  await openWorkspace(app, await createWorkspace(app, 'Work'), workspaceOptions);
  // the open pass runs on the next turn; a connect after it starts exactly one sync run
  await new Promise((resolve) => setImmediate(resolve));
  const tracker = new ChangeTracker(vi.fn());
  tracker.watch(app);
  attachRouter(appRouter, {
    createContext: testContext(app, undefined, workspaceOptions),
    changeTracker: tracker,
  });
});

afterEach(async () => {
  resetElectronMock();
  await cleanup();
});

function workspace(): OpenWorkspace {
  return currentWorkspace(app)!;
}

const mutate = <T>(path: string, input: unknown) => call<T>(path, input, 'mutation');

const code = (result: { ok: boolean }) =>
  (result as { error?: { data: { code: string } } }).error?.data.code;

// the result's data, failing the test with the error when the call failed
function dataOf<T>(result: Awaited<ReturnType<typeof call<T>>>): T {
  if (!result.ok) throw new Error(`call failed: ${JSON.stringify(result.error)}`);
  return result.data;
}

function issue(overrides: Partial<ExternalTask> = {}): ExternalTask {
  return {
    externalId: 'issue-1',
    key: 'ENG-1',
    url: 'https://linear.app/acme/issue/ENG-1',
    title: 'From Linear',
    description: null,
    status: TaskStatus.NOT_STARTED,
    priority: TaskPriority.LOW,
    statusLabel: 'Todo',
    priorityLabel: 'Low',
    startDate: null,
    dueDate: null,
    completedAt: null,
    createdAt: new Date('2026-01-15T09:00:00Z'),
    updatedAt: new Date('2026-10-01T12:00:00Z'),
    parentExternalId: null,
    parentKey: null,
    parentTitle: null,
    projectExternalId: null,
    assignedToViewer: true,
    hidden: false,
    ...overrides,
  };
}

// connects the fake Linear, which mirrors `item`, and returns the synced task's id
async function syncedTask(item: ExternalTask): Promise<TaskId> {
  provider.tasks.script({ tasks: [item] });
  await connectWithApiKey(workspace().scope, Provider.LINEAR, FAKE_API_KEY);
  await vi.waitFor(() => {
    const [status] = workspace().sync.getStatus();
    expect(status).toMatchObject({ running: false, lastError: null });
    expect(status.lastSyncedAt).not.toBeNull();
  });
  const [task] = listTasks(workspace().scope, { origin: 'external' }).items;
  return task.id;
}

describe('tasks', () => {
  it("reads the task list as a tree, and a root's subtree on its own", async () => {
    const ws = workspace();
    const parent = createTask(ws.scope, { title: 'Parent', priority: TaskPriority.HIGH });
    const child = createSubtask(ws.scope, parent.id, { title: 'Child' });
    const done = createSubtask(ws.scope, parent.id, {
      title: 'Done',
      status: TaskStatus.COMPLETED,
    });
    const filter = { excludeClosed: true };
    const sort = { sortBy: 'priority' };

    const page = dataOf(await call<Page<TaskTreeItem>>('tasks.tree', { filter, sort, limit: 10 }));
    expect(page.items.map((item) => [item.id, item.depth, item.subtreeSize])).toEqual([
      [parent.id, 0, null],
      [child.id, 1, null],
    ]);
    expect(page.items.map((item) => item.id)).not.toContain(done.id);

    const subtree = dataOf(
      await call<TaskTreeItem[]>('tasks.subtree', { id: parent.id, filter, sort }),
    );
    expect(subtree.map((item) => item.id)).toEqual([child.id]);
    expect(code(await call('tasks.subtree', { id: 'tsk_missing' }))).toBe('not_found');
  });

  it('reads a Focus group, or the whole Focus set, through the tree', async () => {
    const ws = workspace();
    const started = createTask(ws.scope, {
      title: 'Started',
      status: TaskStatus.IN_PROGRESS,
      dueDate: parseDateString('2026-06-23'),
    });
    const due = createTask(ws.scope, { title: 'Due', dueDate: parseDateString('2026-06-24') });
    const late = createTask(ws.scope, { title: 'Late', dueDate: parseDateString('2026-06-18') });
    const done = createTask(ws.scope, {
      title: 'Done',
      status: TaskStatus.COMPLETED,
      dueDate: parseDateString('2026-06-23'),
    });
    createTask(ws.scope, { title: 'Long late', dueDate: parseDateString('2026-06-01') });
    createTask(ws.scope, { title: 'Undated', dueDate: null });
    createTask(ws.scope, { title: 'Far off', dueDate: parseDateString('2099-01-01') });

    const period = { today: '2026-06-22', from: '2026-06-22', until: '2026-06-28' };
    const read = async (bucket?: string) => {
      const result = await call<Page<TaskTreeItem>>('tasks.tree', {
        filter: { focus: { ...period, bucket } },
        sort: { sortBy: 'createdAt', direction: 'asc' },
      });
      // a read changes nothing
      expect(result).toMatchObject({ changed: [] });
      return dataOf(result).items.map((item) => item.id);
    };
    expect(await read('inProgress')).toEqual([started.id]);
    expect(await read('todo')).toEqual([due.id]);
    expect(await read('overdue')).toEqual([late.id]);
    // completed just now, so within any period that has begun
    expect(await read('completed')).toEqual([done.id]);
    // no group: every group's
    expect(await read()).toEqual([started.id, due.id, late.id, done.id]);
    expect(
      code(await call('tasks.tree', { filter: { focus: { ...period, bucket: 'inFocus' } } })),
    ).toBe('invalid_input');
    expect(
      code(await call('tasks.tree', { filter: { focus: { ...period, today: 'soon' } } })),
    ).toBe('invalid_input');
  });

  it('reads a task with its list details: its project, though completed, and its parent', async () => {
    const ws = currentWorkspace(app)!;
    const project = createProject(ws.scope, { title: 'Shipped', dueDate: DUE });
    updateProjectStatus(ws.scope, project.id, ProjectStatus.COMPLETED);
    const parent = createTask(ws.scope, { title: 'Parent', dueDate: DUE, projectId: project.id });
    const child = createSubtask(ws.scope, parent.id, { title: 'Child' });

    expect(await call('tasks.get', { id: child.id })).toMatchObject({
      ok: true,
      data: {
        id: child.id,
        project: { id: project.id, title: 'Shipped' },
        parentTask: { id: parent.id, title: 'Parent' },
      },
    });
  });

  it('matches nothing for a filter with an empty list, rather than refusing it', async () => {
    await call('tasks.create', { title: 'Write the report' });
    // the Completed view narrowed to Not started leaves no status
    const filter = { status: [] };
    expect(dataOf(await call<Page<TaskTreeItem>>('tasks.tree', { filter })).items).toEqual([]);
    expect(dataOf(await call<Page<unknown>>('tasks.list', { filter })).items).toEqual([]);
    expect(dataOf(await call<number>('tasks.count', { filter }))).toBe(0);
  });

  it('counts the tasks a filter matches, as the list would list them', async () => {
    for (const title of ['One', 'Two', 'Three']) {
      dataOf(await mutate('tasks.create', { title, dueDate: '2026-11-02' }));
    }
    dataOf(await mutate('tasks.create', { title: 'Later', dueDate: '2026-11-20' }));
    const due = dataOf(await call<number>('tasks.count', { filter: { dueBefore: '2026-11-03' } }));
    expect(due).toBe(3);
    expect(dataOf(await call<number>('tasks.count', {}))).toBe(4);
  });

  it('creates, reads, lists by page and edits a task, returning task in changed', async () => {
    const created = await mutate<Task>('tasks.create', { title: ' Write tests ', dueDate: DUE });
    expect(created).toMatchObject({
      ok: true,
      data: { title: 'Write tests', dueDate: DUE, status: TaskStatus.NOT_STARTED, external: null },
      changed: ['task'],
    });
    const id = dataOf(created).id;
    const other = dataOf(await mutate<Task>('tasks.create', { title: 'Other', dueDate: DUE })).id;

    expect(await call('tasks.get', { id })).toMatchObject({ ok: true, data: { id } });
    // a task in the trash is still read, for Trash to open it read-only
    await mutate('archive.archiveTask', { id: other });
    expect(await call('tasks.get', { id: other })).toMatchObject({
      ok: true,
      data: { id: other, archivedAt: expect.any(Date) },
    });
    await mutate('archive.restoreTask', { id: other });

    // pages through, with the cursor at the top of the input as infiniteQueryOptions passes it
    const first = dataOf(await call<Page<Task>>('tasks.list', { limit: 1 }));
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const second = dataOf(
      await call<Page<Task>>('tasks.list', { limit: 1, cursor: first.nextCursor }),
    );
    expect([...first.items, ...second.items].map((task) => task.id).sort()).toEqual(
      [id, other].sort(),
    );
    const filtered = dataOf(
      await call<Page<Task>>('tasks.list', {
        filter: { status: TaskStatus.NOT_STARTED, projectId: null },
        sort: { sortBy: 'dueDate', direction: 'asc' },
      }),
    );
    expect(filtered.items).toHaveLength(2);

    expect(
      await mutate('tasks.update', {
        id,
        priority: TaskPriority.HIGH,
        pullRequestUrl: 'https://github.com/acme/app/pull/1',
      }),
    ).toMatchObject({
      ok: true,
      data: { priority: TaskPriority.HIGH, pullRequestUrl: 'https://github.com/acme/app/pull/1' },
      changed: ['task'],
    });
    expect(await mutate('tasks.updateStatus', { id, status: TaskStatus.COMPLETED })).toMatchObject({
      ok: true,
      data: { status: TaskStatus.COMPLETED },
      changed: ['task'],
    });

    const project = createProject(workspace().scope, { title: 'App', dueDate: DUE });
    expect(await mutate('tasks.updateProject', { id, projectId: project.id })).toMatchObject({
      ok: true,
      data: { projectId: project.id },
      changed: ['task'],
    });
    const note = await createNote(workspace().scope, { title: 'Design' });
    expect(await mutate('tasks.updateLinks', { id, linkedNoteId: note.id })).toMatchObject({
      ok: true,
      data: { linkedNoteId: note.id, linkedEventId: null },
      changed: ['task'],
    });
  });

  it('creates subtasks, lists them, and promotes and demotes tasks', async () => {
    const parent = createTask(workspace().scope, { title: 'Parent', dueDate: DUE });

    const subtask = await mutate<Task>('tasks.createSubtask', {
      parentTaskId: parent.id,
      title: 'Child',
    });
    // takes the parent's due date when it has none of its own
    expect(subtask).toMatchObject({
      ok: true,
      data: { parentTaskId: parent.id, dueDate: DUE },
      changed: ['task'],
    });
    const childId = dataOf(subtask).id;
    expect(
      dataOf(await call<Page<Task>>('tasks.subtasks', { id: parent.id })).items.map(
        (task) => task.id,
      ),
    ).toEqual([childId]);

    expect(await mutate('tasks.promote', { id: childId })).toMatchObject({
      ok: true,
      data: { parentTaskId: null },
      changed: ['task'],
    });
    expect(await mutate('tasks.demote', { id: childId, parentTaskId: parent.id })).toMatchObject({
      ok: true,
      data: { parentTaskId: parent.id },
      changed: ['task'],
    });
  });

  it('gives a new subtask what the settings say it takes from its parent, and what it is sent', async () => {
    const ws = workspace();
    const project = createProject(ws.scope, { title: 'Launch', dueDate: DUE });
    const other = createProject(ws.scope, { title: 'Other', dueDate: DUE });
    const note = await createNote(ws.scope, { title: 'Plan' });
    const parent = createTask(ws.scope, {
      title: 'Parent',
      dueDate: DUE,
      projectId: project.id,
      linkedNoteId: note.id,
    });
    const create = async (input: object) =>
      dataOf(await mutate<Task>('tasks.createSubtask', { parentTaskId: parent.id, ...input }));

    // all three, until the settings say otherwise
    expect(await create({ title: 'Takes all' })).toMatchObject({
      projectId: project.id,
      linkedNoteId: note.id,
      dueDate: DUE,
    });

    dataOf(
      await mutate('settings.set', {
        path: 'settings.tasks.subtaskInheritanceRules.link',
        value: false,
      }),
    );
    dataOf(
      await mutate('settings.set', {
        path: 'settings.tasks.subtaskInheritanceRules.dueDate',
        value: false,
      }),
    );
    expect(await create({ title: 'Takes the project' })).toMatchObject({
      projectId: project.id,
      linkedNoteId: null,
      dueDate: null,
    });
    // its own, whatever the settings say; null for none
    expect(
      await create({ title: 'Own', projectId: other.id, linkedNoteId: note.id }),
    ).toMatchObject({ projectId: other.id, linkedNoteId: note.id });
    const none = await create({ title: 'None', projectId: null });
    expect(none.projectId).toBeNull();

    // and its link is its own to change
    expect(
      dataOf(await mutate<Task>('tasks.updateLinks', { id: none.id, linkedNoteId: note.id })),
    ).toMatchObject({ linkedNoteId: note.id });
  });

  it('sets the favorite to the state asked for, sending nothing when it already is', async () => {
    const { id } = createTask(workspace().scope, { title: 'Star me', dueDate: DUE });

    const favorited = await mutate<Task>('tasks.setFavorite', { id, favorite: true });
    expect(favorited).toMatchObject({ ok: true, changed: ['task'] });
    expect(dataOf(favorited).favoritedAt).toBeInstanceOf(Date);
    // a double click asks for the same state again: nothing changed, nothing to refetch
    expect(await mutate('tasks.setFavorite', { id, favorite: true })).toMatchObject({
      ok: true,
      changed: [],
    });
    expect(await mutate('tasks.setFavorite', { id, favorite: false })).toMatchObject({
      ok: true,
      data: { favoritedAt: null },
      changed: ['task'],
    });
  });

  it("passes core's errors through", async () => {
    const { id } = createTask(workspace().scope, { title: 'Top level', dueDate: DUE });

    expect(code(await mutate('tasks.promote', { id }))).toBe('task_hierarchy');
    expect(code(await mutate('tasks.demote', { id, parentTaskId: id }))).toBe('task_hierarchy');
    expect(code(await call('tasks.get', { id: 'tsk_missing' }))).toBe('not_found');
    // a local task has no link to detach
    expect(code(await mutate('tasks.detach', { id }))).toBe('detach_failed');
  });

  it('refuses an id of another entity, a blank title and a URL that may not be opened', async () => {
    const { id } = createTask(workspace().scope, { title: 'Task', dueDate: DUE });

    expect(code(await call('tasks.get', { id: 'prj_1' }))).toBe('invalid_input');
    expect(code(await mutate('tasks.create', { title: '  ', dueDate: DUE }))).toBe('invalid_input');
    expect(code(await mutate('tasks.update', { id, pullRequestUrl: 'javascript:alert(1)' }))).toBe(
      'invalid_input',
    );
    expect(code(await mutate('tasks.updateStatus', { id, status: 9 }))).toBe('invalid_input');
  });

  it('leaves a synced task read-only until it is detached, and reattaches it', async () => {
    const item = issue();
    const id = await syncedTask(item);

    expect(await mutate('tasks.update', { id, title: 'Mine' })).toMatchObject({
      ok: false,
      error: { data: { code: 'external_read_only' } },
      changed: [],
    });

    const detached = await mutate<Task>('tasks.detach', { id });
    expect(detached).toMatchObject({ ok: true, data: { id, external: { state: 'detached' } } });
    expect(detached.changed).toContain('task');
    expect(await mutate('tasks.update', { id, title: 'Mine' })).toMatchObject({
      ok: true,
      data: { title: 'Mine' },
      changed: ['task'],
    });

    // Linear still has the issue, so the reattach takes its title back
    provider.tasks.respondToLookup = () => ({ tasks: [item] });
    const reattached = await mutate<Task>('tasks.reattach', { id });
    expect(reattached).toMatchObject({
      ok: true,
      data: { id, title: 'From Linear', external: { state: 'synced' } },
    });
    expect(reattached.changed).toContain('task');
  });
});

describe('clearing fields and undated tasks', () => {
  it('creates a task without a due date, and clears fields with null', async () => {
    const created = await mutate<Task>('tasks.create', { title: 'Someday' });
    expect(created).toMatchObject({ ok: true, data: { dueDate: null }, changed: ['task'] });
    expect(await mutate('tasks.create', { title: 'Also', dueDate: null })).toMatchObject({
      ok: true,
      data: { dueDate: null },
    });

    const { id } = createTask(workspace().scope, {
      title: 'Full',
      description: 'Notes',
      startDate: DUE,
      dueDate: DUE,
      pullRequestUrl: 'https://github.com/acme/app/pull/1',
    });
    expect(
      await mutate('tasks.update', {
        id,
        description: null,
        startDate: null,
        dueDate: null,
        pullRequestUrl: null,
      }),
    ).toMatchObject({
      ok: true,
      data: {
        title: 'Full',
        description: null,
        startDate: null,
        dueDate: null,
        pullRequestUrl: null,
      },
      changed: ['task'],
    });
    // the title can't be cleared
    expect(code(await mutate('tasks.update', { id, title: null }))).toBe('invalid_input');
  });

  it('refuses clearing a field of a synced task', async () => {
    const id = await syncedTask(issue({ dueDate: DUE }));
    expect(await mutate('tasks.update', { id, dueDate: null })).toMatchObject({
      ok: false,
      error: { data: { code: 'external_read_only' } },
      changed: [],
    });
  });
});

describe('bulk task updates', () => {
  it('updates every selected task in one call, returning task in changed', async () => {
    const project = createProject(workspace().scope, { title: 'App' });
    const a = createTask(workspace().scope, { title: 'A', dueDate: DUE });
    const b = createTask(workspace().scope, { title: 'B' });

    const result = await mutate<Task[]>('tasks.updateMany', {
      ids: [a.id, b.id],
      patch: { status: TaskStatus.IN_PROGRESS, priority: TaskPriority.HIGH, projectId: project.id },
    });
    expect(result).toMatchObject({ ok: true, changed: ['task'] });
    expect(
      dataOf(result).map((task) => [task.id, task.status, task.priority, task.projectId]),
    ).toEqual([
      [a.id, TaskStatus.IN_PROGRESS, TaskPriority.HIGH, project.id],
      [b.id, TaskStatus.IN_PROGRESS, TaskPriority.HIGH, project.id],
    ]);

    expect(
      await mutate('tasks.updateMany', {
        ids: [a.id, b.id],
        patch: { dueDate: null, projectId: null },
      }),
    ).toMatchObject({
      ok: true,
      data: [
        { id: a.id, dueDate: null, projectId: null },
        { id: b.id, dueDate: null, projectId: null },
      ],
      changed: ['task'],
    });
  });

  it('refuses no ids, an empty patch and an id of another entity', async () => {
    const { id } = createTask(workspace().scope, { title: 'A', dueDate: DUE });

    expect(code(await mutate('tasks.updateMany', { ids: [], patch: { priority: 1 } }))).toBe(
      'invalid_input',
    );
    expect(code(await mutate('tasks.updateMany', { ids: [id], patch: {} }))).toBe('invalid_input');
    expect(
      code(await mutate('tasks.updateMany', { ids: [id, 'prj_1'], patch: { priority: 1 } })),
    ).toBe('invalid_input');
    expect(code(await mutate('archive.archiveTasks', { ids: [] }))).toBe('invalid_input');
  });

  it('archives every selected task with its notes in one call', async () => {
    const a = createTask(workspace().scope, { title: 'A', dueDate: DUE });
    const b = createTask(workspace().scope, { title: 'B', dueDate: DUE });
    await createNote(workspace().scope, { title: 'A notes', linkedTaskId: a.id });

    const result = await mutate<Task[]>('archive.archiveTasks', { ids: [a.id, b.id] });
    expect(result).toMatchObject({
      ok: true,
      data: [
        { id: a.id, archivedAt: expect.any(Date) },
        { id: b.id, archivedAt: expect.any(Date) },
      ],
      changed: ['task', 'note'],
    });
    expect(listTasks(workspace().scope).items).toEqual([]);

    // all or nothing: one already archived fails the call
    const c = createTask(workspace().scope, { title: 'C', dueDate: DUE });
    expect(await mutate('archive.archiveTasks', { ids: [c.id, a.id] })).toMatchObject({
      ok: false,
      error: { data: { code: 'already_archived' } },
      changed: [],
    });
    expect(getTask(workspace().scope, c.id).archivedAt).toBeNull();
  });

  it('refuses a whole batch holding a synced task, changing none of it', async () => {
    const synced = await syncedTask(issue());
    const local = createTask(workspace().scope, { title: 'Local', dueDate: DUE });

    expect(
      await mutate('tasks.updateMany', {
        ids: [local.id, synced],
        patch: { priority: TaskPriority.HIGH },
      }),
    ).toMatchObject({ ok: false, error: { data: { code: 'external_read_only' } }, changed: [] });
    expect(await mutate('archive.archiveTasks', { ids: [local.id, synced] })).toMatchObject({
      ok: false,
      error: { data: { code: 'external_read_only' } },
      changed: [],
    });
    expect(getTask(workspace().scope, local.id)).toMatchObject({
      priority: TaskPriority.LOW,
      archivedAt: null,
    });
  });
});
