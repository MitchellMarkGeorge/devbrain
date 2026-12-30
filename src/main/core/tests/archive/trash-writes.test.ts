import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateId } from '@common/ids';
import { ProjectStatus, TaskPriority, TaskStatus } from '@common/types';
import { createDb, testScope } from '../utils';
import { ArchiveService } from '../../archive/service';
import { setNoteFavorite, setProjectFavorite, setTaskFavorite } from '../../favorites';
import { ProjectService } from '../../projects/service';
import {
  convertTaskToProject,
  createSubtask,
  createTask,
  demoteTask,
  getTask,
  listTasks,
  promoteSubtask,
  updateTask,
  updateTaskLinks,
  updateTaskProject,
  updateTaskStatus,
  updateTasks,
} from '../../tasks';
import { AlreadyArchivedError, NotFoundError } from '../../shared/errors';
import { assertNotTrashed } from '../../shared/trash';
import { parseDateString } from '@common/dates';
import { createNote, getNote, readNoteContent, updateNote, updateNoteContent } from '../../notes';

// A task, project or note in the trash opens read-only, and core holds that rule: every write a
// user makes to one throws AlreadyArchivedError, changes nothing and sends no change. Restoring it
// makes it writable again; deleting and restoring are the archive's own paths (tests/delete,
// tests/archive). docs/deleting.md, "Writes to items in the trash".

const DUE = parseDateString('2026-12-01');

let db: BetterSQLite3Database;
let workspacePath: string;
let projects: ProjectService;
let archive: ArchiveService;
let scope: ReturnType<typeof testScope>;
let sent: Mock<(change: unknown) => void>;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-trash-writes-'));
  await fs.mkdir(path.join(workspacePath, 'notes'), { recursive: true });
  scope = testScope(db, path.join(workspacePath, 'notes'));
  projects = new ProjectService(scope);
  archive = new ArchiveService(db);
  sent = vi.fn();
  projects.onChange(sent);
  scope.changes.add(sent);
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

// a task in the trash, and its row as archived
function trashedTask() {
  const task = createTask(scope, { title: 'Ship', dueDate: DUE });
  archive.archiveTask(task.id);
  sent.mockClear();
  return getTask(db, task.id, { includeArchived: true });
}

describe('assertNotTrashed', () => {
  it('passes an active row, and refuses one in the trash or with no row', () => {
    const task = createTask(scope, { title: 'Ship' });
    expect(() => assertNotTrashed(db, task.id)).not.toThrow();
    archive.archiveTask(task.id);
    expect(() => assertNotTrashed(db, task.id)).toThrow(AlreadyArchivedError);
    expect(() => assertNotTrashed(db, generateId('task'))).toThrow(NotFoundError);
    expect(() => assertNotTrashed(db, generateId('project'))).toThrow(NotFoundError);
    expect(() => assertNotTrashed(db, generateId('note'))).toThrow(NotFoundError);
  });
});

describe('tasks in the trash', () => {
  it('refuses every write with AlreadyArchivedError, changing nothing', () => {
    const task = trashedTask();
    const active = createTask(scope, { title: 'Other' });
    const project = projects.createProject({ title: 'Launch' });
    sent.mockClear();

    const writes: [string, () => unknown][] = [
      ['update', () => updateTask(scope, task.id, { title: 'Renamed', dueDate: null })],
      ['status', () => updateTaskStatus(scope, task.id, TaskStatus.COMPLETED)],
      ['project', () => updateTaskProject(scope, task.id, project.id)],
      ['links', () => updateTaskLinks(scope, task.id, { linkedNoteId: null, linkedEventId: null })],
      ['promote', () => promoteSubtask(scope, task.id)],
      ['demote', () => demoteTask(scope, task.id, active.id)],
      ['demote under it', () => demoteTask(scope, active.id, task.id)],
      ['subtask', () => createSubtask(scope, task.id, { title: 'Part' })],
      ['convert', () => convertTaskToProject(scope, task.id)],
      ['favorite', () => setTaskFavorite(scope, task.id, true)],
      ['unfavorite', () => setTaskFavorite(scope, task.id, false)],
    ];
    for (const [name, write] of writes) {
      expect(write, name).toThrow(AlreadyArchivedError);
    }

    expect(getTask(db, task.id, { includeArchived: true })).toEqual(task);
    expect(getTask(db, active.id).parentTaskId).toBeNull();
    expect(sent).not.toHaveBeenCalled();
  });

  it('refuses a bulk update holding one, changing none of the tasks', () => {
    const task = trashedTask();
    const active = createTask(scope, { title: 'Other' });
    sent.mockClear();

    expect(() => updateTasks(scope, [active.id, task.id], { priority: TaskPriority.HIGH })).toThrow(
      AlreadyArchivedError,
    );

    expect(getTask(db, active.id).priority).toBe(TaskPriority.LOW);
    expect(sent).not.toHaveBeenCalled();
  });

  it('refuses a subtask archived with its parent', () => {
    const parent = createTask(scope, { title: 'Ship' });
    const sub = createSubtask(scope, parent.id, { title: 'Part' });
    archive.archiveTask(parent.id);

    expect(() => updateTask(scope, sub.id, { title: 'Renamed' })).toThrow(AlreadyArchivedError);
    expect(() => updateTaskStatus(scope, sub.id, TaskStatus.COMPLETED)).toThrow(
      AlreadyArchivedError,
    );
  });

  it('keeps a favorite it had, and takes writes again once restored', () => {
    const task = createTask(scope, { title: 'Ship' });
    setTaskFavorite(scope, task.id, true);
    archive.archiveTask(task.id);

    expect(() => setTaskFavorite(scope, task.id, false)).toThrow(AlreadyArchivedError);
    expect(getTask(db, task.id, { includeArchived: true }).favoritedAt).not.toBeNull();

    archive.restoreTask(task.id);
    expect(updateTask(scope, task.id, { title: 'Renamed' }).title).toBe('Renamed');
    expect(updateTaskStatus(scope, task.id, TaskStatus.COMPLETED).status).toBe(
      TaskStatus.COMPLETED,
    );
    expect(setTaskFavorite(scope, task.id, false).favoritedAt).toBeNull();
  });

  it('still refuses an unknown task with NotFoundError', () => {
    const id = generateId('task');
    expect(() => updateTask(scope, id, { title: 'x' })).toThrow(NotFoundError);
    expect(() => updateTaskStatus(scope, id, TaskStatus.COMPLETED)).toThrow(NotFoundError);
    expect(() => updateTaskLinks(scope, id, {})).toThrow(NotFoundError);
    expect(() => setTaskFavorite(scope, id, true)).toThrow(NotFoundError);
  });
});

describe('projects in the trash', () => {
  it('refuses updates, status, dates, colour and favourites, changing nothing', () => {
    const created = projects.createProject({ title: 'Launch', color: '#ff0000' });
    archive.archiveProject(created.id);
    sent.mockClear();

    const writes: [string, () => unknown][] = [
      ['title', () => projects.updateProject(created.id, { title: 'Renamed' })],
      ['dates', () => projects.updateProject(created.id, { dueDate: DUE, startDate: DUE })],
      ['colour', () => projects.updateProject(created.id, { color: '#00ff00' })],
      ['status', () => projects.updateStatus(created.id, ProjectStatus.COMPLETED)],
      ['favorite', () => setProjectFavorite(scope, created.id, true)],
      ['unfavorite', () => setProjectFavorite(scope, created.id, false)],
    ];
    for (const [name, write] of writes) {
      expect(write, name).toThrow(AlreadyArchivedError);
    }
    expect(sent).not.toHaveBeenCalled();

    archive.restoreProject(created.id);
    expect(projects.getById(created.id)).toMatchObject({
      title: 'Launch',
      color: '#ff0000',
      status: ProjectStatus.NOT_STARTED,
      dueDate: null,
      favoritedAt: null,
    });
    expect(projects.updateProject(created.id, { color: '#00ff00' }).color).toBe('#00ff00');
  });

  it('refuses a write to a task archived with its project', () => {
    // a task archived with its project is in the trash too
    const project = projects.createProject({ title: 'Launch', tasks: [{ title: 'Ship' }] });
    const [task] = listTasks(db, { projectId: project.id }).items;
    archive.archiveProject(project.id);

    expect(() => updateTaskProject(scope, task.id, null)).toThrow(AlreadyArchivedError);
  });
});

describe('notes in the trash', () => {
  it('refuses a rename, new links, content and favourites, changing nothing', async () => {
    const note = await createNote(scope, { title: 'Plan', content: 'First' });
    const task = createTask(scope, { title: 'Ship' });
    archive.archiveNote(note.id);
    sent.mockClear();

    expect(() => updateNote(scope, note.id, { title: 'Renamed' })).toThrow(AlreadyArchivedError);
    expect(() => updateNote(scope, note.id, { linkedTaskId: task.id })).toThrow(
      AlreadyArchivedError,
    );
    await expect(updateNoteContent(scope, note.id, 'Second')).rejects.toBeInstanceOf(
      AlreadyArchivedError,
    );
    expect(() => setNoteFavorite(scope, note.id, true)).toThrow(AlreadyArchivedError);
    expect(() => setNoteFavorite(scope, note.id, false)).toThrow(AlreadyArchivedError);
    expect(sent).not.toHaveBeenCalled();

    archive.restoreNote(note.id);
    expect(getNote(scope.db, note.id)).toMatchObject({ title: 'Plan', linkedTaskId: null });
    expect(await readNoteContent(scope, note.id)).toBe('First');
  });

  it('refuses a content save queued before the note went to the trash', async () => {
    const note = await createNote(scope, { title: 'Plan', content: 'First' });
    const first = updateNoteContent(scope, note.id, 'Second');
    const second = updateNoteContent(scope, note.id, 'Third');
    // the first save has read the row; the second runs after the archive
    archive.archiveNote(note.id);

    await expect(first).resolves.toMatchObject({ id: note.id });
    await expect(second).rejects.toBeInstanceOf(AlreadyArchivedError);
  });

  it('still refuses an unknown note with NotFoundError', async () => {
    const id = generateId('note');
    expect(() => updateNote(scope, id, { title: 'x' })).toThrow(NotFoundError);
    await expect(updateNoteContent(scope, id, 'x')).rejects.toBeInstanceOf(NotFoundError);
  });
});
