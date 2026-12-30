import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { sql } from 'drizzle-orm';
import Database from 'better-sqlite3';
import { createDb, testScope } from '../utils';
import {
  archiveNote,
  archiveProject,
  archiveTask,
  archiveTasks,
  deleteMany,
  emptyTrash,
  listArchived,
  restoreMany,
  restoreNote,
  restoreProject,
  restoreTask,
} from '../../archive';
import type { Change } from '../../scope';
import { ProjectService } from '../../projects/service';
import {
  createSubtask,
  createTask,
  createTaskTrees,
  deleteTask,
  getTask,
  getTasksByIds,
  listTasks,
} from '../../tasks';
import { InvalidCursorError } from '../../shared/pagination';
import type { TaskId } from '@common/ids';
import { AlreadyArchivedError, NotFoundError } from '../../shared/errors';
import { toDateString } from '@common/dates';
import { createNote, getNote, listNotes } from '../../notes';

const TOMORROW = toDateString(new Date(Date.now() + 24 * 60 * 60 * 1000));

let db: BetterSQLite3Database;
let scope: ReturnType<typeof testScope>;
let projects: ProjectService;
let workspacePath: string;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-archive-'));
  await fs.mkdir(path.join(workspacePath, 'notes'), { recursive: true });
  scope = testScope(db, path.join(workspacePath, 'notes'));
  projects = new ProjectService(scope);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

// whether the database connection is inside a transaction now; createDb's type leaves out $client
function inTransaction(): boolean {
  return (db as typeof db & { $client: Database.Database }).$client.inTransaction;
}

describe('the changes an archive or restore sends', () => {
  // every change sent, with whether it was sent inside the archive's transaction
  function record() {
    const changes: (Extract<Change, { area: 'archive' }> & { inTransaction: boolean })[] = [];
    scope.changes.add((change) => {
      if (change.area !== 'archive') return;
      changes.push({ ...change, inTransaction: inTransaction() });
    });
    return changes;
  }

  // a task with a subtask, a note on each, and a note on an unrelated task
  async function taskTree() {
    const task = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const subtask = createSubtask(scope, task.id, { title: 'Child', dueDate: TOMORROW });
    const taskNote = await createNote(scope, { title: 'On parent', linkedTaskId: task.id });
    const subtaskNote = await createNote(scope, {
      title: 'On child',
      linkedTaskId: subtask.id,
    });
    const other = createTask(scope, { title: 'Other', dueDate: TOMORROW });
    await createNote(scope, { title: 'On other', linkedTaskId: other.id });
    return { task, subtask, taskNote, subtaskNote };
  }

  it('archiving and restoring a task sends its whole subtree and their notes', async () => {
    const { task, subtask, taskNote, subtaskNote } = await taskTree();
    const changes = record();

    archiveTask(scope, task.id);
    restoreTask(scope, task.id);

    const touched = {
      taskIds: expect.arrayContaining([task.id, subtask.id]),
      projectIds: [],
      noteIds: expect.arrayContaining([taskNote.id, subtaskNote.id]),
      inTransaction: true,
    };
    expect(changes).toEqual([
      { area: 'archive', type: 'archived', ...touched },
      { area: 'archive', type: 'restored', ...touched },
    ]);
    expect(changes.map((c) => [c.taskIds.length, c.noteIds.length])).toEqual([
      [2, 2],
      [2, 2],
    ]);
  });

  // a restored note would otherwise read "Edited just now" and jump to the top of its list
  it('leaves updatedAt as it was through a move to the trash and back', async () => {
    const project = projects.createProject({ title: 'P' });
    const task = createTask(scope, { title: 'T', projectId: project.id });
    const note = await createNote(scope, { title: 'N', projectId: project.id });
    const lone = await createNote(scope, { title: 'Lone' });
    const edited = () => [
      projects.getById(project.id, { includeArchived: true }).updatedAt,
      getTask(db, task.id, { includeArchived: true }).updatedAt,
      getNote(scope.db, note.id, { includeArchived: true }).updatedAt,
      getNote(scope.db, lone.id, { includeArchived: true }).updatedAt,
    ];
    const before = edited();
    await new Promise((resolve) => setTimeout(resolve, 5));

    archiveProject(scope, project.id);
    archiveNote(scope, lone.id);
    expect(edited()).toEqual(before);

    restoreProject(scope, project.id);
    restoreNote(scope, lone.id);
    expect(edited()).toEqual(before);
  });

  // a subtask's project is its own: it may be in none, or another
  it("takes the subtasks of a project's tasks to the trash and back, whatever their project", () => {
    const project = projects.createProject({ title: 'P' });
    const parent = createTask(scope, { title: 'Parent', projectId: project.id });
    const child = createSubtask(scope, parent.id, { title: 'Child', projectId: null });

    archiveProject(scope, project.id);
    expect(getTask(db, child.id, { includeArchived: true }).archivedAt).toEqual(
      getTask(db, parent.id, { includeArchived: true }).archivedAt,
    );

    restoreProject(scope, project.id);
    expect(getTask(db, parent.id).archivedAt).toBeNull();
    expect(getTask(db, child.id).archivedAt).toBeNull();

    // and nothing is left behind to keep the parent in the trash
    archiveProject(scope, project.id);
    expect(() => deleteTask(scope, parent.id)).not.toThrow();
  });

  it('archiving and restoring a project sends its tasks and notes', async () => {
    const project = projects.createProject({ title: 'Apollo', dueDate: TOMORROW });
    const task = createTask(scope, {
      title: 'In project',
      dueDate: TOMORROW,
      projectId: project.id,
    });
    const subtask = createSubtask(scope, task.id, { title: 'Child', dueDate: TOMORROW });
    const projectNote = await createNote(scope, { title: 'Plan', projectId: project.id });
    const taskNote = await createNote(scope, { title: 'Log', linkedTaskId: subtask.id });
    createTask(scope, { title: 'Elsewhere', dueDate: TOMORROW });
    const changes = record();

    archiveProject(scope, project.id);
    restoreProject(scope, project.id);

    const touched = {
      taskIds: expect.arrayContaining([task.id, subtask.id]),
      projectIds: [project.id],
      noteIds: expect.arrayContaining([projectNote.id, taskNote.id]),
      inTransaction: true,
    };
    expect(changes).toEqual([
      { area: 'archive', type: 'archived', ...touched },
      { area: 'archive', type: 'restored', ...touched },
    ]);
    expect(changes.map((c) => [c.taskIds.length, c.noteIds.length])).toEqual([
      [2, 2],
      [2, 2],
    ]);
  });

  it('archiving and restoring a note sends only the note', async () => {
    const note = await createNote(scope, { title: 'Minutes' });
    const changes = record();

    archiveNote(scope, note.id);
    restoreNote(scope, note.id);

    const touched = { taskIds: [], projectIds: [], noteIds: [note.id], inTransaction: true };
    expect(changes).toEqual([
      { area: 'archive', type: 'archived', ...touched },
      { area: 'archive', type: 'restored', ...touched },
    ]);
  });

  it('sends nothing when the archive or restore is refused', async () => {
    const task = createTask(scope, { title: 'Active', dueDate: TOMORROW });
    const changes = record();

    expect(() => restoreTask(scope, task.id)).toThrow();
    archiveTask(scope, task.id);
    expect(() => archiveTask(scope, task.id)).toThrow();

    expect(changes.map((c) => c.type)).toEqual(['archived']);
  });

  it('a listener that throws fails neither the archive nor the other listeners', async () => {
    const task = createTask(scope, { title: 'Active', dueDate: TOMORROW });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    scope.changes.add(() => {
      throw new Error('listener failed');
    });
    const changes = record();

    try {
      expect(archiveTask(scope, task.id).archivedAt).not.toBeNull();
    } finally {
      error.mockRestore();
    }
    expect(changes).toHaveLength(1);
    expect(listArchived(db).items.map((e) => e.id)).toEqual([task.id]);
  });

  it('stops sending to a listener once it unsubscribes', async () => {
    const note = await createNote(scope, { title: 'Minutes' });
    const listener = vi.fn();
    const unsubscribe = scope.changes.add(listener);

    archiveNote(scope, note.id);
    unsubscribe();
    restoreNote(scope, note.id);

    expect(listener).toHaveBeenCalledOnce();
  });
});

describe('search, kept in step in the same transaction', () => {
  // an index that can't be written fails the call: the row and search never disagree
  it('changes nothing and sends nothing when the index write fails', async () => {
    const project = projects.createProject({ title: 'P' });
    const task = createTask(scope, { title: 'T' });
    const note = await createNote(scope, { title: 'N' });
    const trashedProject = projects.createProject({ title: 'Trashed P' });
    const trashedTask = createTask(scope, { title: 'Trashed T' });
    archiveProject(scope, trashedProject.id);
    archiveTask(scope, trashedTask.id);
    const trashed = () =>
      listArchived(db)
        .items.map(({ id }) => id)
        .sort();
    const before = trashed();
    const listener = vi.fn();
    scope.changes.add(listener);
    db.run(sql`drop table search_index`);

    expect(() => archiveTask(scope, task.id)).toThrow(/search_index/);
    expect(() => archiveTasks(scope, [task.id])).toThrow(/search_index/);
    expect(() => archiveProject(scope, project.id)).toThrow(/search_index/);
    expect(() => archiveNote(scope, note.id)).toThrow(/search_index/);
    expect(() => restoreTask(scope, trashedTask.id)).toThrow(/search_index/);
    expect(() => restoreProject(scope, trashedProject.id)).toThrow(/search_index/);
    const both = { taskIds: [trashedTask.id], projectIds: [trashedProject.id], noteIds: [] };
    expect(() => restoreMany(scope, both)).toThrow(/search_index/);
    await expect(deleteMany(scope, both)).rejects.toThrow(/search_index/);
    await expect(emptyTrash(scope)).rejects.toThrow(/search_index/);

    expect(trashed()).toEqual(before);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('listArchived', () => {
  it('returns an empty list when nothing is archived', async () => {
    createTask(scope, { title: 'Active', dueDate: TOMORROW });
    projects.createProject({ title: 'Active', dueDate: TOMORROW });
    await createNote(scope, { title: 'Active' });

    expect(listArchived(db).items).toEqual([]);
  });

  it('returns archived tasks, projects and notes in one list', async () => {
    const task = createTask(scope, { title: 'Archived task', dueDate: TOMORROW });
    const project = projects.createProject({
      title: 'Archived project',
      dueDate: TOMORROW,
    });
    const note = await createNote(scope, { title: 'Archived note' });

    archiveTask(scope, task.id);
    archiveProject(scope, project.id);
    archiveNote(scope, note.id);

    const result = listArchived(db).items;
    expect(result).toHaveLength(3);
    expect(result.map((entity) => entity.id).sort()).toEqual([task.id, project.id, note.id].sort());
  });

  it('tags each row with its entity type', async () => {
    const task = createTask(scope, { title: 'T', dueDate: TOMORROW });
    const project = projects.createProject({ title: 'P', dueDate: TOMORROW });
    const note = await createNote(scope, { title: 'N' });

    archiveTask(scope, task.id);
    archiveProject(scope, project.id);
    archiveNote(scope, note.id);

    const byId = new Map(listArchived(db).items.map((entity) => [entity.id, entity]));
    expect(byId.get(task.id)?.entityType).toBe('tasks');
    expect(byId.get(project.id)?.entityType).toBe('projects');
    expect(byId.get(note.id)?.entityType).toBe('notes');
  });

  it('carries the title of each archived entity', async () => {
    const task = createTask(scope, { title: 'My task title', dueDate: TOMORROW });
    archiveTask(scope, task.id);

    const [entity] = listArchived(db).items;
    expect(entity.title).toBe('My task title');
  });

  it('decodes archivedAt as a Date', async () => {
    const task = createTask(scope, { title: 'T', dueDate: TOMORROW });
    const archived = archiveTask(scope, task.id);

    const [entity] = listArchived(db).items;
    expect(entity.archivedAt).toBeInstanceOf(Date);
    expect(entity.archivedAt.getTime()).toBe(archived.archivedAt!.getTime());
  });

  it('sorts most recently archived first, across entity types', async () => {
    const project = projects.createProject({ title: 'First', dueDate: TOMORROW });
    const task = createTask(scope, { title: 'Second', dueDate: TOMORROW });
    const note = await createNote(scope, { title: 'Third' });

    // archivedAt is stamped with Date.now() at archive time, so the writes have
    // to be spread out to produce a deterministic order
    archiveProject(scope, project.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    archiveTask(scope, task.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    archiveNote(scope, note.id);

    const result = listArchived(db).items;
    expect(result.map((entity) => entity.id)).toEqual([note.id, task.id, project.id]);
  });

  it('excludes entities that have been restored', async () => {
    const task = createTask(scope, { title: 'Restored', dueDate: TOMORROW });
    const stillArchived = createTask(scope, { title: 'Still archived', dueDate: TOMORROW });

    archiveTask(scope, task.id);
    archiveTask(scope, stillArchived.id);
    restoreTask(scope, task.id);

    expect(listArchived(db).items.map((entity) => entity.id)).toEqual([stillArchived.id]);
  });

  it('lists cascade-archived children alongside the entity that triggered them', async () => {
    const project = projects.createProject({ title: 'Parent project', dueDate: TOMORROW });
    const task = createTask(scope, {
      title: 'Task in project',
      dueDate: TOMORROW,
      projectId: project.id,
    });
    const note = await createNote(scope, { title: 'Task note', linkedTaskId: task.id });

    archiveProject(scope, project.id);

    const ids = listArchived(db).items.map((entity) => entity.id);
    expect(ids).toHaveLength(3);
    expect(ids).toContain(project.id);
    expect(ids).toContain(task.id);
    expect(ids).toContain(note.id);
  });
});

describe('listArchived cursor pagination', () => {
  function collect(limit: number) {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = listArchived(db, {}, { limit, cursor });
      expect(page.items.length).toBeLessThanOrEqual(limit);
      ids.push(...page.items.map((entity) => entity.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return ids;
  }

  it('returns a null nextCursor when everything fits', async () => {
    const task = createTask(scope, { title: 'T', dueDate: TOMORROW });
    archiveTask(scope, task.id);

    const page = listArchived(db);
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  });

  it('paginated order matches unpaginated order, across entity types and tied archivedAt', async () => {
    // each project cascade stamps the project, its task and the task's note with
    // the same archivedAt, so pages have to break ties on id across all three tables
    for (let i = 0; i < 3; i++) {
      const project = projects.createProject({ title: `P${i}`, dueDate: TOMORROW });
      const task = createTask(scope, {
        title: `T${i}`,
        dueDate: TOMORROW,
        projectId: project.id,
      });
      await createNote(scope, { title: `N${i}`, linkedTaskId: task.id });
      archiveProject(scope, project.id);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const looseNote = await createNote(scope, { title: 'Loose' });
    archiveNote(scope, looseNote.id);

    const full = listArchived(db, {}, { limit: 200 }).items.map((entity) => entity.id);
    expect(full).toHaveLength(10);
    expect(new Set(full).size).toBe(10);
    for (const limit of [1, 2, 3, 4]) {
      expect(collect(limit)).toEqual(full);
    }
  });

  it('rejects an invalid limit, a garbage cursor and a cursor from another list', async () => {
    const a = await createNote(scope, { title: 'a' });
    const b = await createNote(scope, { title: 'b' });
    archiveNote(scope, a.id);
    archiveNote(scope, b.id);

    expect(() => listArchived(db, {}, { limit: 0 })).toThrow(RangeError);
    expect(() => listArchived(db, {}, { cursor: '!!' })).toThrow(InvalidCursorError);

    // a cursor from a different list (here the active-notes list) is rejected
    await createNote(scope, { title: 'c' });
    await createNote(scope, { title: 'd' });
    const otherCursor = listNotes(scope.db, {}, { sortBy: 'title' }, { limit: 1 }).nextCursor!;
    expect(() => listArchived(db, {}, { cursor: otherCursor })).toThrow(InvalidCursorError);
  });
});

describe('listArchived entity type filter', () => {
  // two of each entity type, archived in a known order (oldest first)
  async function seed() {
    const created: { id: string; entityType: 'tasks' | 'projects' | 'notes' }[] = [];
    for (let i = 0; i < 2; i++) {
      const task = createTask(scope, { title: `T${i}`, dueDate: TOMORROW });
      const project = projects.createProject({ title: `P${i}`, dueDate: TOMORROW });
      const note = await createNote(scope, { title: `N${i}` });
      for (const [id, entityType, archiveIt] of [
        [task.id, 'tasks', () => archiveTask(scope, task.id)],
        [project.id, 'projects', () => archiveProject(scope, project.id)],
        [note.id, 'notes', () => archiveNote(scope, note.id)],
      ] as const) {
        archiveIt();
        created.push({ id, entityType });
        // archivedAt is stamped with Date.now(), so spread the writes out
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
    }
    // most recently archived first, as listArchived returns them
    return created.reverse();
  }

  it("defaults to 'all', and 'all' returns every entity type", async () => {
    const created = await seed();
    const all = listArchived(db, { entityType: 'all' }).items.map((entity) => entity.id);
    expect(all).toEqual(created.map((entity) => entity.id));
    expect(listArchived(db).items.map((entity) => entity.id)).toEqual(all);
  });

  it.each(['tasks', 'projects', 'notes'] as const)(
    'returns only archived %s, most recently archived first',
    async (entityType) => {
      const created = await seed();
      const result = listArchived(db, { entityType }).items;
      expect(result.every((entity) => entity.entityType === entityType)).toBe(true);
      expect(result.map((entity) => entity.id)).toEqual(
        created.filter((entity) => entity.entityType === entityType).map((entity) => entity.id),
      );
    },
  );

  it('carries the title and archivedAt for a single entity type', async () => {
    const note = await createNote(scope, { title: 'Only note' });
    const archived = archiveNote(scope, note.id);

    const [entity] = listArchived(db, { entityType: 'notes' }).items;
    expect(entity).toEqual({
      id: note.id,
      entityType: 'notes',
      title: 'Only note',
      archivedAt: archived.archivedAt,
      // a note's own fields (list-details.test.ts covers them)
      preview: null,
      project: null,
    });
  });

  it('includes cascade-archived children under their own type', async () => {
    const project = projects.createProject({ title: 'Parent', dueDate: TOMORROW });
    const task = createTask(scope, {
      title: 'Child',
      dueDate: TOMORROW,
      projectId: project.id,
    });
    archiveProject(scope, project.id);

    expect(listArchived(db, { entityType: 'tasks' }).items.map((e) => e.id)).toEqual([task.id]);
    expect(listArchived(db, { entityType: 'projects' }).items.map((e) => e.id)).toEqual([
      project.id,
    ]);
  });

  it.each(['all', 'tasks', 'projects', 'notes'] as const)(
    "paginates within the '%s' filter",
    async (entityType) => {
      await seed();
      const full = listArchived(db, { entityType }, { limit: 200 }).items.map(
        (entity) => entity.id,
      );

      const ids: string[] = [];
      let cursor: string | undefined;
      do {
        const page = listArchived(db, { entityType }, { limit: 1, cursor });
        expect(page.items.length).toBeLessThanOrEqual(1);
        ids.push(...page.items.map((entity) => entity.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(ids).toEqual(full);
    },
  );
});

describe('archiveTasks', () => {
  it('archives every task with its subtree and linked notes, in one archived change', async () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW });
    const sub = createSubtask(scope, a.id, { title: 'A sub' });
    const b = createTask(scope, { title: 'B' });
    const kept = createTask(scope, { title: 'Kept', dueDate: TOMORROW });
    const note = await createNote(scope, { title: 'B notes', linkedTaskId: b.id });
    const changes: (Extract<Change, { area: 'archive' }> & { inTransaction: boolean })[] = [];
    scope.changes.add((change) => {
      if (change.area !== 'archive') return;
      changes.push({ ...change, inTransaction: inTransaction() });
    });

    const archived = archiveTasks(scope, [b.id, a.id]);

    expect(archived.map((t) => t.id)).toEqual([b.id, a.id]);
    expect(archived.every((t) => t.archivedAt instanceof Date && t.external === null)).toBe(true);
    expect(getTasksByIds(db, [a.id, sub.id, b.id, kept.id]).map((t) => t.id)).toEqual([kept.id]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      type: 'archived',
      projectIds: [],
      noteIds: [note.id],
      inTransaction: true,
    });
    expect([...changes[0].taskIds].sort()).toEqual([a.id, sub.id, b.id].sort());
  });

  it('takes a selected subtask along with its selected parent', () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });

    const archived = archiveTasks(scope, [sub.id, parent.id]);

    expect(archived.map((t) => t.id)).toEqual([sub.id, parent.id]);
    expect(getTasksByIds(db, [parent.id, sub.id])).toEqual([]);
  });

  it('fails as a whole for a missing or already archived task, archiving none', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW });
    const done = createTask(scope, { title: 'Done', dueDate: TOMORROW });
    archiveTask(scope, done.id);
    const listener = vi.fn();
    scope.changes.add(listener);

    expect(() => archiveTasks(scope, [a.id, 'tsk_missing' as TaskId])).toThrow(NotFoundError);
    expect(() => archiveTasks(scope, [a.id, done.id])).toThrow(AlreadyArchivedError);

    expect(getTask(db, a.id).archivedAt).toBeNull();
    expect(listener).not.toHaveBeenCalled();
  });

  it('archives a selection of thousands, with their subtasks', () => {
    // one subtree walk per id joined with OR hit SQLite's expression depth limit near 1000
    const trees = Array.from({ length: 2000 }, (_, i) => ({
      title: `T${i}`,
      subtasks: [{ title: `S${i}` }],
    }));
    const created = createTaskTrees(scope, trees);
    const roots = created.filter((task) => task.parentTaskId === null).map((task) => task.id);

    expect(archiveTasks(scope, roots)).toHaveLength(2000);
    expect(listTasks(db, {}, undefined, { limit: 10 }).items).toEqual([]);
  });

  it('returns nothing for no ids, and counts a repeated id once', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW });
    expect(archiveTasks(scope, [])).toEqual([]);
    expect(archiveTasks(scope, [a.id, a.id])).toHaveLength(1);
  });
});
