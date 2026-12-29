import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq, sql } from 'drizzle-orm';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateId, NoteId, ProjectId, EventId, TaskId } from '@common/ids';
import {
  createNote,
  filePathOfNote,
  getNote,
  getNotesByIds,
  listNotes,
  readNoteContent,
  updateNote,
  updateNoteContent,
  type NoteChange,
} from '../../notes';
import { ArchiveService } from '../../archive/service';
import { ProjectService } from '../../projects/service';
import { EventService } from '../../events/service';
import { TaskService } from '../../tasks/service';
import { ProjectStatus, TaskStatus } from '@common/types';
import { AlreadyArchivedError, NotArchivedError, NotFoundError } from '../../shared/errors';
import { fileExists } from '../../local/utils';
import { hashNoteContent, MalformedNoteFileError, readNoteFile } from '../../local/notes';
import { notes as notesTable } from '@main/db/schema/notes';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { projects as projectsTable } from '@main/db/schema/projects';
import { createDb, testScope } from '../utils';
import { InvalidCursorError } from '../../shared/pagination';
import { toDateString } from '@common/dates';

const TOMORROW = new Date(Date.now() + 86_400_000);
const TOMORROW_DAY = toDateString(TOMORROW);

let FAKE_PROJECT_ID: ProjectId;
let FAKE_OTHER_PROJECT_ID: ProjectId;
let FAKE_EVENT_ID: EventId;
let FAKE_TASK_ID: TaskId;

function notesFilePath(workspacePath: string, id: string): string {
  return path.join(workspacePath, 'notes', `${id}.md`);
}

let db: BetterSQLite3Database;
let workspacePath: string;
let scope: ReturnType<typeof testScope>;
let archive: ArchiveService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-notes-service-'));
  scope = testScope(db, path.join(workspacePath, 'notes'));
  archive = new ArchiveService(db);

  const projectService = new ProjectService(db, new TaskService(db));
  const eventService = new EventService(db);
  const taskService = new TaskService(db);

  FAKE_PROJECT_ID = projectService.createProject({
    title: 'Fake Project',
    dueDate: TOMORROW_DAY,
  }).id;
  FAKE_OTHER_PROJECT_ID = projectService.createProject({
    title: 'Fake Other Project',
    dueDate: TOMORROW_DAY,
  }).id;
  FAKE_EVENT_ID = eventService.createEvent({
    title: 'Fake Event',
    startAt: TOMORROW,
    endAt: TOMORROW,
  }).id;
  FAKE_TASK_ID = taskService.createTask({ title: 'Fake Task', dueDate: TOMORROW_DAY }).id;
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('notes — createNote', () => {
  it('creates a note row and a backing file with matching id and title', async () => {
    const note = await createNote(scope, { title: 'My note' });

    expect(note.id).toBeTruthy();
    expect(note.title).toBe('My note');

    const filePath = notesFilePath(workspacePath, note.id);
    expect(await fileExists(filePath)).toBe(true);

    const fileData = await readNoteFile(filePath);
    expect(fileData.id).toBe(note.id);
    expect(fileData.title).toBe('My note');
  });

  it('defaults title to an empty string when not provided', async () => {
    const note = await createNote(scope, {});
    expect(note.title).toBe('');
  });

  it('creates the backing file with empty content', async () => {
    const note = await createNote(scope, { title: 'Empty' });
    const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
    expect(fileData.content).toBe('');
  });

  it('stores the provided projectId', async () => {
    const note = await createNote(scope, { projectId: FAKE_PROJECT_ID });
    expect(note.projectId).toBe(FAKE_PROJECT_ID);
  });

  it('defaults projectId to null when not provided', async () => {
    const note = await createNote(scope, {});
    expect(note.projectId).toBeNull();
  });

  it('stores a provided linkedEventId', async () => {
    const note = await createNote(scope, { linkedEventId: FAKE_EVENT_ID });
    expect(note.linkedEventId).toBe(FAKE_EVENT_ID);
    expect(note.linkedTaskId).toBeNull();
  });

  it('stores a provided linkedTaskId', async () => {
    const note = await createNote(scope, { linkedTaskId: FAKE_TASK_ID });
    expect(note.linkedTaskId).toBe(FAKE_TASK_ID);
    expect(note.linkedEventId).toBeNull();
  });

  it('throws if both linkedEventId and linkedTaskId are provided, without creating a file', async () => {
    const eventId = generateId('event');
    const taskId = generateId('task');

    await expect(
      createNote(scope, { linkedEventId: eventId, linkedTaskId: taskId }),
    ).rejects.toMatchObject({
      code: 'invalid_input',
      message: expect.stringMatching(/cannot be linked to both/i),
    });

    // the notes directory should never have been created
    const notesDir = path.join(workspacePath, 'notes');
    await expect(fs.readdir(notesDir)).rejects.toThrow();
  });

  it("unlinks the task's note in the trash when a new task note is made, which restores plain", async () => {
    const changes: string[] = [];
    scope.changes.add((change) => {
      if (change.area !== 'note') return;
      changes.push(change.type === 'deleted' ? change.type : `${change.type} ${change.note.id}`);
    });
    const old = await createNote(scope, { linkedTaskId: FAKE_TASK_ID });
    archive.archiveNote(old.id);

    const replacement = await createNote(scope, { linkedTaskId: FAKE_TASK_ID });
    expect(replacement.linkedTaskId).toBe(FAKE_TASK_ID);
    expect(getNote(scope.db, old.id, { includeArchived: true }).linkedTaskId).toBeNull();
    // the trashed note's unlinking is announced, before the new note
    expect(changes.slice(-2)).toEqual([`updated ${old.id}`, `created ${replacement.id}`]);

    // back from the trash, it is a plain note beside the new task note
    expect(archive.restoreNote(old.id).linkedTaskId).toBeNull();
  });

  it("unlinks the task's note in the trash when another note is linked to the task", async () => {
    const old = await createNote(scope, { linkedTaskId: FAKE_TASK_ID });
    archive.archiveNote(old.id);
    const other = await createNote(scope, { title: 'Plain' });
    expect(updateNote(scope, other.id, { linkedTaskId: FAKE_TASK_ID }).linkedTaskId).toBe(
      FAKE_TASK_ID,
    );
    expect(getNote(scope.db, old.id, { includeArchived: true }).linkedTaskId).toBeNull();
  });

  it('cleans up the file it wrote if the DB insert fails', async () => {
    // linkedTaskId is unique, so a second note pointed at the same task
    // will fail at the DB layer after its file has already been written
    const taskId = FAKE_TASK_ID;
    await createNote(scope, { linkedTaskId: taskId });

    await expect(createNote(scope, { linkedTaskId: taskId })).rejects.toThrow();

    const notesDir = path.join(workspacePath, 'notes');
    const entries = await fs.readdir(notesDir);
    expect(entries).toHaveLength(1);
  });
});

describe('notes — getById', () => {
  it('returns the note for a valid id', async () => {
    const created = await createNote(scope, { title: 'Find me' });
    const found = getNote(scope.db, created.id);
    expect(found.id).toBe(created.id);
    expect(found.title).toBe('Find me');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => getNote(scope.db, generateId('note'))).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an archived note', async () => {
    const note = await createNote(scope, { title: 'Will be archived' });
    archive.archiveNote(note.id);
    expect(() => getNote(scope.db, note.id)).toThrow(NotFoundError);
  });

  it('returns the note with its list details: its project, whatever its status', async () => {
    const projects = new ProjectService(db, new TaskService(db));
    projects.updateStatus(FAKE_PROJECT_ID, ProjectStatus.COMPLETED);
    const note = await createNote(scope, { title: 'Plan', projectId: FAKE_PROJECT_ID });

    expect(getNote(scope.db, note.id)).toMatchObject({
      id: note.id,
      project: { id: FAKE_PROJECT_ID, title: 'Fake Project' },
      link: null,
    });
    archive.archiveNote(note.id);
    expect(() => getNote(scope.db, note.id)).toThrow(NotFoundError);
  });
});

describe('notes — filePathOf', () => {
  it("returns the path of an active note's file, and refuses an archived or unknown note", async () => {
    const note = await createNote(scope, { title: 'Plan' });
    expect(filePathOfNote(scope, note.id)).toBe(notesFilePath(workspacePath, note.id));
    expect(fsSync.existsSync(filePathOfNote(scope, note.id))).toBe(true);

    archive.archiveNote(note.id);
    expect(() => filePathOfNote(scope, note.id)).toThrow(NotFoundError);
    expect(() => filePathOfNote(scope, generateId('note'))).toThrow(NotFoundError);
  });
});

describe('notes — getByIds', () => {
  it('returns all notes matching the provided ids', async () => {
    const a = await createNote(scope, { title: 'A' });
    const b = await createNote(scope, { title: 'B' });
    await createNote(scope, { title: 'C' }); // not requested
    const result = getNotesByIds(scope.db, [a.id, b.id]);
    expect(result).toHaveLength(2);
    const ids = result.map((n) => n.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
  });

  it('returns an empty array when none of the ids match', async () => {
    const result = getNotesByIds(scope.db, [generateId('note'), generateId('note')]);
    expect(result).toHaveLength(0);
  });

  it('excludes archived notes even when their id is requested', async () => {
    const note = await createNote(scope, { title: 'Archived' });
    archive.archiveNote(note.id);
    const result = getNotesByIds(scope.db, [note.id]);
    expect(result).toHaveLength(0);
  });
});

describe('notes — listNotes', () => {
  it('returns all non-archived notes by default', async () => {
    const a = await createNote(scope, { title: 'A' });
    const b = await createNote(scope, { title: 'B' });
    const archived = await createNote(scope, { title: 'Archived' });
    archive.archiveNote(archived.id);

    const result = listNotes(scope.db).items;
    const ids = result.map((n) => n.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
    expect(ids).not.toContain(archived.id);
  });

  it('filter.projectId returns only notes in that project', async () => {
    const inProject = await createNote(scope, {
      title: 'In project',
      projectId: FAKE_PROJECT_ID,
    });
    await createNote(scope, { title: 'No project' });
    const result = listNotes(scope.db, { projectId: FAKE_PROJECT_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(inProject.id);
  });

  it('filter.projectId: null returns only notes without a project', async () => {
    await createNote(scope, { title: 'In project', projectId: FAKE_PROJECT_ID });
    const noProject = await createNote(scope, { title: 'No project' });
    const result = listNotes(scope.db, { projectId: null }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(noProject.id);
  });

  it('filter.linkedEventId returns only notes linked to that event', async () => {
    const linked = await createNote(scope, {
      title: 'Linked',
      linkedEventId: FAKE_EVENT_ID,
    });
    await createNote(scope, { title: 'Unlinked' });
    const result = listNotes(scope.db, { linkedEventId: FAKE_EVENT_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(linked.id);
  });

  it('filter.linkedEventId: null returns only notes without a linked event', async () => {
    await createNote(scope, { title: 'Linked', linkedEventId: FAKE_EVENT_ID });
    const unlinked = await createNote(scope, { title: 'Unlinked' });
    const result = listNotes(scope.db, { linkedEventId: null }).items;
    expect(result.map((n) => n.id)).toContain(unlinked.id);
  });

  it('filter.linkedTaskId returns only notes linked to that task', async () => {
    const linked = await createNote(scope, { title: 'Linked', linkedTaskId: FAKE_TASK_ID });
    await createNote(scope, { title: 'Unlinked' });
    const result = listNotes(scope.db, { linkedTaskId: FAKE_TASK_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(linked.id);
  });

  it('filter.linkedTo returns only the notes linked to an event, or to a task', async () => {
    const event = await createNote(scope, { title: 'Event', linkedEventId: FAKE_EVENT_ID });
    const task = await createNote(scope, { title: 'Task', linkedTaskId: FAKE_TASK_ID });
    await createNote(scope, { title: 'Unlinked' });
    expect(listNotes(scope.db, { linkedTo: 'event' }).items.map((n) => n.id)).toEqual([event.id]);
    expect(listNotes(scope.db, { linkedTo: 'task' }).items.map((n) => n.id)).toEqual([task.id]);
  });

  it('filter.linkedTo takes "none" and a list: the notes that are any of them', async () => {
    const event = await createNote(scope, { title: 'Event', linkedEventId: FAKE_EVENT_ID });
    const task = await createNote(scope, { title: 'Task', linkedTaskId: FAKE_TASK_ID });
    const unlinked = await createNote(scope, { title: 'Unlinked' });
    const idsFor = (linkedTo: ('event' | 'task' | 'none')[] | 'none') =>
      listNotes(scope.db, { linkedTo })
        .items.map((n) => n.id)
        .sort();
    expect(idsFor('none')).toEqual([unlinked.id]);
    expect(idsFor(['event', 'task'])).toEqual([event.id, task.id].sort());
    expect(idsFor(['task', 'none'])).toEqual([task.id, unlinked.id].sort());
    expect(idsFor(['event', 'task', 'none'])).toEqual([event.id, task.id, unlinked.id].sort());
    expect(idsFor([])).toEqual([]);
  });

  it('filter.editedFrom and editedBefore bound when the note was last edited', async () => {
    const old = await createNote(scope, { title: 'Old' });
    const recent = await createNote(scope, { title: 'Recent' });
    const cut = new Date(2026, 0, 10);
    db.update(notesTable)
      .set({ updatedAt: new Date(2026, 0, 9, 23, 59) })
      .where(eq(notesTable.id, old.id))
      .run();
    // the bound itself is from, not before
    db.update(notesTable).set({ updatedAt: cut }).where(eq(notesTable.id, recent.id)).run();
    const ids = (filter: Parameters<typeof listNotes>[1]) =>
      listNotes(scope.db, filter).items.map((n) => n.id);
    expect(ids({ editedFrom: cut })).toEqual([recent.id]);
    expect(ids({ editedBefore: cut })).toEqual([old.id]);
    expect(ids({ editedFrom: new Date(2026, 0, 9), editedBefore: cut })).toEqual([old.id]);
  });

  it('filter.hasTasks is the notes tasks were made from, one in the trash not counting', async () => {
    const taskService = new TaskService(db);
    const made = await createNote(scope, { title: 'Made into a task' });
    const trashed = await createNote(scope, { title: 'Its task is in the trash' });
    const plain = await createNote(scope, { title: 'Plain' });
    taskService.createTask({ title: 'From the note', linkedNoteId: made.id });
    const gone = taskService.createTask({ title: 'Trashed', linkedNoteId: trashed.id });
    archive.archiveTask(gone.id);
    const ids = (hasTasks: boolean) =>
      listNotes(scope.db, { hasTasks })
        .items.map((n) => n.id)
        .sort();
    expect(ids(true)).toEqual([made.id]);
    expect(ids(false)).toEqual([trashed.id, plain.id].sort());
  });

  it('filter.projectId takes a list, null among them being the notes in no project', async () => {
    const inProject = await createNote(scope, { title: 'In', projectId: FAKE_PROJECT_ID });
    const noProject = await createNote(scope, { title: 'None' });
    const idsFor = (projectId: (ProjectId | null)[]) =>
      listNotes(scope.db, { projectId })
        .items.map((n) => n.id)
        .sort();
    expect(idsFor([FAKE_PROJECT_ID])).toEqual([inProject.id]);
    expect(idsFor([FAKE_PROJECT_ID, null])).toEqual([inProject.id, noProject.id].sort());
    expect(idsFor([null])).toEqual([noProject.id]);
  });

  it('filter.linkedTaskId: null returns only notes without a linked task', async () => {
    await createNote(scope, { title: 'Linked', linkedTaskId: FAKE_TASK_ID });
    const unlinked = await createNote(scope, { title: 'Unlinked' });
    const result = listNotes(scope.db, { linkedTaskId: null }).items;
    expect(result.map((n) => n.id)).toContain(unlinked.id);
  });

  it('defaults to sorting by updatedAt descending', async () => {
    const a = await createNote(scope, { title: 'A' });
    const b = await createNote(scope, { title: 'B' });
    // inserts take updatedAt from SQLite's unixepoch() (whole seconds) and updates from new Date()
    // (ms), so an update landing on the same second's .000 ties with B; move the clock ahead to break it
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 });
    try {
      updateNote(scope, a.id, { title: 'A updated' });
    } finally {
      vi.useRealTimers();
    }
    const result = listNotes(scope.db).items;
    const ids = result.map((n) => n.id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
  });

  it('sort=created orders by createdAt descending', async () => {
    const first = await createNote(scope, { title: 'First' });
    const second = await createNote(scope, { title: 'Second' });

    // the DB's createdAt default only has whole-second resolution, so two
    // notes created back-to-back in a test can tie — pin explicit, distinct
    // timestamps to make the ordering assertion deterministic
    db.update(notesTable)
      .set({ createdAt: new Date('2024-01-01') })
      .where(eq(notesTable.id, first.id))
      .run();
    db.update(notesTable)
      .set({ createdAt: new Date('2024-01-02') })
      .where(eq(notesTable.id, second.id))
      .run();

    const result = listNotes(scope.db, {}, { sortBy: 'createdAt' }).items;
    expect(result[0].id).toBe(second.id);
    expect(result[result.length - 1].id).toBe(first.id);
  });

  it('sort=title orders alphabetically ascending when direction=asc', async () => {
    await createNote(scope, { title: 'Banana' });
    await createNote(scope, { title: 'Apple' });
    await createNote(scope, { title: 'Cherry' });
    const result = listNotes(scope.db, {}, { sortBy: 'title', direction: 'asc' }).items;
    expect(result.map((n) => n.title)).toEqual(['Apple', 'Banana', 'Cherry']);
  });

  it('direction defaults to desc for sort=title', async () => {
    await createNote(scope, { title: 'Banana' });
    await createNote(scope, { title: 'Apple' });
    const result = listNotes(scope.db, {}, { sortBy: 'title' }).items;
    expect(result[0].title).toBe('Banana');
  });

  it('excludes archived notes regardless of filter', async () => {
    const note = await createNote(scope, {
      title: 'Will archive',
      projectId: FAKE_PROJECT_ID,
    });
    archive.archiveNote(note.id);
    const result = listNotes(scope.db, { projectId: FAKE_PROJECT_ID }).items;
    expect(result.map((n) => n.id)).not.toContain(note.id);
  });

  it('combines filter and sort correctly', async () => {
    const b = await createNote(scope, { title: 'B', projectId: FAKE_PROJECT_ID });
    const a = await createNote(scope, { title: 'A', projectId: FAKE_PROJECT_ID });
    await createNote(scope, { title: 'Other project', projectId: FAKE_OTHER_PROJECT_ID });

    const result = listNotes(
      scope.db,
      { projectId: FAKE_PROJECT_ID },
      { sortBy: 'title', direction: 'asc' },
    ).items;
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(a.id);
    expect(result[1].id).toBe(b.id);
  });
});

describe('notes — list row details', () => {
  it('gives a note its project and its linked task', async () => {
    const note = await createNote(scope, {
      title: 'Linked',
      projectId: FAKE_PROJECT_ID,
      linkedTaskId: FAKE_TASK_ID,
    });

    const [item] = listNotes(scope.db).items.filter((n) => n.id === note.id);

    expect(item.project).toEqual({ id: FAKE_PROJECT_ID, title: 'Fake Project', color: null });
    expect(item.link).toEqual({
      type: 'task',
      id: FAKE_TASK_ID,
      title: 'Fake Task',
      status: TaskStatus.NOT_STARTED,
    });
  });

  it("gives a note its linked event, in the event's own colour", async () => {
    const event = new EventService(db).createEvent({
      title: 'Mitchell/Jesse 1:1',
      startAt: TOMORROW,
      endAt: TOMORROW,
      color: '#22c55e',
    });
    const note = await createNote(scope, { title: 'Minutes', linkedEventId: event.id });

    const [item] = listNotes(scope.db).items.filter((n) => n.id === note.id);

    expect(item.link).toEqual({
      type: 'event',
      id: event.id,
      title: 'Mitchell/Jesse 1:1',
      startAt: TOMORROW,
      color: '#22c55e',
      // a one-off: no meeting to name, and on the calendar
      originalStart: null,
      cancelled: false,
    });
    expect(item.project).toBeNull();
  });

  it('leaves out a linked task or project that is archived', async () => {
    const note = await createNote(scope, {
      title: 'Linked',
      projectId: FAKE_OTHER_PROJECT_ID,
      linkedTaskId: FAKE_TASK_ID,
    });
    // archiving either through ArchiveService archives the note too, so only the rows are set
    db.update(tasksTable)
      .set({ archivedAt: new Date() })
      .where(eq(tasksTable.id, FAKE_TASK_ID))
      .run();
    db.update(projectsTable)
      .set({ archivedAt: new Date() })
      .where(eq(projectsTable.id, FAKE_OTHER_PROJECT_ID))
      .run();

    const [item] = listNotes(scope.db).items.filter((n) => n.id === note.id);

    expect(item.link).toBeNull();
    expect(item.project).toBeNull();
  });
});

describe('notes — updateNote', () => {
  // the file says what the note is called to whatever else reads it
  it("rewrites the title in the file's front matter, leaving the body as it is", async () => {
    const note = await createNote(scope, { title: 'Old', content: 'body\n\n- [ ] item' });

    updateNote(scope, note.id, { title: 'New' });
    await scope.jobs.shutdown();

    expect(await readNoteFile(notesFilePath(workspacePath, note.id))).toEqual({
      id: note.id,
      title: 'New',
      content: 'body\n\n- [ ] item',
    });
  });

  it('keeps the last title in the file through renames and a content save in flight', async () => {
    const note = await createNote(scope, { title: 'Old', content: 'body' });

    // the save read the old title before its file write
    const save = updateNoteContent(scope, note.id, 'body 2');
    updateNote(scope, note.id, { title: 'Newer' });
    updateNote(scope, note.id, { title: 'Newest' });
    await save;
    await scope.jobs.shutdown();

    expect(await readNoteFile(notesFilePath(workspacePath, note.id))).toMatchObject({
      title: 'Newest',
      content: 'body 2',
    });
  });

  it('updates the title', async () => {
    const note = await createNote(scope, { title: 'Old title' });
    const updated = updateNote(scope, note.id, { title: 'New title' });
    expect(updated.title).toBe('New title');
  });

  it('updates the projectId', async () => {
    const note = await createNote(scope, { title: 'Note' });
    const updated = updateNote(scope, note.id, { projectId: FAKE_PROJECT_ID });
    expect(updated.projectId).toBe(FAKE_PROJECT_ID);
  });

  it('clears the projectId when explicitly set to null', async () => {
    const note = await createNote(scope, { title: 'Note', projectId: FAKE_PROJECT_ID });
    const updated = updateNote(scope, note.id, { projectId: null });
    expect(updated.projectId).toBeNull();
  });

  it('persists fields that were not passed', async () => {
    const note = await createNote(scope, { title: 'Original', projectId: FAKE_PROJECT_ID });
    const updated = updateNote(scope, note.id, { title: 'Changed' });
    expect(updated.projectId).toBe(FAKE_PROJECT_ID);
  });

  it('sets linkedEventId', async () => {
    const note = await createNote(scope, { title: 'Note' });
    const updated = updateNote(scope, note.id, { linkedEventId: FAKE_EVENT_ID });
    expect(updated.linkedEventId).toBe(FAKE_EVENT_ID);
  });

  it('sets linkedTaskId', async () => {
    const note = await createNote(scope, { title: 'Note' });
    const updated = updateNote(scope, note.id, { linkedTaskId: FAKE_TASK_ID });
    expect(updated.linkedTaskId).toBe(FAKE_TASK_ID);
  });

  it('does not clear an existing link when updating an unrelated field', async () => {
    const note = await createNote(scope, { title: 'Note', linkedEventId: FAKE_EVENT_ID });
    const updated = updateNote(scope, note.id, { title: 'Renamed' });
    expect(updated.linkedEventId).toBe(FAKE_EVENT_ID);
  });

  it('clears an existing link when explicitly set to null', async () => {
    const note = await createNote(scope, { title: 'Note', linkedEventId: FAKE_EVENT_ID });
    const updated = updateNote(scope, note.id, { linkedEventId: null });
    expect(updated.linkedEventId).toBeNull();
  });

  it('throws if both linkedEventId and linkedTaskId are provided', async () => {
    const note = await createNote(scope, { title: 'Note' });
    expect(() =>
      updateNote(scope, note.id, {
        linkedEventId: FAKE_EVENT_ID,
        linkedTaskId: FAKE_TASK_ID,
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message: expect.stringMatching(/cannot be linked to both/i),
      }),
    );
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => updateNote(scope, generateId('note'), { title: 'Ghost' })).toThrow(NotFoundError);
  });
});

describe('notes — a note whose file is gone', () => {
  it('reads as a malformed note file, not a raw file system error', async () => {
    const note = await createNote(scope, { title: 'Note', content: 'body' });
    await fs.rm(notesFilePath(workspacePath, note.id));

    await expect(readNoteContent(scope, note.id)).rejects.toThrow(MalformedNoteFileError);
  });
});

describe('notes — updateNoteContent', () => {
  it('writes the new content to the backing file', async () => {
    const note = await createNote(scope, { title: 'Note' });
    await updateNoteContent(scope, note.id, 'Hello world');

    const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
    expect(fileData.content).toBe('Hello world');
  });

  it('preserves the title in the backing file', async () => {
    const note = await createNote(scope, { title: 'Keep me' });
    await updateNoteContent(scope, note.id, 'New content');

    const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
    expect(fileData.title).toBe('Keep me');
  });

  it('stores a hash of the content with each write of it, and with no other write', async () => {
    const hashOf = (id: NoteId) =>
      db
        .select({ hash: notesTable.contentHash })
        .from(notesTable)
        .where(eq(notesTable.id, id))
        .get()!.hash;
    const note = await createNote(scope, { title: 'Minutes', content: 'first' });
    expect(hashOf(note.id)).toBe(hashNoteContent('first'));

    updateNote(scope, note.id, { title: 'Agenda' });
    archive.archiveNote(note.id);
    archive.restoreNote(note.id);
    expect(hashOf(note.id)).toBe(hashNoteContent('first'));

    await updateNoteContent(scope, note.id, 'second');
    expect(hashOf(note.id)).toBe(hashNoteContent('second'));
    expect(hashNoteContent('second')).not.toBe(hashNoteContent('first'));
  });

  it('derives a plain-text preview from markdown content', async () => {
    const note = await createNote(scope, { title: 'Note' });
    const updated = await updateNoteContent(scope, note.id, '# Heading\n\nSome **bold** text');
    expect(updated.preview).toBe('Heading\n\nSome bold text');
  });

  it('truncates the preview to 200 characters', async () => {
    const note = await createNote(scope, { title: 'Note' });
    const longContent = 'a'.repeat(300);
    const updated = await updateNoteContent(scope, note.id, longContent);
    expect(updated.preview).toHaveLength(200);
  });

  it('sets preview to null for empty content', async () => {
    const note = await createNote(scope, { title: 'Note' });
    const updated = await updateNoteContent(scope, note.id, '');
    expect(updated.preview).toBeNull();
  });

  it('sets preview to null for whitespace-only content', async () => {
    const note = await createNote(scope, { title: 'Note' });
    const updated = await updateNoteContent(scope, note.id, '   \n  ');
    expect(updated.preview).toBeNull();
  });

  it('does not change projectId or links', async () => {
    const note = await createNote(scope, {
      title: 'Note',
      projectId: FAKE_PROJECT_ID,
      linkedEventId: FAKE_EVENT_ID,
    });
    const updated = await updateNoteContent(scope, note.id, 'New content');
    expect(updated.projectId).toBe(FAKE_PROJECT_ID);
    expect(updated.linkedEventId).toBe(FAKE_EVENT_ID);
  });

  it('throws NotFoundError for an unknown id', async () => {
    await expect(updateNoteContent(scope, generateId('note'), 'content')).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('throws NotFoundError when the row is deleted while saving', async () => {
    const note = await createNote(scope, { title: 'Note' });
    // the check before the save finds the row; it is gone by the time the save writes it
    const save = updateNoteContent(scope, note.id, 'content');
    db.delete(notesTable).where(eq(notesTable.id, note.id)).run();

    await expect(save).rejects.toBeInstanceOf(NotFoundError);
  });

  describe('concurrent saves to one note', () => {
    const N = 20;
    const contents = Array.from({ length: N }, (_, i) => `# Save ${i}\n\nbody **${i}**`);

    it('all resolve, each with the preview of its own content', async () => {
      const note = await createNote(scope, { title: 'Note' });
      const results = await Promise.all(contents.map((c) => updateNoteContent(scope, note.id, c)));
      expect(results.map((r) => r.preview)).toEqual(
        contents.map((_, i) => `Save ${i}\n\nbody ${i}`),
      );
    });

    it('leave the file, the preview and the last change all from the last save', async () => {
      const note = await createNote(scope, { title: 'Note' });
      const changes: NoteChange[] = [];
      scope.changes.add((change) => {
        if (change.area === 'note') changes.push(change);
      });

      await Promise.all(contents.map((c) => updateNoteContent(scope, note.id, c)));

      const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
      expect(fileData.content).toBe(contents[N - 1]);
      expect(getNote(scope.db, note.id).preview).toBe(`Save ${N - 1}\n\nbody ${N - 1}`);
      // one change per save, in call order, each carrying the row it wrote
      expect(changes.map((c) => c.type)).toEqual(contents.map(() => 'updated'));
      expect(changes.map((c) => c.type !== 'deleted' && c.note.preview)).toEqual(
        contents.map((_, i) => `Save ${i}\n\nbody ${i}`),
      );
      expect(await fs.readdir(path.join(workspacePath, 'notes'))).toEqual([`${note.id}.md`]);
    });

    it('keep going after one of them fails', async () => {
      const note = await createNote(scope, { title: 'Note' });
      // the first save's file write fails
      const writeFile = vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(new Error('boom'));

      const results = await Promise.allSettled([
        updateNoteContent(scope, note.id, 'first'),
        updateNoteContent(scope, note.id, 'second'),
      ]);

      writeFile.mockRestore();
      expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled']);
      const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
      expect(fileData.content).toBe('second');
    });
  });
});

describe('ArchiveService — archiveNote', () => {
  it('sets archivedAt to a recent timestamp', async () => {
    const note = await createNote(scope, { title: 'To archive' });
    const before = new Date();
    const archived = archive.archiveNote(note.id);
    const after = new Date();
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.archivedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(archived.archivedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('returns the updated note row', async () => {
    const note = await createNote(scope, { title: 'Archivable' });
    const result = archive.archiveNote(note.id);
    expect(result.id).toBe(note.id);
    expect(result.title).toBe('Archivable');
  });

  it('archived note is no longer returned by getNote', async () => {
    const note = await createNote(scope, { title: 'Gone' });
    archive.archiveNote(note.id);
    expect(() => getNote(scope.db, note.id)).toThrow(NotFoundError);
  });

  it('archived note is excluded from listNotes', async () => {
    const note = await createNote(scope, { title: 'Gone', projectId: FAKE_PROJECT_ID });
    archive.archiveNote(note.id);
    const result = listNotes(scope.db, { projectId: FAKE_PROJECT_ID }).items;
    expect(result.map((n) => n.id)).not.toContain(note.id);
  });

  it('leaves the note file on disk untouched', async () => {
    const note = await createNote(scope, { title: 'Still on disk' });
    archive.archiveNote(note.id);
    expect(await fileExists(notesFilePath(workspacePath, note.id))).toBe(true);
  });

  it('throws NotFoundError for an unknown note id', async () => {
    expect(() => archive.archiveNote(generateId('note'))).toThrow(NotFoundError);
  });

  it('throws AlreadyArchivedError when the note is already archived', async () => {
    const note = await createNote(scope, { title: 'Archive me once' });
    archive.archiveNote(note.id);
    expect(() => archive.archiveNote(note.id)).toThrow(AlreadyArchivedError);
  });
});

describe('ArchiveService — restoreNote', () => {
  it('clears archivedAt on the note', async () => {
    const note = await createNote(scope, { title: 'Restore me' });
    archive.archiveNote(note.id);
    const restored = archive.restoreNote(note.id);
    expect(restored.archivedAt).toBeNull();
  });

  it('returns the updated note row', async () => {
    const note = await createNote(scope, { title: 'Restore me' });
    archive.archiveNote(note.id);
    const result = archive.restoreNote(note.id);
    expect(result.id).toBe(note.id);
    expect(result.title).toBe('Restore me');
  });

  it('restored note is visible via getNote', async () => {
    const note = await createNote(scope, { title: 'Restored' });
    archive.archiveNote(note.id);
    archive.restoreNote(note.id);
    const found = getNote(scope.db, note.id);
    expect(found.id).toBe(note.id);
  });

  it('restored note appears in listNotes', async () => {
    const note = await createNote(scope, { title: 'Restored', projectId: FAKE_PROJECT_ID });
    archive.archiveNote(note.id);
    archive.restoreNote(note.id);
    const result = listNotes(scope.db, { projectId: FAKE_PROJECT_ID }).items;
    expect(result.map((n) => n.id)).toContain(note.id);
  });

  it('throws NotFoundError for an unknown note id', async () => {
    expect(() => archive.restoreNote(generateId('note'))).toThrow(NotFoundError);
  });

  it('throws NotArchivedError when the note is not archived', async () => {
    const note = await createNote(scope, { title: 'Never archived' });
    expect(() => archive.restoreNote(note.id)).toThrow(NotArchivedError);
  });
});

describe('notes — cursor pagination', () => {
  async function seed(titles: string[]) {
    const created = [];
    for (const title of titles) created.push(await createNote(scope, { title }));
    return created;
  }

  async function collect(sort: Parameters<typeof listNotes>[2], limit: number) {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = listNotes(scope.db, {}, sort, { limit, cursor });
      expect(page.items.length).toBeLessThanOrEqual(limit);
      ids.push(...page.items.map((n) => n.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return ids;
  }

  it('returns a null nextCursor when everything fits', async () => {
    await seed(['a', 'b']);
    const page = listNotes(scope.db);
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeNull();
  });

  it('paginated order matches unpaginated order for every sort and direction (incl. duplicate titles)', async () => {
    await seed(['b', 'a', 'b', 'c', 'a', 'b', 'd']);
    for (const sortBy of ['title', 'createdAt', 'updatedAt'] as const) {
      for (const direction of ['asc', 'desc'] as const) {
        const full = listNotes(scope.db, {}, { sortBy, direction }, { limit: 200 }).items;
        expect(await collect({ sortBy, direction }, 2)).toEqual(full.map((n) => n.id));
      }
    }
  });

  it('respects filters across pages', async () => {
    for (let i = 0; i < 4; i++) {
      await createNote(scope, { title: `in${i}`, projectId: FAKE_PROJECT_ID });
    }
    await createNote(scope, { title: 'out' });
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = listNotes(scope.db, { projectId: FAKE_PROJECT_ID }, undefined, {
        limit: 3,
        cursor,
      });
      ids.push(...page.items.map((n) => n.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(ids).toHaveLength(4);
  });

  it('rejects invalid limit, garbage cursor and mismatched-sort cursor', async () => {
    await seed(['a', 'b', 'c']);
    expect(() => listNotes(scope.db, {}, undefined, { limit: -1 })).toThrow(RangeError);
    expect(() => listNotes(scope.db, {}, undefined, { cursor: '!!' })).toThrow(InvalidCursorError);
    const page = listNotes(scope.db, {}, { sortBy: 'title' }, { limit: 1 });
    expect(() =>
      listNotes(scope.db, {}, { sortBy: 'createdAt' }, { cursor: page.nextCursor! }),
    ).toThrow(InvalidCursorError);
  });
});

describe('notes — indexes', () => {
  it('writes nothing when a new note cannot be indexed', async () => {
    db.run(sql`DROP TABLE search_index`);

    await expect(createNote(scope, { title: 'Note', content: 'body' })).rejects.toThrow();

    expect(listNotes(db).items).toEqual([]);
    expect(await fs.readdir(path.join(workspacePath, 'notes'))).toEqual([]);
  });
});

describe('notes — changes', () => {
  it('sends every write once its file and row are written', async () => {
    const changes: NoteChange[] = [];
    const contentWhenSent: string[] = [];
    scope.changes.add((change) => {
      if (change.area !== 'note') return;
      changes.push(change);
      // the file is written before the change is sent; read synchronously at send time
      if (change.type === 'deleted') return;
      contentWhenSent.push(
        fsSync.readFileSync(notesFilePath(workspacePath, change.note.id), 'utf8'),
      );
    });

    const note = await createNote(scope, { title: 'Note' });
    updateNote(scope, note.id, { title: 'Renamed' });
    await updateNoteContent(scope, note.id, 'Some **content**');

    expect(changes.map((c) => [c.type, c.type !== 'deleted' && c.note.id])).toEqual([
      ['created', note.id],
      ['updated', note.id],
      ['updated', note.id],
    ]);
    // each carries the row as it wrote it
    expect(changes[0]).toMatchObject({ note: { title: 'Note', preview: null } });
    expect(changes[1]).toMatchObject({ note: { title: 'Renamed', preview: null } });
    expect(changes[2]).toMatchObject({ note: { title: 'Renamed', preview: 'Some content' } });
    expect(contentWhenSent[2]).toContain('Some **content**');
  });

  it('sends nothing for a write that changed no row', async () => {
    const listener = vi.fn();
    scope.changes.add(listener);

    expect(() => updateNote(scope, generateId('note'), { title: 'Missing' })).toThrow(
      NotFoundError,
    );

    expect(listener).not.toHaveBeenCalled();
  });
});
