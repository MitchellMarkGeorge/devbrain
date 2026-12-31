import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { ExternalSourceId, IntegrationId, TaskId } from '@common/ids';
import { externalLinks, externalSources } from '@main/db/schema/integrations';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { createDb, deferred, recordTaskLinkChanges, testScope } from '../utils';
import { FakeCipher } from '../__mocks__/fake-cipher';
import {
  createFakeProvider,
  FakeProvider,
  fakeRegistry,
  FAKE_API_KEY,
} from '../sync/fake-provider';
import { runSource } from '../../sync/run';
import { reattachGroups, reattachTasks } from '../../sync/reconcile';
import { ReattachRefusal, SyncSkipReason } from '../../sync/types';
import {
  IntegrationStatus,
  LinkState,
  ProjectStatus,
  Provider as ProviderId,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import type { TaskResolution, TaskSource } from '../../integrations/providers/provider';
import { ExternalProject, ExternalTask } from '../../integrations/types';
import {
  createSubtask,
  createTask,
  getTask,
  promoteSubtask,
  updateTask,
  updateTaskLinks,
  updateTaskStatus,
} from '../../tasks';
import { archiveTask, listArchived, restoreTask } from '../../archive';
import { projects as projectsTable } from '@main/db/schema/projects';
import {
  AlreadyArchivedError,
  DetachError,
  ExternalReadOnlyError,
  IntegrationAuthError,
  WorkspaceClosedError,
} from '../../shared/errors';
import { toDateString } from '@common/dates';
import { countMentions } from '../../mentions';
import { createNote, getNote } from '../../notes';
import {
  connectWithApiKey,
  detachTask,
  getIntegration,
  markNeedsReauth,
  reattachTask,
  setIntegrationEnabled,
  setSourceEnabled,
} from '../../integrations';

const CREATED = new Date('2026-01-15T09:00:00Z');
const V1 = new Date('2026-10-01T12:00:00Z');
const V2 = new Date('2026-10-02T12:00:00Z');
const TOMORROW = toDateString(new Date(Date.now() + 24 * 60 * 60 * 1000));

let db: BetterSQLite3Database;
let workspacePath: string;
let provider: FakeProvider;
let scope: ReturnType<typeof testScope>;
let integrationId: IntegrationId;
let sourceId: ExternalSourceId;
let changes: ReturnType<typeof recordTaskLinkChanges>;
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

// a three-level Linear tree: root, child, grandchild
function tree(): [ExternalTask, ExternalTask, ExternalTask] {
  const root = issue({ title: 'Root' });
  const child = issue({ title: 'Child', parentExternalId: root.externalId });
  const grandchild = issue({ title: 'Grandchild', parentExternalId: child.externalId });
  return [root, child, grandchild];
}

// mirrors the issues by running a sync against the fake provider
async function sync(...issues: ExternalTask[]) {
  provider.tasks.script({ tasks: issues });
  await runSource(scope, sourceId);
}

// the next lookup answers with these; anything asked for and not listed is gone
function answerLookup(found: ExternalTask[], projects: ExternalProject[] = []) {
  const byId = new Map(found.map((item) => [item.externalId, item]));
  provider.tasks.respondToLookup = ({ externalIds }) => ({
    tasks: externalIds.flatMap((id) => byId.get(id) ?? []),
    projects,
    gone: externalIds.filter((id) => !byId.has(id)),
  });
}

// the issue ids each lookup asked for
function lookups(): string[][] {
  return provider.tasks.lookups.map((lookup) => lookup.externalIds);
}

function linkOf(externalId: string) {
  return db
    .select()
    .from(externalLinks)
    .where(and(eq(externalLinks.sourceId, sourceId), eq(externalLinks.externalId, externalId)))
    .get()!;
}

function taskOf(externalId: string) {
  const taskId = linkOf(externalId).taskId!;
  return db.select().from(tasksTable).where(eq(tasksTable.id, taskId)).get()!;
}

function idOf(item: ExternalTask): TaskId {
  return linkOf(item.externalId).taskId!;
}

function stateOf(item: ExternalTask): LinkState {
  return linkOf(item.externalId).state;
}

// the detach or reattach sent at this index (negative counts from the end)
function moved(index: number) {
  const change = changes.at(index);
  if (change?.type !== 'detached' && change?.type !== 'reattached') {
    throw new Error(`No detach or reattach at ${index}`);
  }
  return change;
}

beforeEach(async () => {
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-detach-'));
  await fs.mkdir(path.join(workspacePath, 'notes'), { recursive: true });
  db = createDb();
  provider = createFakeProvider();
  const providers = fakeRegistry(provider);
  scope = testScope(db, {
    notesPath: path.join(workspacePath, 'notes'),
    integrations: { providers, cipher: new FakeCipher() },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });

  const integration = await connectWithApiKey(scope, ProviderId.LINEAR, FAKE_API_KEY);
  integrationId = integration.id;
  sourceId = integration.sources[0].id;
  changes = recordTaskLinkChanges(scope);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('Detach — detach', () => {
  it('makes a synced task editable and keeps sync away from it', async () => {
    const item = issue({ title: 'From Linear' });
    await sync(item);
    const id = idOf(item);
    expect(() => updateTask(scope, id, { title: 'Mine' })).toThrow(ExternalReadOnlyError);

    const detached = detachTask(scope, id);

    expect(detached.external?.state).toBe(LinkState.DETACHED);
    expect(detached.external?.key).toBe(item.key);
    const updated = updateTask(scope, id, { title: 'Mine' });
    expect(updated?.title).toBe('Mine');

    // a newer copy from Linear does not overwrite the local one
    await sync({ ...item, title: 'Renamed in Linear', updatedAt: V2 });
    expect(taskOf(item.externalId).title).toBe('Mine');
    expect(stateOf(item)).toBe(LinkState.DETACHED);
  });

  it('detaches all descendants of a parent, at any depth', async () => {
    const [root, child, grandchild] = tree();
    const unrelated = issue();
    await sync(root, child, grandchild, unrelated);

    detachTask(scope, idOf(root));

    expect([root, child, grandchild].map(stateOf)).toEqual([
      LinkState.DETACHED,
      LinkState.DETACHED,
      LinkState.DETACHED,
    ]);
    expect(stateOf(unrelated)).toBe(LinkState.SYNCED);
    expect(changes).toEqual([
      {
        area: 'taskLink',
        type: 'detached',
        taskId: idOf(root),
        taskIds: expect.arrayContaining([idOf(root), idOf(child), idOf(grandchild)]),
        changed: ['task'],
      },
    ]);
    expect(moved(0).taskIds).toHaveLength(3);
  });

  it('detaches only the subtree of a child, leaving its parent synced', async () => {
    const [root, child, grandchild] = tree();
    await sync(root, child, grandchild);

    detachTask(scope, idOf(child));

    expect([root, child, grandchild].map(stateOf)).toEqual([
      LinkState.SYNCED,
      LinkState.DETACHED,
      LinkState.DETACHED,
    ]);
  });

  it('refuses a local task, a detached one and an archived one', async () => {
    const local = createTask(scope, { title: 'Local', dueDate: TOMORROW });
    expect(() => detachTask(scope, local.id)).toThrow(DetachError);

    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));
    expect(() => detachTask(scope, idOf(item))).toThrow(/already detached/);

    archiveTask(scope, idOf(item));
    expect(() => detachTask(scope, idOf(item))).toThrow(AlreadyArchivedError);
    expect(changes).toHaveLength(1);
  });

  it('lets a detached three-level subtree be edited without tripping the depth guards', async () => {
    const [root, child, grandchild] = tree();
    await sync(root, child, grandchild);
    detachTask(scope, idOf(root));

    // the middle task is a subtask with a subtask of its own, which local tasks never are
    updateTask(scope, idOf(child), { title: 'Middle' });
    updateTaskStatus(scope, idOf(child), TaskStatus.IN_PROGRESS);
    updateTask(scope, idOf(grandchild), { title: 'Leaf' });
    updateTaskStatus(scope, idOf(grandchild), TaskStatus.COMPLETED);
    const note = await createNote(scope, { title: 'Plan' });
    updateTaskLinks(scope, idOf(root), { linkedNoteId: note.id });

    const promoted = promoteSubtask(scope, idOf(child));
    expect(promoted.parentTaskId).toBeNull();
    expect(taskOf(grandchild.externalId).parentTaskId).toBe(idOf(child));
    expect(taskOf(child.externalId)).toMatchObject({
      title: 'Middle',
      status: TaskStatus.IN_PROGRESS,
    });
    expect(taskOf(grandchild.externalId).status).toBe(TaskStatus.COMPLETED);
  });
});

describe('Detach — reattach', () => {
  it("overwrites the local title with Linear's and keeps the linked note and task note", async () => {
    const item = issue({ title: 'From Linear' });
    await sync(item);
    const id = idOf(item);
    detachTask(scope, id);
    updateTask(scope, id, { title: 'Mine', priority: TaskPriority.HIGH });
    const linked = await createNote(scope, { title: 'Linked' });
    updateTaskLinks(scope, id, { linkedNoteId: linked.id });
    const taskNote = await createNote(scope, { title: 'Task note', linkedTaskId: id });

    // Linear has not changed the issue since it was mirrored; the local edits still go
    answerLookup([{ ...item, statusLabel: 'In Review' }]);
    const reattached = await reattachTask(scope, id);

    expect(lookups()).toEqual([[item.externalId]]);
    expect(reattached).toMatchObject({
      title: 'From Linear',
      priority: TaskPriority.LOW,
      linkedNoteId: linked.id,
    });
    expect(reattached.external).toMatchObject({
      state: LinkState.SYNCED,
      statusLabel: 'In Review',
    });
    expect(linkOf(item.externalId).externalUpdatedAt).toEqual(item.updatedAt);
    expect(getNote(scope.db, taskNote.id).linkedTaskId).toBe(id);
    expect(() => updateTask(scope, id, { title: 'Again' })).toThrow(ExternalReadOnlyError);
    expect(changes.at(-1)).toEqual({
      area: 'taskLink',
      type: 'reattached',
      taskId: id,
      taskIds: [id],
      changed: ['task'],
    });

    // synced again, so the next newer copy is applied
    await sync({ ...item, title: 'Renamed in Linear', updatedAt: V2 });
    expect(taskOf(item.externalId).title).toBe('Renamed in Linear');
  });

  it('throws for a deleted issue and leaves the task detached', async () => {
    const item = issue();
    await sync(item);
    const id = idOf(item);
    detachTask(scope, id);
    updateTask(scope, id, { title: 'Mine' });

    answerLookup([]);
    await expect(reattachTask(scope, id)).rejects.toThrow(/because it was deleted/);

    expect(stateOf(item)).toBe(LinkState.DETACHED);
    expect(taskOf(item.externalId).title).toBe('Mine');
    expect(changes.map((change) => change.type)).toEqual(['detached']);
  });

  it('throws for an issue no longer assigned to the viewer and leaves the task detached', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));

    answerLookup([{ ...item, assignedToViewer: false }]);
    await expect(reattachTask(scope, idOf(item))).rejects.toThrow(/no longer assigned/);

    expect(stateOf(item)).toBe(LinkState.DETACHED);
    expect(taskOf(item.externalId).archivedAt).toBeNull();
  });

  it('throws for an open issue archived with its deleted project and leaves the task detached', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));

    answerLookup([{ ...item, hidden: true }]);
    await expect(reattachTask(scope, idOf(item))).rejects.toThrow(/because it was archived/);

    expect(stateOf(item)).toBe(LinkState.DETACHED);
  });

  it('reattaches a completed issue Linear has archived, which sync keeps', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));

    answerLookup([{ ...item, hidden: true, status: TaskStatus.COMPLETED, completedAt: V1 }]);
    await reattachTask(scope, idOf(item));

    expect(stateOf(item)).toBe(LinkState.SYNCED);
    expect(taskOf(item.externalId).archivedAt).toBeNull();
  });

  it('reattaches the detached subtree of a parent in the same call', async () => {
    const [root, child, grandchild] = tree();
    await sync(root, child, grandchild);
    detachTask(scope, idOf(root));
    for (const item of [root, child, grandchild]) {
      updateTask(scope, idOf(item), { title: 'Local edit' });
    }

    answerLookup([root, child, grandchild]);
    await reattachTask(scope, idOf(root));

    expect(lookups()[0].sort()).toEqual(
      [root.externalId, child.externalId, grandchild.externalId].sort(),
    );
    expect([root, child, grandchild].map(stateOf)).toEqual([
      LinkState.SYNCED,
      LinkState.SYNCED,
      LinkState.SYNCED,
    ]);
    expect([root, child, grandchild].map((item) => taskOf(item.externalId).title)).toEqual([
      'Root',
      'Child',
      'Grandchild',
    ]);
    expect(taskOf(grandchild.externalId).parentTaskId).toBe(idOf(child));
    expect(moved(-1).taskIds).toHaveLength(3);
  });

  it('mirrors the project the issue moved to while it was detached', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));

    const proj = project({ title: 'Launch' });
    answerLookup([{ ...item, projectExternalId: proj.externalId }], [proj]);
    await reattachTask(scope, idOf(item));

    const mirrored = db.select().from(projectsTable).all();
    expect(mirrored.map((row) => row.title)).toEqual(['Launch']);
    expect(taskOf(item.externalId).projectId).toBe(mirrored[0].id);
    expect(moved(-1).changed.sort()).toEqual(['project', 'task']);
  });

  it('leaves an open descendant archived in Linear detached', async () => {
    const [root, child, grandchild] = tree();
    await sync(root, child, grandchild);
    detachTask(scope, idOf(root));

    answerLookup([root, { ...child, hidden: true }, grandchild]);
    await reattachTask(scope, idOf(root));

    expect([root, child, grandchild].map(stateOf)).toEqual([
      LinkState.SYNCED,
      LinkState.DETACHED,
      LinkState.SYNCED,
    ]);
  });

  it('leaves a descendant that no longer resolves detached and top-level', async () => {
    const [root, child, grandchild] = tree();
    await sync(root, child, grandchild);
    detachTask(scope, idOf(root));

    // the child was deleted in Linear; the grandchild now hangs off the root there
    answerLookup([root, { ...grandchild, parentExternalId: root.externalId }]);
    await reattachTask(scope, idOf(root));

    expect([root, child, grandchild].map(stateOf)).toEqual([
      LinkState.SYNCED,
      LinkState.DETACHED,
      LinkState.SYNCED,
    ]);
    expect(taskOf(child.externalId)).toMatchObject({ parentTaskId: null, archivedAt: null });
    expect(taskOf(grandchild.externalId).parentTaskId).toBe(idOf(root));
  });

  it('refuses a task with a local subtask and changes nothing', async () => {
    const item = issue();
    await sync(item);
    const id = idOf(item);
    detachTask(scope, id);
    updateTask(scope, id, { title: 'Mine', dueDate: TOMORROW });
    const local = createSubtask(scope, id, { title: 'Local subtask' });
    answerLookup([item]);

    await expect(reattachTask(scope, id)).rejects.toThrow(/local subtasks/);

    expect(lookups()).toEqual([]);
    expect(stateOf(item)).toBe(LinkState.DETACHED);
    expect(taskOf(item.externalId).title).toBe('Mine');
    expect(getTask(scope, local.id).parentTaskId).toBe(id);
  });

  it('refuses a local subtask deeper in the detached subtree', async () => {
    const [root, child, grandchild] = tree();
    await sync(root, child, grandchild);
    detachTask(scope, idOf(root));
    // the child becomes top-level, gets a local subtask, and goes back under the root by hand
    promoteSubtask(scope, idOf(grandchild));
    updateTask(scope, idOf(grandchild), { dueDate: TOMORROW });
    createSubtask(scope, idOf(grandchild), { title: 'Local' });
    db.update(tasksTable)
      .set({ parentTaskId: idOf(child) })
      .where(eq(tasksTable.id, idOf(grandchild)))
      .run();
    answerLookup([root, child, grandchild]);

    await expect(reattachTask(scope, idOf(root))).rejects.toThrow(/local subtasks/);
    expect(stateOf(root)).toBe(LinkState.DETACHED);
  });

  it('refuses a task that is not detached', async () => {
    const local = createTask(scope, { title: 'Local', dueDate: TOMORROW });
    await expect(reattachTask(scope, local.id)).rejects.toThrow(DetachError);

    const item = issue();
    await sync(item);
    await expect(reattachTask(scope, idOf(item))).rejects.toThrow(/not detached/);
  });

  it('refuses while the integration is disabled or the source is off', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));
    answerLookup([item]);

    setIntegrationEnabled(scope, integrationId, false);
    await expect(reattachTask(scope, idOf(item))).rejects.toThrow(/integration is disabled/);

    setIntegrationEnabled(scope, integrationId, true);
    setSourceEnabled(scope, sourceId, false);
    await expect(reattachTask(scope, idOf(item))).rejects.toThrow(/source is turned off/);

    expect(lookups()).toEqual([]);
    expect(stateOf(item)).toBe(LinkState.DETACHED);
  });

  it('refuses a task whose integration was disconnected', async () => {
    const item = issue();
    await sync(item);
    const id = idOf(item);
    detachTask(scope, id);
    // a disconnect deletes the source, which nulls the link's sourceId
    db.update(externalLinks).set({ sourceId: null }).where(eq(externalLinks.taskId, id)).run();

    await expect(reattachTask(scope, id)).rejects.toThrow(/disconnected/);
    const [link] = db.select().from(externalLinks).where(eq(externalLinks.taskId, id)).all();
    expect(link.state).toBe(LinkState.DETACHED);
  });
});

describe('Detach — mentions', () => {
  // a synced task's text is the provider's and mentions nothing; a detached one's is the user's
  it("counts a task's mentions while it is detached, with its subtree's, and not once reattached", async () => {
    const target = createTask(scope, { title: 'Target' });
    const description = `See [it](devbrain://task/${target.id})`;
    const root = issue({ description });
    const child = issue({ description, parentExternalId: root.externalId });
    await sync(root, child);
    expect(countMentions(scope, target.id)).toBe(0);
    const heard: string[] = [];
    scope.changes.add((change) => heard.push(`${change.area} ${change.type}`));

    detachTask(scope, idOf(root));
    expect(countMentions(scope, target.id)).toBe(2);
    // indexed by the command, before anything hears of the detach
    expect(heard).toEqual(['mention changed', 'mention changed', 'taskLink detached']);

    answerLookup([root, child]);
    await reattachTask(scope, idOf(root));
    expect(countMentions(scope, target.id)).toBe(0);
    expect(heard.at(-1)).toBe('taskLink reattached');
  });

  it('indexes in the detach itself: neither happens without the other', async () => {
    const target = createTask(scope, { title: 'Target' });
    const item = issue({ description: `See [it](devbrain://task/${target.id})` });
    await sync(item);
    db.run('DROP TABLE mentions');

    expect(() => detachTask(scope, idOf(item))).toThrow();

    expect(stateOf(item)).toBe(LinkState.SYNCED);
    expect(changes).toEqual([]);
  });
});

describe('Detach — closing the workspace', () => {
  it('stops a reattach waiting on the provider, which writes nothing', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));
    // a provider that ignores cancellation doesn't hold up the close
    const answer = deferred<TaskResolution>();
    let signal: AbortSignal | undefined;
    (provider.tasks as TaskSource).resolveTasks = (_auth, _ids, options) => {
      signal = options?.signal;
      return answer.promise;
    };
    const reattaching = reattachTask(scope, idOf(item));
    const rejected = expect(reattaching).rejects.toBeInstanceOf(WorkspaceClosedError);
    await vi.waitFor(() => expect(signal).toBeDefined());

    await scope.jobs.shutdown();
    await rejected;
    expect(signal?.aborted).toBe(true);
    answer.resolve({ found: [{ ...item, title: 'Late' }], projects: [], gone: [], skipped: 0 });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(stateOf(item)).toBe(LinkState.DETACHED);
    expect(taskOf(item.externalId).title).toBe(item.title);
    expect(changes.map((change) => change.type)).toEqual(['detached']);
    expect(scope.logger.error).not.toHaveBeenCalled();
  });

  it('logs no refusal as a failed job', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));
    answerLookup([]);

    await expect(reattachTask(scope, idOf(item))).rejects.toThrow(DetachError);

    expect(scope.logger.error).not.toHaveBeenCalled();
  });
});

describe('Sync — reattachTasks', () => {
  it('passes rejected credentials up, moving the integration to needs_reauth and leaving the link detached', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));
    provider.tasks.respondToLookup = () => {
      throw new IntegrationAuthError('rejected');
    };

    await expect(reattachTask(scope, idOf(item))).rejects.toThrow(IntegrationAuthError);

    // as a run's rejected credentials do (withSource)
    expect(getIntegration(scope.db, integrationId).status).toBe(IntegrationStatus.NEEDS_REAUTH);
    expect(stateOf(item)).toBe(LinkState.DETACHED);
    expect(changes.map((change) => change.type)).not.toContain('reattached');
  });

  it('refuses while the integration needs re-authentication', async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));
    markNeedsReauth(scope, integrationId);

    await expect(reattachTask(scope, idOf(item))).rejects.toThrow(
      /until its integration is reconnected/,
    );
    expect(provider.tasks.lookups).toEqual([]);
    expect(stateOf(item)).toBe(LinkState.DETACHED);
  });

  it("is not a run: the source's cursor and sync status stay as they were", async () => {
    const item = issue();
    await sync(item);
    detachTask(scope, idOf(item));
    const before = db.select().from(externalSources).where(eq(externalSources.id, sourceId)).get();

    answerLookup([{ ...item, updatedAt: V2 }]);
    const result = await reattachTasks(scope, sourceId, item.externalId, []);

    expect(result).toMatchObject({ ok: true, summary: { reattached: [idOf(item)], updated: 1 } });
    expect(db.select().from(externalSources).where(eq(externalSources.id, sourceId)).get()).toEqual(
      before,
    );
  });
});

describe('Sync — reattachGroups', () => {
  it('resolves every group in one lookup and writes or refuses each on its own', async () => {
    const [root, child] = [issue(), issue()];
    child.parentExternalId = root.externalId;
    const filed = project();
    const inProject = issue({ projectExternalId: filed.externalId });
    const gone = issue();
    const reassigned = issue();
    const neverDetached = issue();
    await sync(root, child, inProject, gone, reassigned, neverDetached);
    for (const item of [root, inProject, gone, reassigned]) detachTask(scope, idOf(item));
    answerLookup(
      [
        root,
        child,
        { ...inProject, updatedAt: V2 },
        { ...reassigned, assignedToViewer: false },
        neverDetached,
      ],
      [filed],
    );

    const results = await reattachGroups(scope, sourceId, [
      { rootExternalId: root.externalId, descendantExternalIds: [child.externalId] },
      { rootExternalId: inProject.externalId, descendantExternalIds: [] },
      { rootExternalId: gone.externalId, descendantExternalIds: [] },
      { rootExternalId: reassigned.externalId, descendantExternalIds: [] },
      // not detached, so the write refuses it, as when it changed while the provider answered
      { rootExternalId: neverDetached.externalId, descendantExternalIds: [] },
    ]);

    // one request for all six ids
    expect(lookups()).toEqual([
      [
        root.externalId,
        child.externalId,
        inProject.externalId,
        gone.externalId,
        reassigned.externalId,
        neverDetached.externalId,
      ],
    ]);
    expect(results.get(root.externalId)).toMatchObject({
      ok: true,
      summary: { reattached: [idOf(root), idOf(child)] },
    });
    expect(results.get(inProject.externalId)).toMatchObject({ ok: true });
    expect(results.get(gone.externalId)).toEqual({ ok: false, reason: ReattachRefusal.GONE });
    expect(results.get(reassigned.externalId)).toEqual({
      ok: false,
      reason: ReattachRefusal.UNASSIGNED,
    });
    expect(results.get(neverDetached.externalId)).toEqual({
      ok: false,
      reason: ReattachRefusal.CHANGED,
    });
    expect(stateOf(root)).toBe(LinkState.SYNCED);
    expect(stateOf(child)).toBe(LinkState.SYNCED);
    expect(stateOf(gone)).toBe(LinkState.DETACHED);
    expect(stateOf(reassigned)).toBe(LinkState.DETACHED);
    // each group's write files its tasks in their projects
    expect(taskOf(inProject.externalId).projectId).not.toBeNull();
  });

  it('refuses every group without a lookup while the source is off', async () => {
    const items = [issue(), issue()];
    await sync(...items);
    for (const item of items) detachTask(scope, idOf(item));
    setSourceEnabled(scope, sourceId, false);

    const results = await reattachGroups(
      scope,
      sourceId,
      items.map((item) => ({ rootExternalId: item.externalId, descendantExternalIds: [] })),
    );

    expect([...results.values()]).toEqual([
      { ok: false, reason: SyncSkipReason.SOURCE_DISABLED },
      { ok: false, reason: SyncSkipReason.SOURCE_DISABLED },
    ]);
    expect(lookups()).toEqual([]);
  });

  it('makes no request for no groups', async () => {
    expect(await reattachGroups(scope, sourceId, [])).toEqual(new Map());
    expect(lookups()).toEqual([]);
  });
});

describe('Detach — archive', () => {
  it('archives and restores every level of a detached three-level subtree', async () => {
    const [root, child, grandchild] = tree();
    await sync(root, child, grandchild);
    detachTask(scope, idOf(root));
    const note = await createNote(scope, { title: 'Leaf note', linkedTaskId: idOf(grandchild) });

    archiveTask(scope, idOf(root));

    for (const item of [root, child, grandchild]) {
      expect(taskOf(item.externalId).archivedAt).not.toBeNull();
    }
    expect(listArchived(db, { entityType: 'notes' }).items.map((row) => row.id)).toEqual([note.id]);

    restoreTask(scope, idOf(root));

    for (const item of [root, child, grandchild]) {
      expect(taskOf(item.externalId).archivedAt).toBeNull();
    }
    expect(listArchived(db).items).toEqual([]);
  });
});
