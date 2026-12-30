import { describe, it, expect, expectTypeOf, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { ExternalSourceId, NoteId, ProjectId, TaskId } from '@common/ids';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { projects as projectsTable } from '@main/db/schema/projects';
import { notes as notesTable } from '@main/db/schema/notes';
import { createDb, testScope } from '../utils';
import {
  archiveNote,
  archiveProject,
  archiveTask,
  emptyTrash,
  listArchived,
  restoreNote,
  restoreTask,
  type ArchiveChange,
  type TrashDelete,
} from '../../archive';
import {
  listFavorites,
  setNoteFavorite,
  setProjectFavorite,
  setTaskFavorite,
} from '../../favorites';
import { ProjectChange, ProjectService } from '../../projects/service';
import { listRecents, recordView } from '../../recents';
import { SyncWriter } from '../../sync/writer';
import { TaskPageItems } from '../../sync/types';
import type { Change, WorkspaceScope } from '../../scope';
import { createSubtask, createTask, deleteTask, getTask } from '../../tasks';
import {
  AuthType,
  LinkState,
  ProjectStatus,
  Provider,
  SourceType,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import { ExternalProject, ExternalTask } from '../../integrations/types';
import { ExternalReadOnlyError, NotArchivedError, NotFoundError } from '../../shared/errors';
import { toDateString } from '@common/dates';
import {
  createNote,
  deleteNote,
  listNotes,
  removeDeletedNoteFiles,
  updateNote,
  updateNoteContent,
} from '../../notes';

// Permanent deletion of tasks, projects and notes (deleteTask,
// ProjectService.deleteProject, deleteNote), only from the trash: an item must be
// archived first. Search is kept in step by the workspace, which tests/workspace covers.

const TOMORROW = toDateString(new Date(Date.now() + 86_400_000));
const CREATED = new Date('2026-01-15T09:00:00Z');
const V1 = new Date('2026-10-01T12:00:00Z');
const V2 = new Date('2026-10-02T12:00:00Z');

let db: BetterSQLite3Database;
let workspacePath: string;
let projects: ProjectService;
let scope: ReturnType<typeof testScope>;
let writer: SyncWriter;
let sourceId: ExternalSourceId;
let itemCount = 0;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-delete-'));
  await fs.mkdir(path.join(workspacePath, 'notes'), { recursive: true });
  scope = testScope(db, path.join(workspacePath, 'notes'));
  projects = new ProjectService(scope);
  writer = new SyncWriter(db);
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

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

// whether the database connection is inside a transaction now; createDb's type leaves out $client
function inTransaction(): boolean {
  return (db as typeof db & { $client: Database.Database }).$client.inTransaction;
}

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

function page(items: Partial<TaskPageItems>): TaskPageItems {
  return { projects: [], tasks: [], removedIds: [], ...items };
}

function linkOf(externalId: string) {
  return db
    .select()
    .from(externalLinks)
    .where(and(eq(externalLinks.sourceId, sourceId), eq(externalLinks.externalId, externalId)))
    .get();
}

function setLinkState(externalId: string, state: LinkState) {
  db.update(externalLinks)
    .set({ state })
    .where(and(eq(externalLinks.sourceId, sourceId), eq(externalLinks.externalId, externalId)))
    .run();
}

function taskRows(ids: TaskId[]) {
  return db.select().from(tasksTable).where(inArray(tasksTable.id, ids)).all();
}

function taskRow(id: TaskId) {
  return db.select().from(tasksTable).where(eq(tasksTable.id, id)).get();
}

function noteRow(id: NoteId) {
  return db.select().from(notesTable).where(eq(notesTable.id, id)).get();
}

function projectRow(id: ProjectId) {
  return db.select().from(projectsTable).where(eq(projectsTable.id, id)).get();
}

function noteFile(id: NoteId): string {
  return path.join(workspacePath, 'notes', `${id}.md`);
}

async function exists(file: string): Promise<boolean> {
  return fs.access(file).then(
    () => true,
    () => false,
  );
}

describe('foreign keys', () => {
  it('are enforced on a migrated connection, so deletes cascade and set null', () => {
    const sqlite = (db as typeof db & { $client: Database.Database }).$client;
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});

describe('deleteTask', () => {
  it('deletes the task and its subtasks at any depth, and leaves other tasks alone', () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    const grandchild = createSubtask(scope, sub.id, { title: 'Grandchild' });
    const other = createTask(scope, { title: 'Other', dueDate: TOMORROW });
    archiveTask(scope, task.id);

    const result = deleteTask(scope, task.id);

    // the task asked for first
    expect(result.taskIds[0]).toBe(task.id);
    expect([...result.taskIds].sort()).toEqual([task.id, sub.id, grandchild.id].sort());
    expect(result.unlinkedNoteIds).toEqual([]);
    expect(taskRows([task.id, sub.id, grandchild.id])).toEqual([]);
    expect(taskRow(other.id)).toBeDefined();
  });

  it('deletes only a subtask and what is below it', () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    const sibling = createSubtask(scope, task.id, { title: 'Sibling' });
    archiveTask(scope, sub.id);

    expect(deleteTask(scope, sub.id).taskIds).toEqual([sub.id]);
    expect(taskRow(task.id)).toBeDefined();
    expect(taskRow(sibling.id)).toBeDefined();
  });

  it('keeps the task notes of the task and its subtasks, unlinked, so each can be reused', async () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    const taskNote = await createNote(scope, { title: 'On parent', linkedTaskId: task.id });
    const subNote = await createNote(scope, { title: 'On child', linkedTaskId: sub.id });
    const other = createTask(scope, { title: 'Other', dueDate: TOMORROW });
    const otherNote = await createNote(scope, { title: 'On other', linkedTaskId: other.id });
    // the notes go to the trash with the task
    archiveTask(scope, task.id);

    const result = deleteTask(scope, task.id);

    expect([...result.unlinkedNoteIds].sort()).toEqual([taskNote.id, subNote.id].sort());
    // still in the trash, where each can be restored or deleted on its own
    expect(noteRow(taskNote.id)).toMatchObject({
      linkedTaskId: null,
      archivedAt: expect.any(Date),
    });
    expect(noteRow(subNote.id)).toMatchObject({ linkedTaskId: null });
    expect(noteRow(otherNote.id)).toMatchObject({ linkedTaskId: other.id });
    // the note files are the user's and stay
    expect(await exists(noteFile(taskNote.id))).toBe(true);
    // a note freed by the delete can become another task's task note once restored (one in the
    // trash is read-only); one task note per task holds
    restoreNote(scope, taskNote.id);
    restoreNote(scope, subNote.id);
    const fresh = createTask(scope, { title: 'Fresh', dueDate: TOMORROW });
    updateNote(scope, taskNote.id, { linkedTaskId: fresh.id });
    expect(() => updateNote(scope, subNote.id, { linkedTaskId: fresh.id })).toThrow();
  });

  it('refuses an active task with not_archived, changing nothing', async () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    const taskNote = await createNote(scope, { title: 'On parent', linkedTaskId: task.id });
    const listener = vi.fn();
    scope.changes.add(listener);

    expect(() => deleteTask(scope, task.id)).toThrow(NotArchivedError);
    expect(() => deleteTask(scope, sub.id)).toThrow(NotArchivedError);
    expect(taskRows([task.id, sub.id])).toHaveLength(2);
    expect(noteRow(taskNote.id)).toMatchObject({ linkedTaskId: task.id });
    expect(listener).not.toHaveBeenCalled();
  });

  it('leaves the trash with the rest of what was archived along', async () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const taskNote = await createNote(scope, { title: 'On parent', linkedTaskId: task.id });
    archiveTask(scope, task.id);

    deleteTask(scope, task.id);

    expect(listArchived(db).items.map((item) => item.id)).toEqual([taskNote.id]);
  });

  it('deletes an archived subtask on its own', () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    archiveTask(scope, task.id);

    expect(deleteTask(scope, sub.id).taskIds).toEqual([sub.id]);
    expect(taskRow(task.id)).toBeDefined();
  });

  it('takes the task out of favorites and recents', () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const kept = createTask(scope, { title: 'Kept', dueDate: TOMORROW });
    setTaskFavorite(scope, task.id, true);
    setTaskFavorite(scope, kept.id, true);
    recordView(scope, task.id);
    recordView(scope, kept.id);
    archiveTask(scope, task.id);

    deleteTask(scope, task.id);

    expect(listFavorites(db).items.map((item) => item.entity.id)).toEqual([kept.id]);
    expect(listRecents(db).items.map((item) => item.entity.id)).toEqual([kept.id]);
  });

  it('throws NotFoundError for an unknown task, and for one already deleted', () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    archiveTask(scope, task.id);
    deleteTask(scope, task.id);

    expect(() => deleteTask(scope, task.id)).toThrow(NotFoundError);
    expect(() => deleteTask(scope, 'tsk_unknown' as TaskId)).toThrow(NotFoundError);
  });

  it('sends every id it removed, as the last step of its transaction', async () => {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    const taskNote = await createNote(scope, { title: 'On parent', linkedTaskId: task.id });
    archiveTask(scope, task.id);
    const changes: (Change & { inTransaction: boolean })[] = [];
    scope.changes.add((change) => changes.push({ ...change, inTransaction: inTransaction() }));

    const result = deleteTask(scope, task.id);

    expect(changes).toEqual([{ area: 'task', type: 'deleted', ...result, inTransaction: true }]);
    expect(result).toEqual({ taskIds: [task.id, sub.id], unlinkedNoteIds: [taskNote.id] });
  });

  it('sends nothing and deletes nothing when it fails', () => {
    const listener = vi.fn();
    scope.changes.add(listener);

    expect(() => deleteTask(scope, 'tsk_unknown' as TaskId)).toThrow(NotFoundError);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('deleteTask — synced tasks', () => {
  it('refuses a synced task, which is never in the trash, changing nothing', () => {
    const parent = issue();
    const child = issue({ parentExternalId: parent.externalId });
    writer.applyTaskPage(sourceId, page({ tasks: [parent, child] }));
    const taskId = linkOf(parent.externalId)!.taskId!;

    expect(() => deleteTask(scope, taskId)).toThrow(NotArchivedError);
    // and it cannot be put there: archive refuses it
    expect(() => archiveTask(scope, taskId)).toThrow(ExternalReadOnlyError);
    expect(taskRow(taskId)).toBeDefined();
    expect(linkOf(child.externalId)!.state).toBe(LinkState.SYNCED);
  });

  it('deletes a removed task whose sub-issue stayed, which sync made top-level', () => {
    const parent = issue();
    const child = issue({ parentExternalId: parent.externalId });
    writer.applyTaskPage(sourceId, page({ tasks: [parent, child] }));
    // sync archives the parent alone, and its sub-issue that stays leaves it
    writer.applyTaskPage(sourceId, page({ removedIds: [parent.externalId] }));
    const taskId = linkOf(parent.externalId)!.taskId!;
    const childId = linkOf(child.externalId)!.taskId!;
    expect(taskRow(childId)).toMatchObject({ parentTaskId: null, archivedAt: null });

    expect(deleteTask(scope, taskId).taskIds).toEqual([taskId]);
    expect(taskRow(childId)).toMatchObject({ archivedAt: null });
  });

  it('refuses a removed task while a synced task is still live under it', () => {
    const parent = issue();
    const child = issue({ parentExternalId: parent.externalId });
    writer.applyTaskPage(sourceId, page({ tasks: [parent, child] }));
    writer.applyTaskPage(sourceId, page({ removedIds: [parent.externalId] }));
    const taskId = linkOf(parent.externalId)!.taskId!;
    const childId = linkOf(child.externalId)!.taskId!;
    // sync no longer leaves one there; the guard holds for one that is, however it got there
    db.update(tasksTable).set({ parentTaskId: taskId }).where(eq(tasksTable.id, childId)).run();

    expect(() => deleteTask(scope, taskId)).toThrow(NotArchivedError);
    expect(taskRow(childId)).toMatchObject({ archivedAt: null });
  });

  it('deletes a detached task and its detached subtree, with their links', () => {
    const parent = issue();
    const child = issue({ parentExternalId: parent.externalId });
    writer.applyTaskPage(sourceId, page({ tasks: [parent, child] }));
    // what DetachService.detachTask does to the subtree
    setLinkState(parent.externalId, LinkState.DETACHED);
    setLinkState(child.externalId, LinkState.DETACHED);
    const taskId = linkOf(parent.externalId)!.taskId!;
    const childId = linkOf(child.externalId)!.taskId!;
    archiveTask(scope, taskId);

    expect(deleteTask(scope, taskId).taskIds).toEqual([taskId, childId]);
    expect(linkOf(parent.externalId)).toBeUndefined();
    expect(linkOf(child.externalId)).toBeUndefined();
  });

  it("only deletes the user's copy: if Linear sends the issue again, it syncs back as a new task", () => {
    const item = issue();
    writer.applyTaskPage(sourceId, page({ tasks: [item] }));
    setLinkState(item.externalId, LinkState.DETACHED);
    const taskId = linkOf(item.externalId)!.taskId!;
    archiveTask(scope, taskId);
    deleteTask(scope, taskId);

    // still assigned, and changed in Linear since
    const summary = writer.applyTaskPage(sourceId, page({ tasks: [{ ...item, updatedAt: V2 }] }));

    expect(summary.inserted).toBe(1);
    const link = linkOf(item.externalId)!;
    expect(link.state).toBe(LinkState.SYNCED);
    expect(link.taskId).not.toBe(taskId);
    expect(taskRow(link.taskId!)).toMatchObject({ archivedAt: null });
  });

  it('deletes a removed task (archived by sync); it comes back new if assigned again', async () => {
    const item = issue();
    writer.applyTaskPage(sourceId, page({ tasks: [item] }));
    writer.applyTaskPage(sourceId, page({ removedIds: [item.externalId] }));
    const taskId = linkOf(item.externalId)!.taskId!;
    expect(taskRow(taskId)?.archivedAt).not.toBeNull();
    const taskNote = await createNote(scope, { title: 'Kept', linkedTaskId: taskId });

    expect(deleteTask(scope, taskId)).toEqual({
      taskIds: [taskId],
      unlinkedNoteIds: [taskNote.id],
    });

    writer.applyTaskPage(sourceId, page({ tasks: [{ ...item, updatedAt: V2 }] }));
    expect(linkOf(item.externalId)).toMatchObject({ state: LinkState.SYNCED });
    expect(linkOf(item.externalId)!.taskId).not.toBe(taskId);
  });

  it('deletes a local subtask of a detached task, leaving the detached task alone', () => {
    const item = issue();
    writer.applyTaskPage(sourceId, page({ tasks: [item] }));
    setLinkState(item.externalId, LinkState.DETACHED);
    const taskId = linkOf(item.externalId)!.taskId!;
    const local = createSubtask(scope, taskId, { title: 'Mine', dueDate: TOMORROW });
    archiveTask(scope, local.id);

    expect(deleteTask(scope, local.id).taskIds).toEqual([local.id]);
    expect(linkOf(item.externalId)!.state).toBe(LinkState.DETACHED);
  });
});

describe('ProjectService.deleteProject', () => {
  it('deletes the project and keeps its tasks and notes, without it', async () => {
    const proj = projects.createProject({ title: 'Launch', dueDate: TOMORROW });
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW, projectId: proj.id });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    const note = await createNote(scope, { title: 'Plan', projectId: proj.id });
    const otherProject = projects.createProject({ title: 'Other', dueDate: TOMORROW });
    const otherTask = createTask(scope, {
      title: 'Elsewhere',
      dueDate: TOMORROW,
      projectId: otherProject.id,
    });
    // its tasks and notes go to the trash with it
    archiveProject(scope, proj.id);

    const result = projects.deleteProject(proj.id);

    expect(result.projectId).toBe(proj.id);
    expect([...result.unfiledTaskIds].sort()).toEqual([task.id, sub.id].sort());
    expect(result.unfiledNoteIds).toEqual([note.id]);
    expect(projectRow(proj.id)).toBeUndefined();
    // still in the trash, without the project, where each can be restored on its own
    expect(taskRow(task.id)).toMatchObject({ projectId: null, archivedAt: expect.any(Date) });
    expect(taskRow(sub.id)).toMatchObject({ projectId: null, parentTaskId: task.id });
    expect(noteRow(note.id)).toMatchObject({ projectId: null, archivedAt: expect.any(Date) });
    expect(taskRow(otherTask.id)).toMatchObject({ projectId: otherProject.id, archivedAt: null });
    expect(
      listArchived(db)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual([task.id, sub.id, note.id].sort());
    restoreTask(scope, task.id);
    expect(getTask(db, task.id).projectId).toBeNull();
  });

  it('refuses an active project with not_archived', () => {
    const proj = projects.createProject({ title: 'Launch', dueDate: TOMORROW });
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW, projectId: proj.id });

    expect(() => projects.deleteProject(proj.id)).toThrow(NotArchivedError);
    expect(projectRow(proj.id)).toBeDefined();
    expect(taskRow(task.id)).toMatchObject({ projectId: proj.id });
  });

  it('takes the project out of favorites and recents', () => {
    const proj = projects.createProject({ title: 'Launch', dueDate: TOMORROW });
    setProjectFavorite(scope, proj.id, true);
    recordView(scope, proj.id);
    archiveProject(scope, proj.id);

    projects.deleteProject(proj.id);

    expect(listFavorites(db).items).toEqual([]);
    expect(listRecents(db).items).toEqual([]);
  });

  it('refuses a synced project, which is never in the trash', () => {
    const proj = project();
    writer.applyTaskPage(
      sourceId,
      page({ projects: [proj], tasks: [issue({ projectExternalId: proj.externalId })] }),
    );
    const projectId = linkOf(proj.externalId)!.projectId!;

    expect(() => projects.deleteProject(projectId)).toThrow(NotArchivedError);
    expect(() => archiveProject(scope, projectId)).toThrow(ExternalReadOnlyError);
    expect(projectRow(projectId)).toBeDefined();
  });

  it('deletes a detached project; it comes back as a new one only when Linear brings it back', () => {
    const proj = project();
    const item = issue({ projectExternalId: proj.externalId });
    writer.applyTaskPage(sourceId, page({ projects: [proj], tasks: [item] }));
    const projectId = linkOf(proj.externalId)!.projectId!;
    // what sync does to a project left holding only the user's tasks
    setLinkState(proj.externalId, LinkState.DETACHED);
    writer.applyTaskPage(sourceId, page({ removedIds: [item.externalId] }));
    const local = createTask(scope, { title: 'Mine', dueDate: TOMORROW, projectId });
    archiveProject(scope, projectId);

    expect(projects.deleteProject(projectId).unfiledTaskIds.sort()).toEqual(
      [local.id, linkOf(item.externalId)!.taskId!].sort(),
    );
    expect(linkOf(proj.externalId)).toBeUndefined();

    writer.applyTaskPage(
      sourceId,
      page({ projects: [{ ...proj, updatedAt: V2 }], tasks: [{ ...item, updatedAt: V2 }] }),
    );
    expect(linkOf(proj.externalId)!.projectId).not.toBe(projectId);
  });

  it('throws NotFoundError for an unknown project', () => {
    expect(() => projects.deleteProject('prj_unknown' as ProjectId)).toThrow(NotFoundError);
  });

  it('sends what it changed, as the last step of its transaction', () => {
    const proj = projects.createProject({ title: 'Launch', dueDate: TOMORROW });
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW, projectId: proj.id });
    archiveProject(scope, proj.id);
    const changes: (ProjectChange & { inTransaction: boolean })[] = [];
    projects.onChange((change) => changes.push({ ...change, inTransaction: inTransaction() }));

    projects.deleteProject(proj.id);

    expect(changes).toEqual([
      {
        type: 'deleted',
        projectId: proj.id,
        unfiledTaskIds: [task.id],
        unfiledNoteIds: [],
        inTransaction: true,
      },
    ]);
  });
});

describe('deleteNote', () => {
  it('deletes the row and the file, and keeps linked tasks, unlinked', async () => {
    const note = await createNote(scope, { title: 'Spec' });
    await updateNoteContent(scope, note.id, '# Spec');
    const task = createTask(scope, {
      title: 'From the note',
      dueDate: TOMORROW,
      linkedNoteId: note.id,
    });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    const other = await createNote(scope, { title: 'Other' });
    archiveNote(scope, note.id);

    const result = await deleteNote(scope, note.id);

    expect(result.noteId).toBe(note.id);
    expect(result.fileRemoved).toBe(true);
    expect([...result.unlinkedTaskIds].sort()).toEqual([task.id, sub.id].sort());
    expect(noteRow(note.id)).toBeUndefined();
    expect(await exists(noteFile(note.id))).toBe(false);
    expect(taskRow(task.id)).toMatchObject({ linkedNoteId: null });
    expect(taskRow(sub.id)).toMatchObject({ linkedNoteId: null });
    expect(await exists(noteFile(other.id))).toBe(true);
  });

  it('deletes a task note, naming its task, which is kept with no task note', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW });
    const note = await createNote(scope, { title: 'Task note', linkedTaskId: task.id });
    const before = taskRow(task.id)!;
    archiveNote(scope, note.id);

    const result = await deleteNote(scope, note.id);

    expect(result).toMatchObject({ linkedTaskId: task.id, unlinkedTaskIds: [] });
    // the link lived on the note: the task row is not written
    expect(taskRow(task.id)).toEqual(before);
    expect(listNotes(scope.db, { linkedTaskId: task.id }).items).toEqual([]);
    // the task can take a new task note
    const next = await createNote(scope, { title: 'New task note', linkedTaskId: task.id });
    expect(noteRow(next.id)).toMatchObject({ linkedTaskId: task.id });
  });

  it('names no task for a note that was not a task note', async () => {
    const note = await createNote(scope, { title: 'Loose' });
    archiveNote(scope, note.id);

    expect((await deleteNote(scope, note.id)).linkedTaskId).toBeNull();
  });

  it('refuses an active note with not_archived, keeping its file', async () => {
    const note = await createNote(scope, { title: 'Spec' });

    await expect(deleteNote(scope, note.id)).rejects.toThrow(NotArchivedError);
    expect(noteRow(note.id)).toBeDefined();
    expect(await exists(noteFile(note.id))).toBe(true);
  });

  it('leaves the trash', async () => {
    const note = await createNote(scope, { title: 'Spec' });
    archiveNote(scope, note.id);

    await deleteNote(scope, note.id);

    expect(listArchived(db).items).toEqual([]);
  });

  it('takes the note out of favorites and recents', async () => {
    const note = await createNote(scope, { title: 'Spec' });
    setNoteFavorite(scope, note.id, true);
    recordView(scope, note.id);
    archiveNote(scope, note.id);

    await deleteNote(scope, note.id);

    expect(listFavorites(db).items).toEqual([]);
    expect(listRecents(db).items).toEqual([]);
  });

  it('throws NotFoundError for an unknown note, and for one already deleted', async () => {
    const note = await createNote(scope, { title: 'Spec' });
    archiveNote(scope, note.id);
    await deleteNote(scope, note.id);

    await expect(deleteNote(scope, note.id)).rejects.toThrow(NotFoundError);
    await expect(deleteNote(scope, 'nte_unknown' as NoteId)).rejects.toThrow(NotFoundError);
  });

  it('counts a file already missing as removed', async () => {
    const note = await createNote(scope, { title: 'Spec' });
    await fs.rm(noteFile(note.id));
    archiveNote(scope, note.id);

    expect((await deleteNote(scope, note.id)).fileRemoved).toBe(true);
  });

  it('still deletes the note when its file cannot be removed, and logs the failure', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    scope = { ...scope, logger };
    const note = await createNote(scope, { title: 'Spec' });
    // a non-empty directory where the file was: removing it fails
    await fs.rm(noteFile(note.id));
    await fs.mkdir(noteFile(note.id));
    await fs.writeFile(path.join(noteFile(note.id), 'inside'), '');
    archiveNote(scope, note.id);

    const result = await deleteNote(scope, note.id);

    expect(result.fileRemoved).toBe(false);
    expect(noteRow(note.id)).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    // the class only, never the path
    expect(logger.warn.mock.calls[0][0]).not.toContain(workspacePath);
  });

  it('waits for a content save still writing, so it does not write the file back', async () => {
    const note = await createNote(scope, { title: 'Spec' });

    // saving when the note is trashed and deleted at once
    const save = updateNoteContent(scope, note.id, 'one');
    archiveNote(scope, note.id);
    const deletion = deleteNote(scope, note.id);
    // called after the delete: finds no note
    const late = updateNoteContent(scope, note.id, 'three');

    await expect(save).resolves.toMatchObject({ id: note.id });
    expect((await deletion).fileRemoved).toBe(true);
    await expect(late).rejects.toThrow(NotFoundError);
    expect(await exists(noteFile(note.id))).toBe(false);
    expect(await fs.readdir(path.join(workspacePath, 'notes'))).toEqual([]);
  });

  it('sends the delete inside its transaction, before the file is removed', async () => {
    const note = await createNote(scope, { title: 'Spec' });
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW, linkedNoteId: note.id });
    archiveNote(scope, note.id);
    const changes: (Change & { inTransaction: boolean })[] = [];
    scope.changes.add((change) => changes.push({ ...change, inTransaction: inTransaction() }));

    await deleteNote(scope, note.id);

    expect(changes).toEqual([
      {
        area: 'note',
        type: 'deleted',
        noteId: note.id,
        linkedTaskId: null,
        unlinkedTaskIds: [task.id],
        inTransaction: true,
      },
    ]);
  });
});

// Emptying the trash: emptyTrash deletes every archived row in one transaction,
// then the notes' files through removeDeletedNoteFiles.

describe('emptyTrash', () => {
  it('deletes every archived item in one change, keeping what lost a link to it', async () => {
    const proj = projects.createProject({ title: 'Old', dueDate: TOMORROW });
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const sub = createSubtask(scope, task.id, { title: 'Child' });
    const filed = createTask(scope, { title: 'Filed', dueDate: TOMORROW, projectId: proj.id });
    const taskNote = await createNote(scope, { title: 'On parent', linkedTaskId: task.id });
    const note = await createNote(scope, { title: 'Old' });
    const madeFromNote = createTask(scope, { title: 'From note', dueDate: TOMORROW });
    db.update(tasksTable)
      .set({ linkedNoteId: note.id })
      .where(eq(tasksTable.id, madeFromNote.id))
      .run();
    const active = await createNote(scope, { title: 'Active' });
    archiveProject(scope, proj.id);
    restoreTask(scope, filed.id);
    archiveTask(scope, task.id);
    restoreNote(scope, taskNote.id);
    archiveNote(scope, note.id);
    const changes: unknown[] = [];
    scope.changes.add((change) => {
      if (change.area !== 'archive') return;
      changes.push({ ...change, inTransaction: inTransaction() });
    });

    const result = await emptyTrash(scope);

    expect({ ...result, taskIds: [...result.taskIds].sort() }).toEqual({
      taskIds: [task.id, sub.id].sort(),
      projectIds: [proj.id],
      noteIds: [note.id],
      keptTaskIds: [],
      filesNotRemoved: [],
    });
    expect(changes).toEqual([
      {
        area: 'archive',
        type: 'emptied',
        taskIds: expect.arrayContaining(result.taskIds),
        projectIds: [proj.id],
        noteIds: [note.id],
        unlinkedTaskIds: expect.arrayContaining([filed.id, madeFromNote.id]),
        unlinkedNoteIds: [taskNote.id],
        inTransaction: true,
      },
    ]);
    expect(taskRows([task.id, sub.id])).toEqual([]);
    expect(projectRow(proj.id)).toBeUndefined();
    expect(noteRow(note.id)).toBeUndefined();
    expect(taskRow(filed.id)).toMatchObject({ projectId: null });
    expect(taskRow(madeFromNote.id)).toMatchObject({ linkedNoteId: null });
    expect(noteRow(taskNote.id)).toMatchObject({ linkedTaskId: null });
    expect(await exists(noteFile(note.id))).toBe(false);
    expect(await exists(noteFile(active.id))).toBe(true);
  });

  it('names the task a deleted task note belonged to', async () => {
    const owner = createTask(scope, { title: 'Owner', dueDate: TOMORROW });
    const taskNote = await createNote(scope, { title: 'Task note', linkedTaskId: owner.id });
    archiveNote(scope, taskNote.id);
    const changes: ArchiveChange[] = [];
    scope.changes.add((change) => {
      if (change.area !== 'archive') return;
      changes.push(change);
    });

    await emptyTrash(scope);

    expect(changes).toMatchObject([{ type: 'emptied', unlinkedTaskIds: [owner.id] }]);
  });

  it('keeps an archived task with a live synced task below it', async () => {
    const parent = issue();
    const child = issue({ parentExternalId: parent.externalId });
    writer.applyTaskPage(sourceId, page({ tasks: [parent, child] }));
    writer.applyTaskPage(sourceId, page({ removedIds: [parent.externalId] }));
    const taskId = linkOf(parent.externalId)!.taskId!;
    const childId = linkOf(child.externalId)!.taskId!;
    // sync makes the sub-issue that stays top-level; the guard holds for one left under it anyway
    db.update(tasksTable).set({ parentTaskId: taskId }).where(eq(tasksTable.id, childId)).run();
    const local = createTask(scope, { title: 'Local', dueDate: TOMORROW });
    archiveTask(scope, local.id);

    expect(await emptyTrash(scope)).toMatchObject({ taskIds: [local.id], keptTaskIds: [taskId] });
    expect(taskRow(taskId)).toBeDefined();
    expect(taskRow(childId)).toMatchObject({ archivedAt: null });
  });

  it('deletes nothing when a delete fails, and sends nothing for an empty trash', async () => {
    const task = createTask(scope, { title: 'Old', dueDate: TOMORROW });
    const note = await createNote(scope, { title: 'Old' });
    archiveTask(scope, task.id);
    archiveNote(scope, note.id);
    const changes: ArchiveChange[] = [];
    scope.changes.add((change) => {
      if (change.area !== 'archive') return;
      changes.push(change);
    });
    // the notes go last: a failure there must take the tasks' delete back too
    db.run(
      sql`create trigger refuse_note_delete before delete on notes begin select raise(abort, 'refused'); end`,
    );

    await expect(emptyTrash(scope)).rejects.toThrow('refused');
    expect(taskRow(task.id)).toBeDefined();
    expect(noteRow(note.id)).toBeDefined();
    expect(await exists(noteFile(note.id))).toBe(true);
    expect(changes).toEqual([]);

    db.run(sql`drop trigger refuse_note_delete`);
    await emptyTrash(scope);
    expect(await emptyTrash(scope)).toEqual({
      taskIds: [],
      projectIds: [],
      noteIds: [],
      keptTaskIds: [],
      filesNotRemoved: [],
    });
    expect(changes).toHaveLength(1);
  });

  it('needs the note files to be passed in', () => {
    // held by the types: a scope without what removes them doesn't compile
    expectTypeOf<Pick<WorkspaceScope, 'db' | 'changes'>>().not.toExtend<TrashDelete>();
    expectTypeOf(emptyTrash).parameter(0).toEqualTypeOf<TrashDelete>();
    expectTypeOf<TrashDelete>().toHaveProperty('notesPath');
  });
});

describe('removeDeletedNoteFiles', () => {
  it("leaves a note that still has its row, and reports a file it can't remove", async () => {
    const active = await createNote(scope, { title: 'Active' });
    const stuck = await createNote(scope, { title: 'Stuck' });
    const gone = await createNote(scope, { title: 'Gone' });
    db.delete(notesTable)
      .where(inArray(notesTable.id, [stuck.id, gone.id]))
      .run();
    // a non-empty folder where the file was: removing it fails
    await fs.rm(noteFile(stuck.id));
    await fs.mkdir(noteFile(stuck.id));
    await fs.writeFile(path.join(noteFile(stuck.id), 'x'), '');

    expect(await removeDeletedNoteFiles(scope, [stuck.id, gone.id, active.id])).toEqual([stuck.id]);
    expect(await exists(noteFile(active.id))).toBe(true);
    expect(await exists(noteFile(gone.id))).toBe(false);
  });

  it('removes a file after the content save already queued for it', async () => {
    const note = await createNote(scope, { title: 'Saving' });
    // it finds no row when it writes the preview, after the delete
    const save = updateNoteContent(scope, note.id, 'last words').catch((error: unknown) => error);
    db.delete(notesTable).where(eq(notesTable.id, note.id)).run();

    await removeDeletedNoteFiles(scope, [note.id]);

    // the save had read its row before the delete, so it wrote the file; the removal came after
    expect(await save).toBeInstanceOf(NotFoundError);
    expect(await exists(noteFile(note.id))).toBe(false);
  });
});
