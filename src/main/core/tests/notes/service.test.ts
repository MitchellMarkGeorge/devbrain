import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateId, NoteId, ProjectId, EventId, TaskId } from '@common/ids';
import { NoteChange, NoteService } from '../../notes/service';
import { ArchiveService } from '../../archive/service';
import { ProjectService } from '../../projects/service';
import { EventService } from '../../events/service';
import { TaskService } from '../../tasks/service';
import { type Note, ProjectStatus, TaskStatus } from '@common/types';
import { AlreadyArchivedError, NotArchivedError, NotFoundError } from '../../shared/errors';
import { fileExists } from '../../local/utils';
import { MalformedNoteFileError, NoteFileMissingError, readNoteFile } from '../../local/notes';
import { notes as notesTable } from '@main/db/schema/notes';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { projects as projectsTable } from '@main/db/schema/projects';
import { createDb } from '../utils';
import { fileRecordOf } from './file-record';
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
let notesService: NoteService;
let archive: ArchiveService;

beforeEach(async () => {
  db = createDb();
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-notes-service-'));
  notesService = new NoteService(db, workspacePath);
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

describe('NoteService — createNote', () => {
  it('creates a note row and a backing file with matching id and title', async () => {
    const note = await notesService.createNote({ title: 'My note' });

    expect(note.id).toBeTruthy();
    expect(note.title).toBe('My note');

    const filePath = notesFilePath(workspacePath, note.id);
    expect(await fileExists(filePath)).toBe(true);

    const fileData = await readNoteFile(filePath);
    expect(fileData.id).toBe(note.id);
    expect(fileData.title).toBe('My note');
  });

  it('defaults title to an empty string when not provided', async () => {
    const note = await notesService.createNote({});
    expect(note.title).toBe('');
  });

  it('creates the backing file with empty content', async () => {
    const note = await notesService.createNote({ title: 'Empty' });
    const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
    expect(fileData.content).toBe('');
  });

  it('stores the provided projectId', async () => {
    const note = await notesService.createNote({ projectId: FAKE_PROJECT_ID });
    expect(note.projectId).toBe(FAKE_PROJECT_ID);
  });

  it('defaults projectId to null when not provided', async () => {
    const note = await notesService.createNote({});
    expect(note.projectId).toBeNull();
  });

  it('stores a provided linkedEventId', async () => {
    const note = await notesService.createNote({ linkedEventId: FAKE_EVENT_ID });
    expect(note.linkedEventId).toBe(FAKE_EVENT_ID);
    expect(note.linkedTaskId).toBeNull();
  });

  it('stores a provided linkedTaskId', async () => {
    const note = await notesService.createNote({ linkedTaskId: FAKE_TASK_ID });
    expect(note.linkedTaskId).toBe(FAKE_TASK_ID);
    expect(note.linkedEventId).toBeNull();
  });

  it('throws if both linkedEventId and linkedTaskId are provided, without creating a file', async () => {
    const eventId = generateId('event');
    const taskId = generateId('task');

    await expect(
      notesService.createNote({ linkedEventId: eventId, linkedTaskId: taskId }),
    ).rejects.toMatchObject({
      code: 'invalid_input',
      message: expect.stringMatching(/cannot be linked to both/i),
    });

    // the notes directory should never have been created
    const notesDir = path.join(workspacePath, 'notes');
    await expect(fs.readdir(notesDir)).rejects.toThrow();
  });

  it('cleans up the file it wrote if the DB insert fails', async () => {
    // linkedTaskId is unique, so a second note pointed at the same task
    // will fail at the DB layer after its file has already been written
    const taskId = FAKE_TASK_ID;
    await notesService.createNote({ linkedTaskId: taskId });

    await expect(notesService.createNote({ linkedTaskId: taskId })).rejects.toThrow();

    const notesDir = path.join(workspacePath, 'notes');
    const entries = await fs.readdir(notesDir);
    expect(entries).toHaveLength(1);
  });
});

describe('NoteService — getById', () => {
  it('returns the note for a valid id', async () => {
    const created = await notesService.createNote({ title: 'Find me' });
    const found = notesService.getById(created.id);
    expect(found.id).toBe(created.id);
    expect(found.title).toBe('Find me');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => notesService.getById(generateId('note'))).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an archived note', async () => {
    const note = await notesService.createNote({ title: 'Will be archived' });
    archive.archiveNote(note.id);
    expect(() => notesService.getById(note.id)).toThrow(NotFoundError);
  });

  it('returns the note with its list details: its project, whatever its status', async () => {
    const projects = new ProjectService(db, new TaskService(db));
    projects.updateStatus(FAKE_PROJECT_ID, ProjectStatus.COMPLETED);
    const note = await notesService.createNote({ title: 'Plan', projectId: FAKE_PROJECT_ID });

    expect(notesService.getById(note.id)).toMatchObject({
      id: note.id,
      project: { id: FAKE_PROJECT_ID, title: 'Fake Project' },
      link: null,
    });
    archive.archiveNote(note.id);
    expect(() => notesService.getById(note.id)).toThrow(NotFoundError);
  });
});

describe('NoteService — filePathOf', () => {
  it("returns the path of an active note's file, and refuses an archived or unknown note", async () => {
    const note = await notesService.createNote({ title: 'Plan' });
    expect(notesService.filePathOf(note.id)).toBe(notesFilePath(workspacePath, note.id));
    expect(fsSync.existsSync(notesService.filePathOf(note.id))).toBe(true);

    archive.archiveNote(note.id);
    expect(() => notesService.filePathOf(note.id)).toThrow(NotFoundError);
    expect(() => notesService.filePathOf(generateId('note'))).toThrow(NotFoundError);
  });
});

describe('NoteService — getByIds', () => {
  it('returns all notes matching the provided ids', async () => {
    const a = await notesService.createNote({ title: 'A' });
    const b = await notesService.createNote({ title: 'B' });
    await notesService.createNote({ title: 'C' }); // not requested
    const result = notesService.getByIds([a.id, b.id]);
    expect(result).toHaveLength(2);
    const ids = result.map((n) => n.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
  });

  it('returns an empty array when none of the ids match', async () => {
    const result = notesService.getByIds([generateId('note'), generateId('note')]);
    expect(result).toHaveLength(0);
  });

  it('excludes archived notes even when their id is requested', async () => {
    const note = await notesService.createNote({ title: 'Archived' });
    archive.archiveNote(note.id);
    const result = notesService.getByIds([note.id]);
    expect(result).toHaveLength(0);
  });
});

describe('NoteService — listNotes', () => {
  it('returns all non-archived notes by default', async () => {
    const a = await notesService.createNote({ title: 'A' });
    const b = await notesService.createNote({ title: 'B' });
    const archived = await notesService.createNote({ title: 'Archived' });
    archive.archiveNote(archived.id);

    const result = notesService.listNotes().items;
    const ids = result.map((n) => n.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
    expect(ids).not.toContain(archived.id);
  });

  it('filter.projectId returns only notes in that project', async () => {
    const inProject = await notesService.createNote({
      title: 'In project',
      projectId: FAKE_PROJECT_ID,
    });
    await notesService.createNote({ title: 'No project' });
    const result = notesService.listNotes({ projectId: FAKE_PROJECT_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(inProject.id);
  });

  it('filter.projectId: null returns only notes without a project', async () => {
    await notesService.createNote({ title: 'In project', projectId: FAKE_PROJECT_ID });
    const noProject = await notesService.createNote({ title: 'No project' });
    const result = notesService.listNotes({ projectId: null }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(noProject.id);
  });

  it('filter.linkedEventId returns only notes linked to that event', async () => {
    const linked = await notesService.createNote({
      title: 'Linked',
      linkedEventId: FAKE_EVENT_ID,
    });
    await notesService.createNote({ title: 'Unlinked' });
    const result = notesService.listNotes({ linkedEventId: FAKE_EVENT_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(linked.id);
  });

  it('filter.linkedEventId: null returns only notes without a linked event', async () => {
    await notesService.createNote({ title: 'Linked', linkedEventId: FAKE_EVENT_ID });
    const unlinked = await notesService.createNote({ title: 'Unlinked' });
    const result = notesService.listNotes({ linkedEventId: null }).items;
    expect(result.map((n) => n.id)).toContain(unlinked.id);
  });

  it('filter.linkedTaskId returns only notes linked to that task', async () => {
    const linked = await notesService.createNote({ title: 'Linked', linkedTaskId: FAKE_TASK_ID });
    await notesService.createNote({ title: 'Unlinked' });
    const result = notesService.listNotes({ linkedTaskId: FAKE_TASK_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(linked.id);
  });

  it('filter.linkedTo returns only the notes linked to an event, or to a task', async () => {
    const event = await notesService.createNote({ title: 'Event', linkedEventId: FAKE_EVENT_ID });
    const task = await notesService.createNote({ title: 'Task', linkedTaskId: FAKE_TASK_ID });
    await notesService.createNote({ title: 'Unlinked' });
    expect(notesService.listNotes({ linkedTo: 'event' }).items.map((n) => n.id)).toEqual([
      event.id,
    ]);
    expect(notesService.listNotes({ linkedTo: 'task' }).items.map((n) => n.id)).toEqual([task.id]);
  });

  it('filter.linkedTo takes "none" and a list: the notes that are any of them', async () => {
    const event = await notesService.createNote({ title: 'Event', linkedEventId: FAKE_EVENT_ID });
    const task = await notesService.createNote({ title: 'Task', linkedTaskId: FAKE_TASK_ID });
    const unlinked = await notesService.createNote({ title: 'Unlinked' });
    const idsFor = (linkedTo: ('event' | 'task' | 'none')[] | 'none') =>
      notesService
        .listNotes({ linkedTo })
        .items.map((n) => n.id)
        .sort();
    expect(idsFor('none')).toEqual([unlinked.id]);
    expect(idsFor(['event', 'task'])).toEqual([event.id, task.id].sort());
    expect(idsFor(['task', 'none'])).toEqual([task.id, unlinked.id].sort());
    expect(idsFor(['event', 'task', 'none'])).toEqual([event.id, task.id, unlinked.id].sort());
    expect(idsFor([])).toEqual([]);
  });

  it('filter.editedFrom and editedBefore bound when the note was last edited', async () => {
    const old = await notesService.createNote({ title: 'Old' });
    const recent = await notesService.createNote({ title: 'Recent' });
    const cut = new Date(2026, 0, 10);
    db.update(notesTable)
      .set({ updatedAt: new Date(2026, 0, 9, 23, 59) })
      .where(eq(notesTable.id, old.id))
      .run();
    // the bound itself is from, not before
    db.update(notesTable).set({ updatedAt: cut }).where(eq(notesTable.id, recent.id)).run();
    const ids = (filter: Parameters<NoteService['listNotes']>[0]) =>
      notesService.listNotes(filter).items.map((n) => n.id);
    expect(ids({ editedFrom: cut })).toEqual([recent.id]);
    expect(ids({ editedBefore: cut })).toEqual([old.id]);
    expect(ids({ editedFrom: new Date(2026, 0, 9), editedBefore: cut })).toEqual([old.id]);
  });

  it('filter.hasTasks is the notes tasks were made from, one in the trash not counting', async () => {
    const taskService = new TaskService(db);
    const made = await notesService.createNote({ title: 'Made into a task' });
    const trashed = await notesService.createNote({ title: 'Its task is in the trash' });
    const plain = await notesService.createNote({ title: 'Plain' });
    taskService.createTask({ title: 'From the note', linkedNoteId: made.id });
    const gone = taskService.createTask({ title: 'Trashed', linkedNoteId: trashed.id });
    archive.archiveTask(gone.id);
    const ids = (hasTasks: boolean) =>
      notesService
        .listNotes({ hasTasks })
        .items.map((n) => n.id)
        .sort();
    expect(ids(true)).toEqual([made.id]);
    expect(ids(false)).toEqual([trashed.id, plain.id].sort());
  });

  it('filter.projectId takes a list, null among them being the notes in no project', async () => {
    const inProject = await notesService.createNote({ title: 'In', projectId: FAKE_PROJECT_ID });
    const noProject = await notesService.createNote({ title: 'None' });
    const idsFor = (projectId: (ProjectId | null)[]) =>
      notesService
        .listNotes({ projectId })
        .items.map((n) => n.id)
        .sort();
    expect(idsFor([FAKE_PROJECT_ID])).toEqual([inProject.id]);
    expect(idsFor([FAKE_PROJECT_ID, null])).toEqual([inProject.id, noProject.id].sort());
    expect(idsFor([null])).toEqual([noProject.id]);
  });

  it('filter.linkedTaskId: null returns only notes without a linked task', async () => {
    await notesService.createNote({ title: 'Linked', linkedTaskId: FAKE_TASK_ID });
    const unlinked = await notesService.createNote({ title: 'Unlinked' });
    const result = notesService.listNotes({ linkedTaskId: null }).items;
    expect(result.map((n) => n.id)).toContain(unlinked.id);
  });

  it('defaults to sorting by updatedAt descending', async () => {
    const a = await notesService.createNote({ title: 'A' });
    const b = await notesService.createNote({ title: 'B' });
    // inserts take updatedAt from SQLite's unixepoch() (whole seconds) and updates from new Date()
    // (ms), so an update landing on the same second's .000 ties with B; move the clock ahead to break it
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 });
    try {
      await notesService.updateNote(a.id, { title: 'A updated' });
    } finally {
      vi.useRealTimers();
    }
    const result = notesService.listNotes().items;
    const ids = result.map((n) => n.id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
  });

  it('sort=created orders by createdAt descending', async () => {
    const first = await notesService.createNote({ title: 'First' });
    const second = await notesService.createNote({ title: 'Second' });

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

    const result = notesService.listNotes({}, { sortBy: 'createdAt' }).items;
    expect(result[0].id).toBe(second.id);
    expect(result[result.length - 1].id).toBe(first.id);
  });

  it('sort=title orders alphabetically ascending when direction=asc', async () => {
    await notesService.createNote({ title: 'Banana' });
    await notesService.createNote({ title: 'Apple' });
    await notesService.createNote({ title: 'Cherry' });
    const result = notesService.listNotes({}, { sortBy: 'title', direction: 'asc' }).items;
    expect(result.map((n) => n.title)).toEqual(['Apple', 'Banana', 'Cherry']);
  });

  it('direction defaults to desc for sort=title', async () => {
    await notesService.createNote({ title: 'Banana' });
    await notesService.createNote({ title: 'Apple' });
    const result = notesService.listNotes({}, { sortBy: 'title' }).items;
    expect(result[0].title).toBe('Banana');
  });

  it('excludes archived notes regardless of filter', async () => {
    const note = await notesService.createNote({
      title: 'Will archive',
      projectId: FAKE_PROJECT_ID,
    });
    archive.archiveNote(note.id);
    const result = notesService.listNotes({ projectId: FAKE_PROJECT_ID }).items;
    expect(result.map((n) => n.id)).not.toContain(note.id);
  });

  it('combines filter and sort correctly', async () => {
    const b = await notesService.createNote({ title: 'B', projectId: FAKE_PROJECT_ID });
    const a = await notesService.createNote({ title: 'A', projectId: FAKE_PROJECT_ID });
    await notesService.createNote({ title: 'Other project', projectId: FAKE_OTHER_PROJECT_ID });

    const result = notesService.listNotes(
      { projectId: FAKE_PROJECT_ID },
      { sortBy: 'title', direction: 'asc' },
    ).items;
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(a.id);
    expect(result[1].id).toBe(b.id);
  });
});

describe('NoteService — list row details', () => {
  it('gives a note its project and its linked task', async () => {
    const note = await notesService.createNote({
      title: 'Linked',
      projectId: FAKE_PROJECT_ID,
      linkedTaskId: FAKE_TASK_ID,
    });

    const [item] = notesService.listNotes().items.filter((n) => n.id === note.id);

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
    const note = await notesService.createNote({ title: 'Minutes', linkedEventId: event.id });

    const [item] = notesService.listNotes().items.filter((n) => n.id === note.id);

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
    const note = await notesService.createNote({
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

    const [item] = notesService.listNotes().items.filter((n) => n.id === note.id);

    expect(item.link).toBeNull();
    expect(item.project).toBeNull();
  });
});

describe('NoteService — updateNote', () => {
  it('updates the title', async () => {
    const note = await notesService.createNote({ title: 'Old title' });
    const updated = await notesService.updateNote(note.id, { title: 'New title' });
    expect(updated.title).toBe('New title');
  });

  it('updates the projectId', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    const updated = await notesService.updateNote(note.id, { projectId: FAKE_PROJECT_ID });
    expect(updated.projectId).toBe(FAKE_PROJECT_ID);
  });

  it('clears the projectId when explicitly set to null', async () => {
    const note = await notesService.createNote({ title: 'Note', projectId: FAKE_PROJECT_ID });
    const updated = await notesService.updateNote(note.id, { projectId: null });
    expect(updated.projectId).toBeNull();
  });

  it('persists fields that were not passed', async () => {
    const note = await notesService.createNote({ title: 'Original', projectId: FAKE_PROJECT_ID });
    const updated = await notesService.updateNote(note.id, { title: 'Changed' });
    expect(updated.projectId).toBe(FAKE_PROJECT_ID);
  });

  it('sets linkedEventId', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    const updated = await notesService.updateNote(note.id, { linkedEventId: FAKE_EVENT_ID });
    expect(updated.linkedEventId).toBe(FAKE_EVENT_ID);
  });

  it('sets linkedTaskId', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    const updated = await notesService.updateNote(note.id, { linkedTaskId: FAKE_TASK_ID });
    expect(updated.linkedTaskId).toBe(FAKE_TASK_ID);
  });

  it('does not clear an existing link when updating an unrelated field', async () => {
    const note = await notesService.createNote({ title: 'Note', linkedEventId: FAKE_EVENT_ID });
    const updated = await notesService.updateNote(note.id, { title: 'Renamed' });
    expect(updated.linkedEventId).toBe(FAKE_EVENT_ID);
  });

  it('clears an existing link when explicitly set to null', async () => {
    const note = await notesService.createNote({ title: 'Note', linkedEventId: FAKE_EVENT_ID });
    const updated = await notesService.updateNote(note.id, { linkedEventId: null });
    expect(updated.linkedEventId).toBeNull();
  });

  it('throws if both linkedEventId and linkedTaskId are provided', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    await expect(
      notesService.updateNote(note.id, {
        linkedEventId: FAKE_EVENT_ID,
        linkedTaskId: FAKE_TASK_ID,
      }),
    ).rejects.toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message: expect.stringMatching(/cannot be linked to both/i),
      }),
    );
  });

  it('throws NotFoundError for an unknown id', async () => {
    await expect(notesService.updateNote(generateId('note'), { title: 'Ghost' })).rejects.toThrow(
      NotFoundError,
    );
  });
});

describe('NoteService — updateNoteContent', () => {
  it('writes the new content to the backing file', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    await notesService.updateNoteContent(note.id, 'Hello world');

    const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
    expect(fileData.content).toBe('Hello world');
  });

  it('preserves the title in the backing file', async () => {
    const note = await notesService.createNote({ title: 'Keep me' });
    await notesService.updateNoteContent(note.id, 'New content');

    const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
    expect(fileData.title).toBe('Keep me');
  });

  it('derives a plain-text preview from markdown content', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    const updated = await notesService.updateNoteContent(
      note.id,
      '# Heading\n\nSome **bold** text',
    );
    expect(updated.preview).toBe('Heading\n\nSome bold text');
  });

  it('truncates the preview to 200 characters', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    const longContent = 'a'.repeat(300);
    const updated = await notesService.updateNoteContent(note.id, longContent);
    expect(updated.preview).toHaveLength(200);
  });

  it('sets preview to null for empty content', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    const updated = await notesService.updateNoteContent(note.id, '');
    expect(updated.preview).toBeNull();
  });

  it('sets preview to null for whitespace-only content', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    const updated = await notesService.updateNoteContent(note.id, '   \n  ');
    expect(updated.preview).toBeNull();
  });

  it('does not change projectId or links', async () => {
    const note = await notesService.createNote({
      title: 'Note',
      projectId: FAKE_PROJECT_ID,
      linkedEventId: FAKE_EVENT_ID,
    });
    const updated = await notesService.updateNoteContent(note.id, 'New content');
    expect(updated.projectId).toBe(FAKE_PROJECT_ID);
    expect(updated.linkedEventId).toBe(FAKE_EVENT_ID);
  });

  it('throws NotFoundError for an unknown id', async () => {
    await expect(
      notesService.updateNoteContent(generateId('note'), 'content'),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('throws NotFoundError when the row is deleted while saving', async () => {
    const note = await notesService.createNote({ title: 'Note' });
    // the check before the save finds the row; it is gone by the time the save writes it
    vi.spyOn(notesService as unknown as { findNote: () => Note }, 'findNote').mockReturnValueOnce(
      note,
    );
    db.delete(notesTable).where(eq(notesTable.id, note.id)).run();

    await expect(notesService.updateNoteContent(note.id, 'content')).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  describe('concurrent saves to one note', () => {
    const N = 20;
    const contents = Array.from({ length: N }, (_, i) => `# Save ${i}\n\nbody **${i}**`);

    it('all resolve, each with the preview of its own content', async () => {
      const note = await notesService.createNote({ title: 'Note' });
      const results = await Promise.all(
        contents.map((c) => notesService.updateNoteContent(note.id, c)),
      );
      expect(results.map((r) => r.preview)).toEqual(
        contents.map((_, i) => `Save ${i}\n\nbody ${i}`),
      );
    });

    it('leave the file, the preview and the last change all from the last save', async () => {
      const note = await notesService.createNote({ title: 'Note' });
      const changes: NoteChange[] = [];
      notesService.onChange((change) => changes.push(change));

      await Promise.all(contents.map((c) => notesService.updateNoteContent(note.id, c)));

      const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
      expect(fileData.content).toBe(contents[N - 1]);
      expect(notesService.getById(note.id).preview).toBe(`Save ${N - 1}\n\nbody ${N - 1}`);
      // one change per save, in call order, each carrying the row it wrote
      expect(changes.map((c) => c.type === 'updated' && c.content)).toEqual(contents);
      expect(changes.map((c) => c.type !== 'deleted' && c.note.preview)).toEqual(
        contents.map((_, i) => `Save ${i}\n\nbody ${i}`),
      );
      expect(await fs.readdir(path.join(workspacePath, 'notes'))).toEqual([`${note.id}.md`]);
    });

    it('keep going after one of them fails', async () => {
      const note = await notesService.createNote({ title: 'Note' });
      // the first save's check before its write fails
      const findNote = vi.spyOn(notesService as unknown as { findNote: () => Note }, 'findNote');
      findNote.mockImplementationOnce(() => {
        throw new Error('boom');
      });

      const results = await Promise.allSettled([
        notesService.updateNoteContent(note.id, 'first'),
        notesService.updateNoteContent(note.id, 'second'),
      ]);

      expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled']);
      const fileData = await readNoteFile(notesFilePath(workspacePath, note.id));
      expect(fileData.content).toBe('second');
    });
  });
});

describe('NoteService — the file follows the row', () => {
  it('writes a new title into the file, keeping its body', async () => {
    const note = await notesService.createNote({ title: 'Old', content: 'Body' });

    await notesService.updateNote(note.id, { title: 'New' });

    expect(await readNoteFile(notesFilePath(workspacePath, note.id))).toEqual({
      id: note.id,
      title: 'New',
      content: 'Body',
    });
  });

  it('leaves the file alone when the title is not changed', async () => {
    const note = await notesService.createNote({ title: 'Note', content: 'Body' });
    const filePath = notesFilePath(workspacePath, note.id);
    const before = await fs.stat(filePath);

    await notesService.updateNote(note.id, { projectId: FAKE_PROJECT_ID });

    expect((await fs.stat(filePath)).mtimeMs).toBe(before.mtimeMs);
  });

  it('writes a rename queued behind a save after it, keeping the save’s body', async () => {
    const note = await notesService.createNote({ title: 'Old', content: 'First' });

    await Promise.all([
      notesService.updateNoteContent(note.id, 'Saved body'),
      notesService.updateNote(note.id, { title: 'New' }),
    ]);

    expect(await readNoteFile(notesFilePath(workspacePath, note.id))).toEqual({
      id: note.id,
      title: 'New',
      content: 'Saved body',
    });
  });

  it('keeps another app’s tags through a save and a rename', async () => {
    const note = await notesService.createNote({ title: 'Old', content: 'Body' });
    const filePath = notesFilePath(workspacePath, note.id);
    const raw = await fs.readFile(filePath, 'utf8');
    await fs.writeFile(
      filePath,
      raw.replace('---\n\n', '---\n').replace(/^---\n/, '---\ntags: [work]\n'),
    );

    await notesService.updateNoteContent(note.id, 'Saved');
    await notesService.updateNote(note.id, { title: 'New' });

    expect(await fs.readFile(filePath, 'utf8')).toBe(
      `---\nid: ${note.id}\ntitle: New\ntags: [work]\n---\nSaved`,
    );
  });

  it('renames a note whose file is missing without writing one', async () => {
    const note = await notesService.createNote({ title: 'Old' });
    const filePath = notesFilePath(workspacePath, note.id);
    await fs.rm(filePath);

    const renamed = await notesService.updateNote(note.id, { title: 'New' });

    expect(renamed.title).toBe('New');
    expect(await fileExists(filePath)).toBe(false);
  });

  it('renames a note whose front matter is broken, leaving the file as it is', async () => {
    const warn = vi.fn();
    notesService = new NoteService(db, workspacePath, { warn });
    const note = await notesService.createNote({ title: 'Old' });
    const filePath = notesFilePath(workspacePath, note.id);
    const broken = '---\ntitle: [unclosed\n---\nBody';
    await fs.writeFile(filePath, broken);

    const renamed = await notesService.updateNote(note.id, { title: 'New' });

    expect(renamed.title).toBe('New');
    expect(await fs.readFile(filePath, 'utf8')).toBe(broken);
    expect(warn).toHaveBeenCalledWith(
      `Writing note ${note.id}'s title to its file failed error=MalformedNoteFileError`,
    );
  });

  it('refuses a save over broken front matter, writing nothing', async () => {
    const note = await notesService.createNote({ title: 'Note', content: 'Body' });
    const filePath = notesFilePath(workspacePath, note.id);
    const broken = '---\ntitle: [unclosed\n---\nBody';
    await fs.writeFile(filePath, broken);

    await expect(notesService.updateNoteContent(note.id, 'New')).rejects.toBeInstanceOf(
      MalformedNoteFileError,
    );
    expect(await fs.readFile(filePath, 'utf8')).toBe(broken);
    expect(notesService.getById(note.id).preview).toBe('Body');
  });
});

describe('NoteService — files changed outside DevBrain', () => {
  it('reads a file without front matter as the body, and the next save writes it back', async () => {
    const note = await notesService.createNote({ title: 'Plan' });
    const filePath = notesFilePath(workspacePath, note.id);
    await fs.writeFile(filePath, 'Written elsewhere');

    expect(await notesService.readContent(note.id)).toBe('Written elsewhere');
    expect(notesService.getById(note.id).title).toBe('Plan');

    await notesService.updateNoteContent(note.id, 'Saved');
    expect(await readNoteFile(filePath)).toEqual({ id: note.id, title: 'Plan', content: 'Saved' });
  });

  it('lets the row win over another id in the front matter, and the next save writes it', async () => {
    const note = await notesService.createNote({ title: 'Plan' });
    const filePath = notesFilePath(workspacePath, note.id);
    await fs.writeFile(filePath, `---\nid: ${generateId('note')}\ntitle: Other\n---\nBody`);

    expect(await notesService.readContent(note.id)).toBe('Body');
    await notesService.updateNoteContent(note.id, 'Body');
    expect(await readNoteFile(filePath)).toEqual({ id: note.id, title: 'Plan', content: 'Body' });
  });

  it('throws NoteFileMissingError reading, duplicating or copying a note whose file is missing', async () => {
    const note = await notesService.createNote({ title: 'Plan' });
    await fs.rm(notesFilePath(workspacePath, note.id));

    await expect(notesService.readContent(note.id)).rejects.toBeInstanceOf(NoteFileMissingError);
    await expect(notesService.duplicateNote(note.id)).rejects.toBeInstanceOf(NoteFileMissingError);
    await expect(notesService.toMarkdown(note.id)).rejects.toBeInstanceOf(NoteFileMissingError);
  });

  it('throws MalformedNoteFileError reading front matter that is not valid YAML', async () => {
    const note = await notesService.createNote({ title: 'Plan' });
    await fs.writeFile(notesFilePath(workspacePath, note.id), '---\ntitle: [\n---\nBody');

    await expect(notesService.readContent(note.id)).rejects.toBeInstanceOf(MalformedNoteFileError);
  });

  describe('recreateFile', () => {
    it('writes an empty file and empties the preview, sending the empty content', async () => {
      const note = await notesService.createNote({ title: 'Plan', content: 'Lost words' });
      await fs.rm(notesFilePath(workspacePath, note.id));
      const changes: NoteChange[] = [];
      notesService.onChange((change) => changes.push(change));

      const recreated = await notesService.recreateFile(note.id);

      expect(recreated.preview).toBeNull();
      expect(await notesService.readContent(note.id)).toBe('');
      expect(await readNoteFile(notesFilePath(workspacePath, note.id))).toMatchObject({
        id: note.id,
        title: 'Plan',
      });
      expect(changes).toEqual([{ type: 'updated', note: recreated, content: '' }]);
    });

    it('leaves a file that came back as it is, changing nothing', async () => {
      const note = await notesService.createNote({ title: 'Plan', content: 'Kept' });
      const changes: NoteChange[] = [];
      notesService.onChange((change) => changes.push(change));

      const result = await notesService.recreateFile(note.id);

      expect(result.preview).toBe('Kept');
      expect(await notesService.readContent(note.id)).toBe('Kept');
      expect(changes).toEqual([]);
    });

    it('refuses a note in the trash, and an unknown one', async () => {
      const note = await notesService.createNote({ title: 'Plan' });
      await fs.rm(notesFilePath(workspacePath, note.id));
      archive.archiveNote(note.id);

      await expect(notesService.recreateFile(note.id)).rejects.toBeInstanceOf(AlreadyArchivedError);
      await expect(notesService.recreateFile(generateId('note'))).rejects.toBeInstanceOf(
        NotFoundError,
      );
      expect(await fileExists(notesFilePath(workspacePath, note.id))).toBe(false);
    });
  });
});

describe('NoteService — what was written is recorded', () => {
  const recordOf = (id: NoteId) => fileRecordOf(db, id, notesFilePath(workspacePath, id));
  async function expectRecorded(id: NoteId) {
    const { recorded, onDisk } = await recordOf(id);
    expect(recorded).toEqual(onDisk);
    expect(recorded?.fileHash).toMatch(/^[0-9a-f]{40}$/);
  }

  it('records a new note’s file', async () => {
    const note = await notesService.createNote({ title: 'Plan', content: 'Body' });
    await expectRecorded(note.id);
    expect(note).toMatchObject({ fileSize: expect.any(Number) });
  });

  it('records each note of a batch', async () => {
    const created = await notesService.createNotes([{ title: 'A' }, { title: 'B', content: 'x' }]);
    for (const note of created) await expectRecorded(note.id);
  });

  it('records a save', async () => {
    const note = await notesService.createNote({ title: 'Plan' });
    const before = (await recordOf(note.id)).recorded;

    await notesService.updateNoteContent(note.id, 'A longer body');

    await expectRecorded(note.id);
    expect((await recordOf(note.id)).recorded?.fileHash).not.toBe(before?.fileHash);
  });

  it('records a rename, keeping the edited time the rename set', async () => {
    const note = await notesService.createNote({ title: 'Plan' });
    const renamed = await notesService.updateNote(note.id, { title: 'Renamed' });

    await expectRecorded(note.id);
    expect(notesService.getById(note.id).updatedAt).toEqual(renamed.updatedAt);
  });

  it('records a duplicate', async () => {
    const note = await notesService.createNote({ title: 'Plan', content: 'Body' });
    const copy = await notesService.duplicateNote(note.id);
    await expectRecorded(copy.id);
  });

  it('records a recreated file', async () => {
    const note = await notesService.createNote({ title: 'Plan', content: 'Body' });
    await fs.rm(notesFilePath(workspacePath, note.id));

    await notesService.recreateFile(note.id);

    await expectRecorded(note.id);
  });

  it('leaves the record as it was when a rename finds no file', async () => {
    const note = await notesService.createNote({ title: 'Plan' });
    const before = (await recordOf(note.id)).recorded;
    await fs.rm(notesFilePath(workspacePath, note.id));

    await notesService.updateNote(note.id, { title: 'Renamed' });

    const row = db.select().from(notesTable).where(eq(notesTable.id, note.id)).get();
    expect({ fileHash: row?.fileHash, fileSize: row?.fileSize, fileMtime: row?.fileMtime }).toEqual(
      before,
    );
  });
});

describe('ArchiveService — archiveNote', () => {
  it('sets archivedAt to a recent timestamp', async () => {
    const note = await notesService.createNote({ title: 'To archive' });
    const before = new Date();
    const archived = archive.archiveNote(note.id);
    const after = new Date();
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.archivedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(archived.archivedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('returns the updated note row', async () => {
    const note = await notesService.createNote({ title: 'Archivable' });
    const result = archive.archiveNote(note.id);
    expect(result.id).toBe(note.id);
    expect(result.title).toBe('Archivable');
  });

  it('archived note is no longer returned by NoteService.getById', async () => {
    const note = await notesService.createNote({ title: 'Gone' });
    archive.archiveNote(note.id);
    expect(() => notesService.getById(note.id)).toThrow(NotFoundError);
  });

  it('archived note is excluded from NoteService.listNotes', async () => {
    const note = await notesService.createNote({ title: 'Gone', projectId: FAKE_PROJECT_ID });
    archive.archiveNote(note.id);
    const result = notesService.listNotes({ projectId: FAKE_PROJECT_ID }).items;
    expect(result.map((n) => n.id)).not.toContain(note.id);
  });

  it('leaves the note file on disk untouched', async () => {
    const note = await notesService.createNote({ title: 'Still on disk' });
    archive.archiveNote(note.id);
    expect(await fileExists(notesFilePath(workspacePath, note.id))).toBe(true);
  });

  it('throws NotFoundError for an unknown note id', async () => {
    expect(() => archive.archiveNote(generateId('note'))).toThrow(NotFoundError);
  });

  it('throws AlreadyArchivedError when the note is already archived', async () => {
    const note = await notesService.createNote({ title: 'Archive me once' });
    archive.archiveNote(note.id);
    expect(() => archive.archiveNote(note.id)).toThrow(AlreadyArchivedError);
  });
});

describe('ArchiveService — restoreNote', () => {
  it('clears archivedAt on the note', async () => {
    const note = await notesService.createNote({ title: 'Restore me' });
    archive.archiveNote(note.id);
    const restored = archive.restoreNote(note.id);
    expect(restored.archivedAt).toBeNull();
  });

  it('returns the updated note row', async () => {
    const note = await notesService.createNote({ title: 'Restore me' });
    archive.archiveNote(note.id);
    const result = archive.restoreNote(note.id);
    expect(result.id).toBe(note.id);
    expect(result.title).toBe('Restore me');
  });

  it('restored note is visible via NoteService.getById', async () => {
    const note = await notesService.createNote({ title: 'Restored' });
    archive.archiveNote(note.id);
    archive.restoreNote(note.id);
    const found = notesService.getById(note.id);
    expect(found.id).toBe(note.id);
  });

  it('restored note appears in NoteService.listNotes', async () => {
    const note = await notesService.createNote({ title: 'Restored', projectId: FAKE_PROJECT_ID });
    archive.archiveNote(note.id);
    archive.restoreNote(note.id);
    const result = notesService.listNotes({ projectId: FAKE_PROJECT_ID }).items;
    expect(result.map((n) => n.id)).toContain(note.id);
  });

  it('throws NotFoundError for an unknown note id', async () => {
    expect(() => archive.restoreNote(generateId('note'))).toThrow(NotFoundError);
  });

  it('throws NotArchivedError when the note is not archived', async () => {
    const note = await notesService.createNote({ title: 'Never archived' });
    expect(() => archive.restoreNote(note.id)).toThrow(NotArchivedError);
  });
});

describe('NoteService — cursor pagination', () => {
  async function seed(titles: string[]) {
    const created = [];
    for (const title of titles) created.push(await notesService.createNote({ title }));
    return created;
  }

  async function collect(sort: Parameters<NoteService['listNotes']>[1], limit: number) {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = notesService.listNotes({}, sort, { limit, cursor });
      expect(page.items.length).toBeLessThanOrEqual(limit);
      ids.push(...page.items.map((n) => n.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return ids;
  }

  it('returns a null nextCursor when everything fits', async () => {
    await seed(['a', 'b']);
    const page = notesService.listNotes();
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeNull();
  });

  it('paginated order matches unpaginated order for every sort and direction (incl. duplicate titles)', async () => {
    await seed(['b', 'a', 'b', 'c', 'a', 'b', 'd']);
    for (const sortBy of ['title', 'createdAt', 'updatedAt'] as const) {
      for (const direction of ['asc', 'desc'] as const) {
        const full = notesService.listNotes({}, { sortBy, direction }, { limit: 200 }).items;
        expect(await collect({ sortBy, direction }, 2)).toEqual(full.map((n) => n.id));
      }
    }
  });

  it('respects filters across pages', async () => {
    for (let i = 0; i < 4; i++) {
      await notesService.createNote({ title: `in${i}`, projectId: FAKE_PROJECT_ID });
    }
    await notesService.createNote({ title: 'out' });
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = notesService.listNotes({ projectId: FAKE_PROJECT_ID }, undefined, {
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
    expect(() => notesService.listNotes({}, undefined, { limit: -1 })).toThrow(RangeError);
    expect(() => notesService.listNotes({}, undefined, { cursor: '!!' })).toThrow(
      InvalidCursorError,
    );
    const page = notesService.listNotes({}, { sortBy: 'title' }, { limit: 1 });
    expect(() =>
      notesService.listNotes({}, { sortBy: 'createdAt' }, { cursor: page.nextCursor! }),
    ).toThrow(InvalidCursorError);
  });
});

describe('NoteService — onChange', () => {
  it('sends every write once its file and row are written', async () => {
    const changes: NoteChange[] = [];
    const contentWhenSent: string[] = [];
    notesService.onChange((change) => {
      changes.push(change);
      // the file is written before the change is sent; read synchronously at send time
      if (change.type === 'deleted') return;
      contentWhenSent.push(
        fsSync.readFileSync(notesFilePath(workspacePath, change.note.id), 'utf8'),
      );
    });

    const note = await notesService.createNote({ title: 'Note' });
    await notesService.updateNote(note.id, { title: 'Renamed' });
    await notesService.updateNoteContent(note.id, 'Some **content**');

    expect(changes.map((c) => [c.type, c.type !== 'deleted' && c.note.id])).toEqual([
      ['created', note.id],
      ['updated', note.id],
      ['updated', note.id],
    ]);
    // the content sent is what the write left in the file; a rename sends none
    expect(changes[0]).toMatchObject({ content: '' });
    expect(changes[1]).toMatchObject({ note: { title: 'Renamed' } });
    expect(changes[1]).not.toHaveProperty('content');
    expect(changes[2]).toMatchObject({ content: 'Some **content**' });
    expect(contentWhenSent[2]).toContain('Some **content**');
  });

  it('sends nothing for a write that changed no row', async () => {
    const listener = vi.fn();
    notesService.onChange(listener);

    await expect(notesService.updateNote(generateId('note'), { title: 'Missing' })).rejects.toThrow(
      NotFoundError,
    );

    expect(listener).not.toHaveBeenCalled();
  });
});
