import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateId, ProjectId, NoteId, EventId } from '@common/ids';
import { TaskChange, TaskService } from '../../tasks/service';
import { TimeBlockService } from '../../time-blocks/service';
import { ArchiveService } from '../../archive/service';
import { NoteService } from '../../notes/service';
import { ProjectService } from '../../projects/service';
import { EventService } from '../../events/service';
import {
  type DateString,
  ProjectStatus,
  type SettablePriority,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import {
  AlreadyArchivedError,
  InvalidInputError,
  NotArchivedError,
  NotFoundError,
} from '../../shared/errors';
import Database from 'better-sqlite3';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { notes as notesTable } from '@main/db/schema/notes';
import { eq } from 'drizzle-orm';
import { createDb } from '../utils';
import { InvalidCursorError } from '../../shared/pagination';
import { toDateString } from '@common/dates';

let FAKE_PROJECT_ID: ProjectId;
let FAKE_NOTE_ID: NoteId;
let FAKE_OTHER_NOTE_ID: NoteId;
let FAKE_EVENT_ID: EventId;
let FAKE_OTHER_EVENT_ID: EventId;

const TOMORROW = new Date(Date.now() + 86_400_000);
const TOMORROW_DAY = toDateString(TOMORROW);
const YESTERDAY = new Date(Date.now() - 86_400_000);
const YESTERDAY_DAY = toDateString(YESTERDAY);
const NEXT_WEEK = new Date(Date.now() + 7 * 86_400_000);
const NEXT_WEEK_DAY = toDateString(NEXT_WEEK);

let db: BetterSQLite3Database;
let tasks: TaskService;
let archive: ArchiveService;
let notesService: NoteService;
let workspacePath: string;

beforeEach(async () => {
  db = createDb();
  tasks = new TaskService(db);
  archive = new ArchiveService(db);
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-tasks-service-'));
  notesService = new NoteService(db, workspacePath);

  const projectService = new ProjectService(db, new TaskService(db));
  const eventService = new EventService(db);

  FAKE_PROJECT_ID = projectService.createProject({
    title: 'Fake Project',
    dueDate: TOMORROW_DAY,
  }).id;
  FAKE_NOTE_ID = (await notesService.createNote({ title: 'Fake Note' })).id;
  FAKE_OTHER_NOTE_ID = (await notesService.createNote({ title: 'Fake Other Note' })).id;
  FAKE_EVENT_ID = eventService.createEvent({
    title: 'Fake Event',
    startAt: TOMORROW,
    endAt: TOMORROW,
  }).id;
  FAKE_OTHER_EVENT_ID = eventService.createEvent({
    title: 'Fake Other Event',
    startAt: TOMORROW,
    endAt: TOMORROW,
  }).id;
});

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('TaskService — createTask', () => {
  it('creates a task and returns it with an assigned id', async () => {
    const task = tasks.createTask({ title: 'Buy milk', dueDate: TOMORROW_DAY });
    expect(task.id).toBeTruthy();
    expect(task.title).toBe('Buy milk');
  });

  it('defaults status to NOT_STARTED', async () => {
    const task = tasks.createTask({ title: 'Default status', dueDate: TOMORROW_DAY });
    expect(task.status).toBe(TaskStatus.NOT_STARTED);
  });

  it('defaults priority to LOW', async () => {
    const task = tasks.createTask({ title: 'Default priority', dueDate: TOMORROW_DAY });
    expect(task.priority).toBe(TaskPriority.LOW);
  });

  it('accepts explicit status and priority overrides', async () => {
    const task = tasks.createTask({
      title: 'Explicit',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
      priority: TaskPriority.HIGH,
    });
    expect(task.status).toBe(TaskStatus.IN_PROGRESS);
    expect(task.priority).toBe(TaskPriority.HIGH);
  });

  it('sets completedAt when created with COMPLETED status', async () => {
    const before = new Date();
    const task = tasks.createTask({
      title: 'Already done',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const after = new Date();
    expect(task.completedAt).not.toBeNull();
    expect(task.completedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(task.completedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('leaves completedAt null for non-COMPLETED status', async () => {
    const notStarted = tasks.createTask({ title: 'Not started', dueDate: TOMORROW_DAY });
    const inProgress = tasks.createTask({
      title: 'In progress',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    expect(notStarted.completedAt).toBeNull();
    expect(inProgress.completedAt).toBeNull();
  });

  it('throws when both linkedEventId and linkedNoteId are provided', async () => {
    expect(() =>
      tasks.createTask({
        title: 'Double linked',
        dueDate: TOMORROW_DAY,
        linkedEventId: FAKE_EVENT_ID,
        linkedNoteId: FAKE_NOTE_ID,
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message: expect.stringContaining('Tasks cannot be linked to both an event and a note'),
      }),
    );
  });

  it('creates a task linked only to a note', async () => {
    const task = tasks.createTask({
      title: 'Note task',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    expect(task.linkedNoteId).toBe(FAKE_NOTE_ID);
    expect(task.linkedEventId).toBeNull();
  });

  it('creates a task linked only to an event', async () => {
    const task = tasks.createTask({
      title: 'Event task',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_EVENT_ID,
    });
    expect(task.linkedEventId).toBe(FAKE_EVENT_ID);
    expect(task.linkedNoteId).toBeNull();
  });

  it('sets parentTaskId to null for top-level tasks', async () => {
    const task = tasks.createTask({ title: 'Top level', dueDate: TOMORROW_DAY });
    expect(task.parentTaskId).toBeNull();
  });

  it('stores the provided description', async () => {
    const task = tasks.createTask({
      title: 'With description',
      dueDate: TOMORROW_DAY,
      description: 'Some notes',
    });
    expect(task.description).toBe('Some notes');
  });

  it('stores the provided projectId', async () => {
    const task = tasks.createTask({
      title: 'In project',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    expect(task.projectId).toBe(FAKE_PROJECT_ID);
  });
});

describe('TaskService — createSubtask', () => {
  it('creates a subtask linked to the parent', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Subtask' });
    expect(sub.parentTaskId).toBe(parent.id);
  });

  it('throws NotFoundError when parent does not exist', async () => {
    expect(() => tasks.createSubtask(generateId('task'), { title: 'Orphan' })).toThrow(
      NotFoundError,
    );
  });

  it('creates a subtask of a subtask, inheriting its context', async () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const child = tasks.createSubtask(parent.id, { title: 'Child' });
    const grandchild = tasks.createSubtask(child.id, { title: 'Grandchild' });
    expect(grandchild.parentTaskId).toBe(child.id);
    expect(grandchild.projectId).toBe(FAKE_PROJECT_ID);
  });

  it("inherits the parent's dueDate when none is provided", async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    expect(sub.dueDate).toBe(parent.dueDate);
  });

  it('uses its own dueDate when one is provided', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub', dueDate: NEXT_WEEK_DAY });
    expect(sub.dueDate).toBe(NEXT_WEEK_DAY);
  });

  it('has no due date when given null, though its parent has one', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    expect(tasks.createSubtask(parent.id, { title: 'Sub', dueDate: null }).dueDate).toBeNull();
  });

  it("inherits the parent's projectId", async () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    expect(sub.projectId).toBe(FAKE_PROJECT_ID);
  });

  it("inherits the parent's linkedNoteId", async () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    expect(sub.linkedNoteId).toBe(FAKE_NOTE_ID);
  });

  it("inherits the parent's linkedEventId", async () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_EVENT_ID,
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    expect(sub.linkedEventId).toBe(FAKE_EVENT_ID);
  });

  it('takes a project and a link of its own, or none, over its parent’s', async () => {
    const other = new ProjectService(db, new TaskService(db)).createProject({ title: 'Other' });
    const parent = tasks.createTask({
      title: 'Parent',
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });

    const own = tasks.createSubtask(parent.id, {
      title: 'Own',
      projectId: other.id,
      linkedEventId: FAKE_EVENT_ID,
    });
    expect(own).toMatchObject({
      projectId: other.id,
      linkedEventId: FAKE_EVENT_ID,
      linkedNoteId: null,
    });

    const none = tasks.createSubtask(parent.id, {
      title: 'None',
      projectId: null,
      linkedNoteId: null,
    });
    expect(none).toMatchObject({ projectId: null, linkedEventId: null, linkedNoteId: null });
  });

  it('refuses a subtask linked to both an event and a note', async () => {
    const parent = tasks.createTask({ title: 'Parent' });
    expect(() =>
      tasks.createSubtask(parent.id, {
        title: 'Sub',
        linkedEventId: FAKE_EVENT_ID,
        linkedNoteId: FAKE_NOTE_ID,
      }),
    ).toThrow(InvalidInputError);
  });

  it('takes from its parent only what the subtask settings say', async () => {
    const inherits = { project: true, link: true, dueDate: true };
    const configured = new TaskService(db, () => inherits);
    const parent = configured.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });

    inherits.project = false;
    expect(configured.createSubtask(parent.id, { title: 'No project' })).toMatchObject({
      projectId: null,
      linkedNoteId: FAKE_NOTE_ID,
      dueDate: TOMORROW_DAY,
    });

    // read at each write: a change applies to the next subtask
    inherits.link = false;
    inherits.dueDate = false;
    expect(configured.createSubtask(parent.id, { title: 'Nothing' })).toMatchObject({
      projectId: null,
      linkedNoteId: null,
      linkedEventId: null,
      dueDate: null,
    });
    // what it is given is its own either way
    expect(
      configured.createSubtask(parent.id, {
        title: 'Given',
        projectId: FAKE_PROJECT_ID,
        linkedNoteId: FAKE_NOTE_ID,
        dueDate: NEXT_WEEK_DAY,
      }),
    ).toMatchObject({
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
      dueDate: NEXT_WEEK_DAY,
    });
    // in a tree too
    const [, child] = configured.createTaskTrees([
      {
        title: 'Root',
        dueDate: TOMORROW_DAY,
        projectId: FAKE_PROJECT_ID,
        subtasks: [{ title: 'Child' }],
      },
    ]);
    expect(child).toMatchObject({ projectId: null, dueDate: null });
  });

  it('sets completedAt when created with COMPLETED status', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, {
      title: 'Done sub',
      status: TaskStatus.COMPLETED,
    });
    expect(sub.completedAt).not.toBeNull();
  });

  it('defaults status and priority when not provided', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    expect(sub.status).toBe(TaskStatus.NOT_STARTED);
    expect(sub.priority).toBe(TaskPriority.LOW);
  });
});

describe('TaskService — getById', () => {
  it('returns the task for a valid id', async () => {
    const created = tasks.createTask({ title: 'Find me', dueDate: TOMORROW_DAY });
    const found = tasks.getById(created.id);
    expect(found.id).toBe(created.id);
    expect(found.title).toBe('Find me');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => tasks.getById(generateId('task'))).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an archived task', async () => {
    const task = tasks.createTask({ title: 'Soon archived', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    expect(() => tasks.getById(task.id)).toThrow(NotFoundError);
  });

  it('returns the task with its list details: its project, whatever its status, and its parent', () => {
    const projects = new ProjectService(db, tasks);
    const project = projects.createProject({
      title: 'Shipped',
      dueDate: TOMORROW_DAY,
      color: '#123456',
    });
    projects.updateStatus(project.id, ProjectStatus.COMPLETED);
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const subtask = tasks.createSubtask(parent.id, { title: 'Child' });

    expect(tasks.getById(subtask.id)).toMatchObject({
      id: subtask.id,
      project: { id: project.id, title: 'Shipped', color: '#123456' },
      parentTask: { id: parent.id, title: 'Parent' },
      external: null,
    });
  });

  it('reads an archived task only when asked to, and throws NotFoundError otherwise', () => {
    const task = tasks.createTask({ title: 'Soon archived', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    expect(() => tasks.getById(task.id)).toThrow(NotFoundError);
    expect(tasks.getById(task.id, { includeArchived: true })).toMatchObject({ id: task.id });
    expect(() => tasks.getById(generateId('task'))).toThrow(NotFoundError);
  });
});

describe('TaskService — getByIds', () => {
  it('returns all tasks matching the provided ids', async () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const b = tasks.createTask({ title: 'B', dueDate: TOMORROW_DAY });
    tasks.createTask({ title: 'C', dueDate: TOMORROW_DAY }); // not requested
    const result = tasks.getByIds([a.id, b.id]);
    expect(result).toHaveLength(2);
    const ids = result.map((t) => t.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
  });

  it('returns an empty array when none of the ids match', async () => {
    const result = tasks.getByIds([generateId('task'), generateId('task')]);
    expect(result).toHaveLength(0);
  });

  it('excludes archived tasks even when their id is requested', async () => {
    const task = tasks.createTask({ title: 'Archived', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    const result = tasks.getByIds([task.id]);
    expect(result).toHaveLength(0);
  });
});

describe('TaskService — listTasks', () => {
  it('returns all non-archived tasks regardless of status by default', async () => {
    const notStarted = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const inProgress = tasks.createTask({
      title: 'B',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const completed = tasks.createTask({
      title: 'C',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const archived = tasks.createTask({ title: 'D', dueDate: TOMORROW_DAY });
    archive.archiveTask(archived.id);

    const result = tasks.listTasks().items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(notStarted.id);
    expect(ids).toContain(inProgress.id);
    expect(ids).toContain(completed.id);
    expect(ids).not.toContain(archived.id);
  });

  it('filter.status returns only tasks with that status', async () => {
    tasks.createTask({ title: 'Not started', dueDate: TOMORROW_DAY });
    const inProg = tasks.createTask({
      title: 'In progress',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ status: TaskStatus.IN_PROGRESS }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(inProg.id);
  });

  it('filter.notScheduledFrom leaves out tasks with time scheduled that has not ended', () => {
    const blocks = new TimeBlockService(db);
    const hour = 3_600_000;
    const now = new Date(2026, 5, 22, 12);
    const at = (hours: number) => new Date(now.getTime() + hours * hour);
    const none = tasks.createTask({ title: 'No time' });
    const past = tasks.createTask({ title: 'Time that ended' });
    blocks.create({ taskId: past.id, startAt: at(-3), endAt: at(-2) });
    const running = tasks.createTask({ title: 'Time running' });
    blocks.create({ taskId: running.id, startAt: at(-1), endAt: at(1) });
    const coming = tasks.createTask({ title: 'Time coming' });
    blocks.create({ taskId: coming.id, startAt: at(-3), endAt: at(-2) });
    blocks.create({ taskId: coming.id, startAt: at(24), endAt: at(25) });

    const ids = tasks.listTasks({ notScheduledFrom: now }).items.map((t) => t.id);
    expect(ids.sort()).toEqual([none.id, past.id].sort());
  });

  it('filter.scheduled keeps the tasks with time that has not ended, or the ones without', () => {
    const blocks = new TimeBlockService(db);
    const hour = 3_600_000;
    const at = (hours: number) => new Date(Date.now() + hours * hour);
    const none = tasks.createTask({ title: 'No time' });
    const past = tasks.createTask({ title: 'Time that ended' });
    blocks.create({ taskId: past.id, startAt: at(-3), endAt: at(-2) });
    const running = tasks.createTask({ title: 'Time running' });
    blocks.create({ taskId: running.id, startAt: at(-1), endAt: at(1) });
    const coming = tasks.createTask({ title: 'Time coming' });
    blocks.create({ taskId: coming.id, startAt: at(24), endAt: at(25) });

    const ids = (scheduled: boolean) =>
      tasks
        .listTasks({ scheduled })
        .items.map((t) => t.id)
        .sort();
    expect(ids(true)).toEqual([running.id, coming.id].sort());
    expect(ids(false)).toEqual([none.id, past.id].sort());
  });

  it('filter.hasTaskNote keeps the tasks with a task note, or those without, one in the trash not counting', () => {
    const [noted, trashed, plain] = ['Noted', 'Trashed', 'Plain'].map((title) =>
      tasks.createTask({ title }),
    );
    for (const { id } of [noted, trashed]) {
      db.insert(notesTable)
        .values({
          title: 'Note',
          filePath: 'note.md',
          linkedTaskId: id,
          archivedAt: id === trashed.id ? new Date() : null,
        })
        .run();
    }
    const ids = (hasTaskNote: boolean) =>
      tasks.listTasks({ hasTaskNote }).items.map((task) => task.id);
    expect(ids(true)).toEqual([noted.id]);
    expect(ids(false).sort()).toEqual([trashed.id, plain.id].sort());
  });

  it('filter.excludeSubtasks omits subtasks', async () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    const result = tasks.listTasks({
      excludeSubtasks: true,
      status: TaskStatus.IN_PROGRESS,
    }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(parent.id);
    expect(ids).not.toContain(sub.id);
  });

  it('filter.projectId=null returns tasks with no project', async () => {
    const withProject = tasks.createTask({
      title: 'With project',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const noProject = tasks.createTask({
      title: 'No project',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ projectId: null, status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(noProject.id);
    expect(ids).not.toContain(withProject.id);
  });

  it('filter.projectId=<id> returns tasks in that project', async () => {
    const inProject = tasks.createTask({
      title: 'In project',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    tasks.createTask({
      title: 'No project',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ projectId: FAKE_PROJECT_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(inProject.id);
  });

  it('filter.noteId=null returns tasks not linked to any note', async () => {
    const linked = tasks.createTask({
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const unlinked = tasks.createTask({
      title: 'Unlinked',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ noteId: null, status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(unlinked.id);
    expect(ids).not.toContain(linked.id);
  });

  it('filter.noteId=<id> returns tasks linked to that note', async () => {
    const linked = tasks.createTask({
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    tasks.createTask({
      title: 'Other',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_OTHER_NOTE_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ noteId: FAKE_NOTE_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(linked.id);
  });

  it('filter.eventId=null returns tasks not linked to any event', async () => {
    tasks.createTask({
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_EVENT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const unlinked = tasks.createTask({
      title: 'Unlinked',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ eventId: null, status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(unlinked.id);
  });

  it('filter.eventId=<id> returns tasks linked to that event', async () => {
    const linked = tasks.createTask({
      title: 'Event task',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_EVENT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    tasks.createTask({
      title: 'Other event',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_OTHER_EVENT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ eventId: FAKE_EVENT_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(linked.id);
  });

  it('filter.priority returns only tasks with that priority', async () => {
    const high = tasks.createTask({
      title: 'High',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.HIGH,
      status: TaskStatus.IN_PROGRESS,
    });
    tasks.createTask({
      title: 'Low',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.LOW,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ priority: TaskPriority.HIGH }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(high.id);
  });

  it('filter.priority takes a list: the tasks with any of those priorities', () => {
    const make = (
      title: string,
      priority: TaskPriority.HIGH | TaskPriority.MEDIUM | TaskPriority.LOW,
    ) => tasks.createTask({ title, dueDate: TOMORROW_DAY, priority });
    const high = make('High', TaskPriority.HIGH);
    const medium = make('Medium', TaskPriority.MEDIUM);
    const low = make('Low', TaskPriority.LOW);
    const idsFor = (priority: TaskPriority[]) =>
      tasks
        .listTasks({ priority })
        .items.map((task) => task.id)
        .sort();
    expect(idsFor([TaskPriority.HIGH, TaskPriority.MEDIUM])).toEqual([high.id, medium.id].sort());
    expect(idsFor([TaskPriority.LOW])).toEqual([low.id]);
    // an empty list asks for nothing
    expect(idsFor([])).toEqual([]);
  });

  it('filter.projectId takes a list, null among them being the tasks in no project', () => {
    const other = new ProjectService(db, tasks).createProject({ title: 'Other' }).id;
    const inFake = tasks.createTask({
      title: 'Fake',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const inOther = tasks.createTask({ title: 'Other', dueDate: TOMORROW_DAY, projectId: other });
    const inNone = tasks.createTask({ title: 'None', dueDate: TOMORROW_DAY });
    const idsFor = (projectId: (ProjectId | null)[]) =>
      tasks
        .listTasks({ projectId })
        .items.map((task) => task.id)
        .sort();
    expect(idsFor([FAKE_PROJECT_ID, other])).toEqual([inFake.id, inOther.id].sort());
    expect(idsFor([other, null])).toEqual([inOther.id, inNone.id].sort());
    expect(idsFor([null])).toEqual([inNone.id]);
    // the tree reads the same filter
    expect(
      tasks
        .listTaskTree({ projectId: [other, null] })
        .items.map((task) => task.id)
        .sort(),
    ).toEqual([inOther.id, inNone.id].sort());
  });

  it('filter.priority finds the tasks with no priority (NONE is 0, not "no filter")', () => {
    const none = tasks.createTask({ title: 'Synced, no priority', dueDate: TOMORROW_DAY });
    // only sync sets NONE; stand in for it with a direct write
    db.update(tasksTable)
      .set({ priority: TaskPriority.NONE })
      .where(eq(tasksTable.id, none.id))
      .run();
    tasks.createTask({ title: 'Low', dueDate: TOMORROW_DAY, priority: TaskPriority.LOW });

    const result = tasks.listTasks({ priority: TaskPriority.NONE }).items;
    expect(result.map((task) => task.id)).toEqual([none.id]);
    // and it sorts below Low
    const sorted = tasks.listTasks({}, { sortBy: 'priority', direction: 'asc' }).items;
    expect(sorted[0].id).toBe(none.id);
  });

  it('filter.dueBefore returns tasks due strictly before the date', async () => {
    const early = tasks.createTask({
      title: 'Early',
      dueDate: YESTERDAY_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    tasks.createTask({
      title: 'Late',
      dueDate: NEXT_WEEK_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({
      dueBefore: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(early.id);
  });

  it('countTasks counts every task the filter matches, past any page', async () => {
    for (let i = 0; i < 5; i++) tasks.createTask({ title: `Late ${i}`, dueDate: YESTERDAY_DAY });
    tasks.createTask({ title: 'Later', dueDate: NEXT_WEEK_DAY });
    const done = tasks.createTask({ title: 'Done', dueDate: YESTERDAY_DAY });
    tasks.updateStatus(done.id, TaskStatus.COMPLETED);
    const overdue = { dueBefore: TOMORROW_DAY, excludeClosed: true };
    expect(tasks.listTasks(overdue, undefined, { limit: 2 }).items).toHaveLength(2);
    expect(tasks.countTasks(overdue)).toBe(5);
    expect(tasks.countTasks()).toBe(7);
  });

  it('filter.dueAfter returns tasks due strictly after the date', async () => {
    const late = tasks.createTask({
      title: 'Late',
      dueDate: NEXT_WEEK_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    tasks.createTask({
      title: 'Early',
      dueDate: YESTERDAY_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({
      dueAfter: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(late.id);
  });

  it('filter.dueOn returns tasks due on that calendar day', async () => {
    const today = toDateString(new Date());
    const onDay = tasks.createTask({
      title: 'Today',
      dueDate: today,
      status: TaskStatus.IN_PROGRESS,
    });
    tasks.createTask({
      title: 'Yesterday',
      dueDate: YESTERDAY_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ dueOn: today, status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(onDay.id);
  });

  it('sort=dueDate orders by dueDate descending', async () => {
    const early = tasks.createTask({
      title: 'Early',
      dueDate: YESTERDAY_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const late = tasks.createTask({
      title: 'Late',
      dueDate: NEXT_WEEK_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = tasks.listTasks({ status: TaskStatus.IN_PROGRESS }, { sortBy: 'dueDate' }).items;
    expect(result[0].id).toBe(late.id);
    expect(result[result.length - 1].id).toBe(early.id);
  });

  it('sort=priority orders by priority descending', async () => {
    const high = tasks.createTask({
      title: 'High',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.HIGH,
    });
    const medium = tasks.createTask({
      title: 'Medium',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.MEDIUM,
    });
    const low = tasks.createTask({
      title: 'Low',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.LOW,
    });
    const result = tasks.listTasks({}, { sortBy: 'priority' }).items;
    expect(result[0].id).toBe(high.id);
    expect(result[1].id).toBe(medium.id);
    expect(result[2].id).toBe(low.id);
  });

  it('sort=status orders by status descending', async () => {
    const completed = tasks.createTask({
      title: 'Completed',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const inProgress = tasks.createTask({
      title: 'In progress',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const notStarted = tasks.createTask({
      title: 'Not started',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.NOT_STARTED,
    });
    const result = tasks.listTasks({}, { sortBy: 'status' }).items;
    expect(result[0].id).toBe(completed.id);
    expect(result[1].id).toBe(inProgress.id);
    expect(result[2].id).toBe(notStarted.id);
  });

  it('sort=updatedAt orders by updatedAt descending', async () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const b = tasks.createTask({ title: 'B', dueDate: TOMORROW_DAY });
    // inserts take updatedAt from SQLite's unixepoch() (whole seconds) and updates from new Date()
    // (ms), so an update landing on the same second's .000 ties with B; move the clock ahead to break it
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 });
    try {
      tasks.updateTask(a.id, { title: 'A updated' });
    } finally {
      vi.useRealTimers();
    }
    const result = tasks.listTasks({}, { sortBy: 'updatedAt' }).items;
    const ids = result.map((t) => t.id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
  });

  it('direction=asc reverses the sort order', async () => {
    const low = tasks.createTask({
      title: 'Low',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.LOW,
    });
    const medium = tasks.createTask({
      title: 'Medium',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.MEDIUM,
    });
    const high = tasks.createTask({
      title: 'High',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.HIGH,
    });
    const result = tasks.listTasks({}, { sortBy: 'priority', direction: 'asc' }).items;
    expect(result[0].id).toBe(low.id);
    expect(result[1].id).toBe(medium.id);
    expect(result[2].id).toBe(high.id);
  });

  it('excludes archived tasks regardless of filter', async () => {
    const task = tasks.createTask({
      title: 'Will archive',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    archive.archiveTask(task.id);
    const result = tasks.listTasks({ status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).not.toContain(task.id);
  });
});

describe('TaskService — listDueBetween', () => {
  it('lists every task due in the days from start up to end, by due date, unpaged', () => {
    const start = '2026-06-22' as DateString;
    const end = '2026-06-29' as DateString;
    tasks.createTask({ title: 'Before', dueDate: '2026-06-21' as DateString });
    tasks.createTask({ title: 'On the end', dueDate: end });
    tasks.createTask({ title: 'Undated' });
    const late = tasks.createTask({ title: 'Last day', dueDate: '2026-06-28' as DateString });
    const done = tasks.createTask({
      title: 'Done first day',
      dueDate: start,
      status: TaskStatus.COMPLETED,
    });
    const trashed = tasks.createTask({ title: 'Trashed', dueDate: start });
    archive.archiveTask(trashed.id);
    // more than a page of tasks.list's, all in one read
    for (let i = 0; i < 210; i++) {
      tasks.createTask({ title: `Mid ${i}`, dueDate: '2026-06-25' as DateString });
    }

    const listed = tasks.listDueBetween(start, end);
    expect(listed).toHaveLength(212);
    expect(listed[0].id).toBe(done.id);
    expect(listed.at(-1)!.id).toBe(late.id);
    expect(listed.map((t) => t.title)).not.toContain('Before');
    expect(listed.map((t) => t.title)).not.toContain('On the end');
    // with the list's details, as tasks.list returns them
    expect(listed[0]).toHaveProperty('project');
  });
});

describe('TaskService — listSubtasks', () => {
  it('returns subtasks for the given parent id', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub1 = tasks.createSubtask(parent.id, { title: 'Sub 1' });
    const sub2 = tasks.createSubtask(parent.id, { title: 'Sub 2' });
    const result = tasks.listSubtasks(parent.id).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(sub1.id);
    expect(ids).toContain(sub2.id);
    expect(result).toHaveLength(2);
  });

  it('returns an empty array when the parent has no subtasks', async () => {
    const parent = tasks.createTask({ title: 'Lonely parent', dueDate: TOMORROW_DAY });
    const result = tasks.listSubtasks(parent.id).items;
    expect(result).toHaveLength(0);
  });

  it('excludes archived subtasks', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    archive.archiveTask(sub.id);
    const result = tasks.listSubtasks(parent.id).items;
    expect(result).toHaveLength(0);
  });

  it('does not return subtasks belonging to a different parent', async () => {
    const parent1 = tasks.createTask({ title: 'Parent 1', dueDate: TOMORROW_DAY });
    const parent2 = tasks.createTask({ title: 'Parent 2', dueDate: TOMORROW_DAY });
    tasks.createSubtask(parent2.id, { title: 'Sub of parent 2' });
    const result = tasks.listSubtasks(parent1.id).items;
    expect(result).toHaveLength(0);
  });
});

describe('TaskService — list row details', () => {
  it('names the time scheduled for a task that is running or coming soonest, and how many follow', () => {
    const blocks = new TimeBlockService(db);
    const hour = 3_600_000;
    const at = (hours: number) => new Date(Date.now() + hours * hour);
    const planned = tasks.createTask({ title: 'Planned' });
    blocks.create({ taskId: planned.id, startAt: at(-5), endAt: at(-4) });
    blocks.create({ taskId: planned.id, startAt: at(26), endAt: at(27) });
    const next = blocks.create({ taskId: planned.id, startAt: at(-1), endAt: at(1) });
    const worked = tasks.createTask({ title: 'Worked on' });
    blocks.create({ taskId: worked.id, startAt: at(-5), endAt: at(-4) });
    const plain = tasks.createTask({ title: 'Plain' });

    const items = tasks.listTasks().items;

    expect(items.find((t) => t.id === planned.id)?.scheduled).toEqual({
      id: next.id,
      startAt: next.startAt,
      endAt: next.endAt,
      more: 1,
    });
    // time that has ended is no plan
    expect(items.find((t) => t.id === worked.id)?.scheduled).toBeNull();
    expect(items.find((t) => t.id === plain.id)?.scheduled).toBeNull();
  });

  it('gives a parent its subtask progress, leaving out cancelled and archived subtasks', () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    tasks.createSubtask(parent.id, { title: 'Done', status: TaskStatus.COMPLETED });
    tasks.createSubtask(parent.id, { title: 'Open' });
    tasks.createSubtask(parent.id, { title: 'Dropped', status: TaskStatus.CANCELLED });
    archive.archiveTask(tasks.createSubtask(parent.id, { title: 'Archived' }).id);
    const plain = tasks.createTask({ title: 'Plain', dueDate: TOMORROW_DAY });

    const items = tasks.listTasks({ excludeSubtasks: true }).items;

    expect(items.find((t) => t.id === parent.id)?.subtaskProgress).toEqual({
      completed: 1,
      total: 2,
    });
    expect(items.find((t) => t.id === plain.id)?.subtaskProgress).toBeNull();
  });

  it('gives no progress to a parent whose subtasks are all cancelled', () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    tasks.createSubtask(parent.id, { title: 'Dropped', status: TaskStatus.CANCELLED });
    tasks.createSubtask(parent.id, { title: 'Also dropped', status: TaskStatus.CANCELLED });

    const [item] = tasks.listTasks().items.filter((t) => t.id === parent.id);

    expect(item.subtaskProgress).toBeNull();
  });

  it('gives a subtask its parent, and a top-level task none', () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });

    const items = tasks.listTasks().items;

    expect(items.find((t) => t.id === sub.id)?.parentTask).toEqual({
      id: parent.id,
      title: 'Parent',
      status: TaskStatus.IN_PROGRESS,
    });
    expect(items.find((t) => t.id === parent.id)?.parentTask).toBeNull();
  });

  it('gives a task its project and its linked note', () => {
    const task = tasks.createTask({
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });

    const [item] = tasks.listTasks().items.filter((t) => t.id === task.id);

    expect(item.project).toEqual({ id: FAKE_PROJECT_ID, title: 'Fake Project', color: null });
    expect(item.link).toEqual({ type: 'note', id: FAKE_NOTE_ID, title: 'Fake Note' });
  });

  it("gives a task its linked event, in the event's own colour", () => {
    const event = new EventService(db).createEvent({
      title: 'Mitchell/Jesse 1:1',
      startAt: TOMORROW,
      endAt: TOMORROW,
      color: '#22c55e',
    });
    const task = tasks.createTask({
      title: 'Prep',
      dueDate: TOMORROW_DAY,
      linkedEventId: event.id,
    });

    const [item] = tasks.listTasks().items.filter((t) => t.id === task.id);

    expect(item.link).toMatchObject({
      type: 'event',
      id: event.id,
      title: 'Mitchell/Jesse 1:1',
      color: '#22c55e',
    });
  });

  it('leaves out a linked note that is archived', async () => {
    const task = tasks.createTask({
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    archive.archiveNote(FAKE_NOTE_ID);

    const [item] = tasks.listTasks().items.filter((t) => t.id === task.id);

    expect(item.link).toBeNull();
  });

  it('fills the same details on subtasks, without their parent', () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      linkedEventId: FAKE_EVENT_ID,
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    tasks.createSubtask(sub.id, { title: 'Grandchild', status: TaskStatus.COMPLETED });

    const [item] = tasks.listSubtasks(parent.id).items;

    expect(item.id).toBe(sub.id);
    expect(item.subtaskProgress).toEqual({ completed: 1, total: 1 });
    expect(item).not.toHaveProperty('parentTask');
    expect(item.project?.id).toBe(FAKE_PROJECT_ID);
    expect(item.link).toMatchObject({ type: 'event', id: FAKE_EVENT_ID, title: 'Fake Event' });
  });
});

describe('TaskService — updateTask', () => {
  it('updates the title', async () => {
    const task = tasks.createTask({ title: 'Old title', dueDate: TOMORROW_DAY });
    const updated = tasks.updateTask(task.id, { title: 'New title' });
    expect(updated.title).toBe('New title');
  });

  it('updates the description', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateTask(task.id, { description: 'Added description' });
    expect(updated.description).toBe('Added description');
  });

  it('updates the priority', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateTask(task.id, { priority: TaskPriority.HIGH });
    expect(updated.priority).toBe(TaskPriority.HIGH);
  });

  it('updates the dueDate', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateTask(task.id, { dueDate: NEXT_WEEK_DAY });
    expect(updated.dueDate).toBe(NEXT_WEEK_DAY);
  });

  it('updates the pullRequestUrl', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateTask(task.id, {
      pullRequestUrl: 'https://github.com/org/repo/pull/1',
    });
    expect(updated.pullRequestUrl).toBe('https://github.com/org/repo/pull/1');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => tasks.updateTask(generateId('task'), { title: 'Ghost' })).toThrow(NotFoundError);
  });
});

describe('TaskService — links to rows that are not there', () => {
  it('refuses a move to a project in the trash, or with no row, as not found', () => {
    const task = tasks.createTask({ title: 'Task' });
    archive.archiveProject(FAKE_PROJECT_ID);

    expect(() => tasks.updateProject(task.id, FAKE_PROJECT_ID)).toThrow(NotFoundError);
    // the foreign key's own answer was a raw SQLite error
    expect(() => tasks.updateProject(task.id, generateId('project'))).toThrow(NotFoundError);
    expect(tasks.getById(task.id).projectId).toBeNull();
  });

  it('refuses a link to a note in the trash, or with no row', async () => {
    const task = tasks.createTask({ title: 'Task' });
    archive.archiveNote(FAKE_NOTE_ID);

    expect(() => tasks.updateLinks(task.id, { linkedNoteId: FAKE_NOTE_ID })).toThrow(NotFoundError);
    expect(() => tasks.updateLinks(task.id, { linkedNoteId: generateId('note') })).toThrow(
      NotFoundError,
    );
  });

  it('keeps the project a task already has, though it is in the trash', () => {
    const task = tasks.createTask({ title: 'Task', projectId: FAKE_PROJECT_ID });
    archive.archiveProject(FAKE_PROJECT_ID);
    archive.restoreTask(task.id);

    expect(tasks.updateProject(task.id, FAKE_PROJECT_ID).projectId).toBe(FAKE_PROJECT_ID);
  });
});

describe('an update with nothing to set', () => {
  it('is refused as invalid input, for a task, a project and a note', async () => {
    const task = tasks.createTask({ title: 'Task' });
    const note = await notesService.createNote({ title: 'Note' });
    const projectService = new ProjectService(db, tasks);

    expect(() => tasks.updateTask(task.id, {})).toThrow(InvalidInputError);
    expect(() => projectService.updateProject(FAKE_PROJECT_ID, {})).toThrow(InvalidInputError);
    expect(() => notesService.updateNote(note.id, {})).toThrow(InvalidInputError);
    expect(() => notesService.updateNote(note.id, { title: undefined })).toThrow(InvalidInputError);
  });
});

describe('TaskService — updateStatus', () => {
  it('throws NotFoundError for an unknown id', async () => {
    expect(() => tasks.updateStatus(generateId('task'), TaskStatus.COMPLETED)).toThrow(
      NotFoundError,
    );
  });

  it('updates the task status', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateStatus(task.id, TaskStatus.IN_PROGRESS);
    expect(updated.status).toBe(TaskStatus.IN_PROGRESS);
  });

  it('sets completedAt when transitioning to COMPLETED', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const before = new Date();
    const updated = tasks.updateStatus(task.id, TaskStatus.COMPLETED);
    const after = new Date();
    expect(updated.completedAt).not.toBeNull();
    expect(updated.completedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(updated.completedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  // an Undo of reopening a task
  it('completes a task at the time given, for putting its status back', () => {
    const task = tasks.createTask({ title: 'Reopened' });
    const longAgo = new Date('2026-01-05T10:00:00.000Z');

    const updated = tasks.updateStatus(task.id, TaskStatus.COMPLETED, { completedAt: longAgo });

    expect(updated.completedAt).toEqual(longAgo);
  });

  it('refuses a completion time with another status, or in the future', () => {
    const task = tasks.createTask({ title: 'Task' });
    expect(() =>
      tasks.updateStatus(task.id, TaskStatus.IN_PROGRESS, { completedAt: new Date(0) }),
    ).toThrow(InvalidInputError);
    expect(() =>
      tasks.updateStatus(task.id, TaskStatus.COMPLETED, {
        completedAt: new Date(Date.now() + 60_000),
      }),
    ).toThrow(InvalidInputError);
    expect(tasks.getById(task.id).status).toBe(TaskStatus.NOT_STARTED);
  });

  it('keeps the time a task was completed when it is set to COMPLETED again', () => {
    const done = tasks.createTask({ title: 'Done long ago', status: TaskStatus.COMPLETED });
    const longAgo = new Date('2026-01-05T10:00:00.000Z');
    db.update(tasksTable).set({ completedAt: longAgo }).where(eq(tasksTable.id, done.id)).run();

    expect(tasks.updateStatus(done.id, TaskStatus.COMPLETED).completedAt).toEqual(longAgo);
  });

  it('clears completedAt when transitioning away from COMPLETED', async () => {
    const task = tasks.createTask({
      title: 'Task',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    expect(task.completedAt).not.toBeNull();
    const updated = tasks.updateStatus(task.id, TaskStatus.IN_PROGRESS);
    expect(updated.completedAt).toBeNull();
  });

  it('completedAt remains null when transitioning between non-COMPLETED statuses', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateStatus(task.id, TaskStatus.IN_PROGRESS);
    expect(updated.completedAt).toBeNull();
  });
});

describe('TaskService — updateProject', () => {
  it("updates the task's projectId", async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateProject(task.id, FAKE_PROJECT_ID);
    expect(updated.projectId).toBe(FAKE_PROJECT_ID);
  });

  it('removes the project when null is passed', async () => {
    const task = tasks.createTask({
      title: 'Task',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const updated = tasks.updateProject(task.id, null);
    expect(updated.projectId).toBeNull();
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() => tasks.updateProject(generateId('task'), FAKE_PROJECT_ID)).toThrow(NotFoundError);
  });

  it("moves a subtask to a project other than its parent's, leaving the parent as it was", async () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    expect(sub.projectId).toBe(FAKE_PROJECT_ID);

    const other = new ProjectService(db, new TaskService(db)).createProject({
      title: 'Other',
      dueDate: TOMORROW_DAY,
    });
    expect(tasks.updateProject(sub.id, other.id).projectId).toBe(other.id);
    expect(tasks.getById(parent.id).projectId).toBe(FAKE_PROJECT_ID);
    expect(tasks.updateProject(sub.id, null).projectId).toBeNull();
  });
});

describe('TaskService — updateLinks', () => {
  it('sets linkedNoteId on a task', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateLinks(task.id, { linkedNoteId: FAKE_NOTE_ID });
    expect(updated.linkedNoteId).toBe(FAKE_NOTE_ID);
    expect(updated.linkedEventId).toBeNull();
  });

  it('sets linkedEventId on a task', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const updated = tasks.updateLinks(task.id, { linkedEventId: FAKE_EVENT_ID });
    expect(updated.linkedEventId).toBe(FAKE_EVENT_ID);
    expect(updated.linkedNoteId).toBeNull();
  });

  it('clears both links when nulls are passed', async () => {
    const task = tasks.createTask({
      title: 'Task',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const updated = tasks.updateLinks(task.id, {
      linkedNoteId: null,
      linkedEventId: null,
    });
    expect(updated.linkedNoteId).toBeNull();
    expect(updated.linkedEventId).toBeNull();
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() => tasks.updateLinks(generateId('task'), { linkedNoteId: FAKE_NOTE_ID })).toThrow(
      NotFoundError,
    );
  });

  it('sets, changes and removes a subtask’s own link, leaving its parent’s', async () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    expect(sub.linkedNoteId).toBe(FAKE_NOTE_ID);

    expect(tasks.updateLinks(sub.id, { linkedEventId: FAKE_EVENT_ID })).toMatchObject({
      linkedEventId: FAKE_EVENT_ID,
      linkedNoteId: null,
    });
    expect(tasks.updateLinks(sub.id, {})).toMatchObject({
      linkedEventId: null,
      linkedNoteId: null,
    });
    expect(tasks.getById(parent.id).linkedNoteId).toBe(FAKE_NOTE_ID);
  });

  it("leaves a task's subtasks their own links when its link changes", async () => {
    const parent = tasks.createTask({
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const took = tasks.createSubtask(parent.id, { title: 'Took its parent’s' });
    const own = tasks.createSubtask(parent.id, { title: 'Own', linkedEventId: FAKE_EVENT_ID });
    const none = tasks.createSubtask(parent.id, { title: 'None', linkedNoteId: null });

    tasks.updateLinks(parent.id, {});

    expect(tasks.getById(took.id).linkedNoteId).toBe(FAKE_NOTE_ID);
    expect(tasks.getById(own.id).linkedEventId).toBe(FAKE_EVENT_ID);
    expect(tasks.getById(none.id)).toMatchObject({ linkedEventId: null, linkedNoteId: null });
  });

  it('throws when both linkedEventId and linkedNoteId are provided', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    expect(() =>
      tasks.updateLinks(task.id, {
        linkedEventId: FAKE_EVENT_ID,
        linkedNoteId: FAKE_NOTE_ID,
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message: expect.stringContaining('Tasks cannot be linked to both an event and a note'),
      }),
    );
  });
});

describe('TaskService — promoteSubtask', () => {
  it('sets parentTaskId to null, making the subtask a top-level task', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    const promoted = tasks.promoteSubtask(sub.id);
    expect(promoted.parentTaskId).toBeNull();
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() => tasks.promoteSubtask(generateId('task'))).toThrow(NotFoundError);
  });

  it('throws when the task is not a subtask', async () => {
    const task = tasks.createTask({ title: 'Top level', dueDate: TOMORROW_DAY });
    expect(() => tasks.promoteSubtask(task.id)).toThrow(
      expect.objectContaining({
        code: 'task_hierarchy',
        reason: 'not_subtask',
        message: expect.stringContaining('Task is not a subtask'),
      }),
    );
  });

  it('promoted task appears as a top-level task in listSubtasks', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    tasks.promoteSubtask(sub.id);
    const remaining = tasks.listSubtasks(parent.id).items;
    expect(remaining).toHaveLength(0);
  });
});

describe('TaskService — demoteTask', () => {
  it('throws when id and newParentId are the same', async () => {
    const task = tasks.createTask({ title: 'Self', dueDate: TOMORROW_DAY });
    expect(() => tasks.demoteTask(task.id, task.id)).toThrow(
      expect.objectContaining({
        code: 'task_hierarchy',
        reason: 'cycle',
        message: expect.stringContaining('Tasks cannot be their own parent'),
      }),
    );
  });

  it('demotes a task by setting its parentTaskId to newParentId', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const child = tasks.createTask({ title: 'Future child', dueDate: TOMORROW_DAY });
    const demoted = tasks.demoteTask(child.id, parent.id);
    expect(demoted.parentTaskId).toBe(parent.id);
  });

  it('throws NotFoundError when the task to demote does not exist', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    expect(() => tasks.demoteTask(generateId('task'), parent.id)).toThrow(NotFoundError);
  });

  it('throws NotFoundError when the new parent does not exist', async () => {
    const child = tasks.createTask({ title: 'Future child', dueDate: TOMORROW_DAY });
    expect(() => tasks.demoteTask(child.id, generateId('task'))).toThrow(NotFoundError);
  });

  it('demotes a task under a subtask', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    const child = tasks.createTask({ title: 'Future child', dueDate: TOMORROW_DAY });
    const demoted = tasks.demoteTask(child.id, sub.id);
    expect(demoted.parentTaskId).toBe(sub.id);
  });

  it('gives a demoted task its new parent’s project and link where it has none, and leaves its subtasks', async () => {
    const task = tasks.createTask({ title: 'Future child', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(task.id, { title: 'Sub' });
    const subSub = tasks.createSubtask(sub.id, { title: 'Sub sub' });
    const newParent = tasks.createTask({
      title: 'New parent',
      dueDate: NEXT_WEEK_DAY,
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const demoted = tasks.demoteTask(task.id, newParent.id);
    expect(demoted).toMatchObject({
      parentTaskId: newParent.id,
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
      // its due date is left as it was
      dueDate: TOMORROW_DAY,
    });
    for (const id of [sub.id, subSub.id]) {
      expect(tasks.getById(id)).toMatchObject({ projectId: null, linkedNoteId: null });
    }
    // the subtree keeps its own shape
    expect(tasks.getById(subSub.id).parentTaskId).toBe(sub.id);
  });

  it('keeps a demoted task’s own project and link', async () => {
    const other = new ProjectService(db, new TaskService(db)).createProject({ title: 'Other' });
    const task = tasks.createTask({
      title: 'Future child',
      projectId: other.id,
      linkedEventId: FAKE_EVENT_ID,
    });
    const newParent = tasks.createTask({
      title: 'New parent',
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });
    expect(tasks.demoteTask(task.id, newParent.id)).toMatchObject({
      parentTaskId: newParent.id,
      projectId: other.id,
      linkedEventId: FAKE_EVENT_ID,
      linkedNoteId: null,
    });
  });

  it('gives a demoted task nothing the subtask settings leave out', async () => {
    const configured = new TaskService(db, () => ({ project: false, link: false, dueDate: true }));
    const task = configured.createTask({ title: 'Future child' });
    const newParent = configured.createTask({
      title: 'New parent',
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });
    expect(configured.demoteTask(task.id, newParent.id)).toMatchObject({
      parentTaskId: newParent.id,
      projectId: null,
      linkedNoteId: null,
    });
  });

  it('throws when the new parent is in the task subtree', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(task.id, { title: 'Sub' });
    const subSub = tasks.createSubtask(sub.id, { title: 'Sub sub' });
    for (const id of [sub.id, subSub.id]) {
      expect(() => tasks.demoteTask(task.id, id)).toThrow(
        expect.objectContaining({
          code: 'task_hierarchy',
          reason: 'cycle',
          message: expect.stringContaining('Tasks cannot become a subtask of their own subtask'),
        }),
      );
    }
    expect(tasks.getById(task.id).parentTaskId).toBeNull();
  });
});

describe('ArchiveService — archiveTask', () => {
  it('sets archivedAt to a recent timestamp', async () => {
    const task = tasks.createTask({ title: 'To archive', dueDate: TOMORROW_DAY });
    const before = new Date();
    const archived = archive.archiveTask(task.id);
    const after = new Date();
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.archivedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(archived.archivedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('returns the updated task row', async () => {
    const task = tasks.createTask({ title: 'Archivable', dueDate: TOMORROW_DAY });
    const result = archive.archiveTask(task.id);
    expect(result.id).toBe(task.id);
    expect(result.title).toBe('Archivable');
  });

  it('archived task is no longer returned by TaskService.getById', async () => {
    const task = tasks.createTask({ title: 'Gone', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    expect(() => tasks.getById(task.id)).toThrow(NotFoundError);
  });

  it('archived task is excluded from TaskService.listTasks', async () => {
    const task = tasks.createTask({
      title: 'Gone',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    archive.archiveTask(task.id);
    const result = tasks.listTasks({ status: TaskStatus.IN_PROGRESS }).items;
    expect(result.map((t) => t.id)).not.toContain(task.id);
  });

  it('archived subtask is excluded from TaskService.listSubtasks', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    archive.archiveTask(sub.id);
    const result = tasks.listSubtasks(parent.id).items;
    expect(result).toHaveLength(0);
  });

  it('archives and restores subtasks at every depth', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    const subSub = tasks.createSubtask(sub.id, { title: 'Sub sub' });
    const unrelated = tasks.createTask({ title: 'Unrelated', dueDate: TOMORROW_DAY });
    archive.archiveTask(parent.id);
    expect(() => tasks.getById(sub.id)).toThrow(NotFoundError);
    expect(() => tasks.getById(subSub.id)).toThrow(NotFoundError);
    expect(tasks.getById(unrelated.id).archivedAt).toBeNull();

    archive.restoreTask(parent.id);
    expect(tasks.getById(subSub.id).archivedAt).toBeNull();
  });

  it('archives all subtasks when the parent task is archived', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub1 = tasks.createSubtask(parent.id, { title: 'Sub 1' });
    const sub2 = tasks.createSubtask(parent.id, { title: 'Sub 2' });
    archive.archiveTask(parent.id);
    expect(() => tasks.getById(sub1.id)).toThrow(NotFoundError);
    expect(() => tasks.getById(sub2.id)).toThrow(NotFoundError);
    expect(tasks.listSubtasks(parent.id).items).toHaveLength(0);
  });

  it('does not overwrite archivedAt of already-archived subtasks', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Pre-archived sub' });
    const archivedSub = archive.archiveTask(sub.id);
    const originalArchivedAt = archivedSub.archivedAt!.getTime();
    archive.archiveTask(parent.id);
    const row = db.select().from(tasksTable).where(eq(tasksTable.id, sub.id)).get()!;
    expect(row.archivedAt!.getTime()).toBe(originalArchivedAt);
  });

  it("archives the task's linked note", async () => {
    const task = tasks.createTask({ title: 'Has a note', dueDate: TOMORROW_DAY });
    const note = await notesService.createNote({ linkedTaskId: task.id });
    archive.archiveTask(task.id);
    expect(() => notesService.getById(note.id)).toThrow(NotFoundError);
  });

  it('does not archive notes linked to a different task', async () => {
    const taskA = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const taskB = tasks.createTask({ title: 'B', dueDate: TOMORROW_DAY });
    const noteB = await notesService.createNote({ linkedTaskId: taskB.id });
    archive.archiveTask(taskA.id);
    expect(notesService.getById(noteB.id)).toMatchObject({ id: noteB.id });
  });

  it("archives a subtask's own linked note when the parent is archived", async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    const subNote = await notesService.createNote({ linkedTaskId: sub.id });
    archive.archiveTask(parent.id);
    expect(() => notesService.getById(subNote.id)).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() => archive.archiveTask(generateId('task'))).toThrow(NotFoundError);
  });

  it('throws AlreadyArchivedError when the task is already archived', async () => {
    const task = tasks.createTask({ title: 'Archive me once', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    expect(() => archive.archiveTask(task.id)).toThrow(AlreadyArchivedError);
  });
});

describe('ArchiveService — restoreTask', () => {
  it('sets archivedAt back to null', async () => {
    const task = tasks.createTask({ title: 'Restore me', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    const restored = archive.restoreTask(task.id);
    expect(restored.archivedAt).toBeNull();
  });

  it('returns the updated task row', async () => {
    const task = tasks.createTask({ title: 'Restore me', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    const result = archive.restoreTask(task.id);
    expect(result.id).toBe(task.id);
  });

  it('restored task is visible via TaskService.getById', async () => {
    const task = tasks.createTask({ title: 'Restored', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    archive.restoreTask(task.id);
    const found = tasks.getById(task.id);
    expect(found.id).toBe(task.id);
  });

  it('restored task appears in TaskService.listTasks', async () => {
    const task = tasks.createTask({
      title: 'Restored',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    archive.archiveTask(task.id);
    archive.restoreTask(task.id);
    const result = tasks.listTasks({ status: TaskStatus.IN_PROGRESS }).items;
    expect(result.map((t) => t.id)).toContain(task.id);
  });

  it('restored subtask reappears in TaskService.listSubtasks', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    archive.archiveTask(sub.id);
    archive.restoreTask(sub.id);
    const result = tasks.listSubtasks(parent.id).items;
    expect(result.map((t) => t.id)).toContain(sub.id);
  });

  it('restores all subtasks when the parent task is restored', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub1 = tasks.createSubtask(parent.id, { title: 'Sub 1' });
    const sub2 = tasks.createSubtask(parent.id, { title: 'Sub 2' });
    archive.archiveTask(parent.id);
    archive.restoreTask(parent.id);
    const subtasks = tasks.listSubtasks(parent.id).items;
    const ids = subtasks.map((t) => t.id);
    expect(ids).toContain(sub1.id);
    expect(ids).toContain(sub2.id);
  });

  it("restores the task's linked note", async () => {
    const task = tasks.createTask({ title: 'Has a note', dueDate: TOMORROW_DAY });
    const note = await notesService.createNote({ linkedTaskId: task.id });
    archive.archiveTask(task.id);
    archive.restoreTask(task.id);
    expect(notesService.getById(note.id)).toMatchObject({ id: note.id });
  });

  it("restores a subtask's own linked note when the parent is restored", async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    const subNote = await notesService.createNote({ linkedTaskId: sub.id });
    archive.archiveTask(parent.id);
    archive.restoreTask(parent.id);
    expect(notesService.getById(subNote.id)).toMatchObject({ id: subNote.id });
  });

  it('does not restore notes linked to a different task', async () => {
    const taskA = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const taskB = tasks.createTask({ title: 'B', dueDate: TOMORROW_DAY });
    const noteB = await notesService.createNote({ linkedTaskId: taskB.id });
    archive.archiveNote(noteB.id);
    archive.archiveTask(taskA.id);
    archive.restoreTask(taskA.id);
    expect(() => notesService.getById(noteB.id)).toThrow(NotFoundError);
  });

  it('leaves a subtask trashed on its own before the parent in the trash', async () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const earlier = tasks.createSubtask(parent.id, { title: 'Trashed first' });
    const withIt = tasks.createSubtask(parent.id, { title: 'Went with it' });
    archive.archiveTask(earlier.id);
    // a minute before the parent, so its time differs from the parent's
    db.update(tasksTable)
      .set({ archivedAt: new Date(Date.now() - 60_000) })
      .where(eq(tasksTable.id, earlier.id))
      .run();
    archive.archiveTask(parent.id);
    archive.restoreTask(parent.id);
    expect(tasks.listSubtasks(parent.id).items.map((t) => t.id)).toEqual([withIt.id]);
    expect(tasks.getById(earlier.id, { includeArchived: true }).archivedAt).not.toBeNull();
  });

  it('leaves a task note trashed on its own before the task in the trash', async () => {
    const task = tasks.createTask({ title: 'Has a note', dueDate: TOMORROW_DAY });
    const note = await notesService.createNote({ linkedTaskId: task.id });
    archive.archiveNote(note.id);
    db.update(notesTable)
      .set({ archivedAt: new Date(Date.now() - 60_000) })
      .where(eq(notesTable.id, note.id))
      .run();
    archive.archiveTask(task.id);
    archive.restoreTask(task.id);
    expect(notesService.getById(note.id, { includeArchived: true }).archivedAt).not.toBeNull();
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() => archive.restoreTask(generateId('task'))).toThrow(NotFoundError);
  });

  it('throws NotArchivedError when the task is not archived', async () => {
    const task = tasks.createTask({ title: 'Never archived', dueDate: TOMORROW_DAY });
    expect(() => archive.restoreTask(task.id)).toThrow(NotArchivedError);
  });
});

describe('TaskService — cursor pagination', () => {
  async function seed(n: number) {
    const created = [];
    for (let i = 0; i < n; i++) {
      created.push(
        tasks.createTask({
          title: `T${i}`,
          dueDate: TOMORROW_DAY,
          priority: ((i % 3) + 1) as SettablePriority,
        }),
      );
    }
    return created;
  }

  async function collect(
    sort: Parameters<TaskService['listTasks']>[1],
    limit: number,
    filter: Parameters<TaskService['listTasks']>[0] = {},
  ) {
    const ids: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = tasks.listTasks(filter, sort, { limit, cursor });
      expect(page.items.length).toBeLessThanOrEqual(limit);
      ids.push(...page.items.map((t) => t.id));
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor);
    return { ids, pages };
  }

  it('returns a null nextCursor when everything fits in one page', async () => {
    await seed(3);
    const page = tasks.listTasks();
    expect(page.items).toHaveLength(3);
    expect(page.nextCursor).toBeNull();
  });

  it('pages through all tasks exactly once with no duplicates (default sort, ties on createdAt)', async () => {
    const created = await seed(7);
    const { ids, pages } = await collect({ sortBy: 'createdAt' }, 3);
    expect(pages).toBe(3);
    expect(ids).toEqual(created.map((t) => t.id).reverse());
  });

  it('paginated order matches the unpaginated order for every sort and direction', async () => {
    await seed(8);
    for (const sortBy of ['priority', 'dueDate', 'status', 'createdAt', 'updatedAt'] as const) {
      for (const direction of ['asc', 'desc'] as const) {
        const full = tasks.listTasks({}, { sortBy, direction }, { limit: 200 }).items;
        const { ids } = await collect({ sortBy, direction }, 3);
        expect(ids).toEqual(full.map((t) => t.id));
      }
    }
  });

  it('paginates ties on a low-cardinality column (priority) without skipping or repeating', async () => {
    await seed(9);
    const { ids } = await collect({ sortBy: 'priority', direction: 'asc' }, 2);
    expect(new Set(ids).size).toBe(9);
  });

  it('respects filters across pages', async () => {
    await seed(5);
    tasks.createTask({ title: 'done', dueDate: TOMORROW_DAY, status: TaskStatus.COMPLETED });
    const { ids } = await collect({ sortBy: 'createdAt' }, 2, { status: TaskStatus.NOT_STARTED });
    expect(ids).toHaveLength(5);
  });

  it('a task created between page requests does not cause duplicates or skips', async () => {
    const created = await seed(4);
    const first = tasks.listTasks({}, { sortBy: 'createdAt' }, { limit: 2 });
    tasks.createTask({ title: 'late', dueDate: TOMORROW_DAY });
    const second = tasks.listTasks(
      {},
      { sortBy: 'createdAt' },
      { limit: 2, cursor: first.nextCursor! },
    );
    const ids = [...first.items, ...second.items].map((t) => t.id);
    expect(ids).toEqual(created.map((t) => t.id).reverse());
  });

  it('a task archived between page requests is not returned, others are unaffected', async () => {
    const created = await seed(4);
    const first = tasks.listTasks({}, { sortBy: 'createdAt' }, { limit: 2 });
    archive.archiveTask(created[0].id);
    const second = tasks.listTasks(
      {},
      { sortBy: 'createdAt' },
      { limit: 2, cursor: first.nextCursor! },
    );
    expect(second.items.map((t) => t.id)).toEqual([created[1].id]);
    expect(second.nextCursor).toBeNull();
  });

  it('clamps limit to the maximum and rejects invalid limits', async () => {
    await seed(1);
    expect(() => tasks.listTasks({}, undefined, { limit: 0 })).toThrow(RangeError);
    const page = tasks.listTasks({}, undefined, { limit: 100_000 });
    expect(page.items).toHaveLength(1);
  });

  it('rejects garbage cursors and cursors from a different sort', async () => {
    await seed(3);
    expect(() => tasks.listTasks({}, undefined, { cursor: 'garbage' })).toThrow(InvalidCursorError);
    const page = tasks.listTasks({}, { sortBy: 'createdAt' }, { limit: 1 });
    expect(() => tasks.listTasks({}, { sortBy: 'priority' }, { cursor: page.nextCursor! })).toThrow(
      InvalidCursorError,
    );
  });

  it('listSubtasks paginates', async () => {
    const parent = tasks.createTask({ title: 'P', dueDate: TOMORROW_DAY });
    const subs = [];
    for (let i = 0; i < 5; i++) subs.push(tasks.createSubtask(parent.id, { title: `S${i}` }));
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = tasks.listSubtasks(parent.id, { limit: 2, cursor });
      ids.push(...page.items.map((t) => t.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(ids).toEqual(subs.map((t) => t.id).reverse());
  });
});

describe('TaskService — undated tasks', () => {
  // created without one, as the create dialog and quick capture allow
  async function undated(title: string) {
    return tasks.createTask({ title });
  }

  async function dated(title: string, dueDate: DateString) {
    return tasks.createTask({ title, dueDate });
  }

  async function collect(direction: 'asc' | 'desc', limit: number) {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = tasks.listTasks({}, { sortBy: 'dueDate', direction }, { limit, cursor });
      ids.push(...page.items.map((t) => t.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return ids;
  }

  /** dated tasks by (dueDate, id) in `direction`, then undated tasks by id in `direction` */
  function expectedOrder(
    all: { id: string; dueDate: string | null }[],
    direction: 'asc' | 'desc',
  ): string[] {
    const sign = direction === 'asc' ? 1 : -1;
    const byId = (a: { id: string }, b: { id: string }) => sign * (a.id < b.id ? -1 : 1);
    const withDate = all
      .filter((t) => t.dueDate !== null)
      .sort((a, b) => sign * a.dueDate!.localeCompare(b.dueDate!) || byId(a, b));
    const withoutDate = all.filter((t) => t.dueDate === null).sort(byId);
    return [...withDate, ...withoutDate].map((t) => t.id);
  }

  async function seedMixed() {
    // interleave creation so ids of dated and undated tasks are mixed, with ties on dueDate
    const all = [];
    for (let i = 0; i < 4; i++) {
      all.push(await dated(`D${i}`, i % 2 ? TOMORROW_DAY : NEXT_WEEK_DAY));
      all.push(await undated(`U${i}`));
    }
    all.push(await dated('D4', YESTERDAY_DAY));
    return all;
  }

  it('reads back a null dueDate', async () => {
    const task = await undated('No date');
    expect(tasks.getById(task.id).dueDate).toBeNull();
  });

  it.each(['asc', 'desc'] as const)(
    'sorts undated tasks last when sorting by dueDate %s',
    async (direction) => {
      const all = await seedMixed();
      const page = tasks.listTasks({}, { sortBy: 'dueDate', direction }, { limit: 200 });
      expect(page.items.map((t) => t.id)).toEqual(expectedOrder(all, direction));
    },
  );

  it.each(['asc', 'desc'] as const)(
    'pages %s across the dated/undated boundary without skipping or repeating',
    async (direction) => {
      const all = await seedMixed();
      // every limit puts the boundary, and a null cursor, at a different place in a page
      for (const limit of [1, 2, 3, 4]) {
        expect(await collect(direction, limit)).toEqual(expectedOrder(all, direction));
      }
    },
  );

  it.each(['asc', 'desc'] as const)(
    'resumes %s from a cursor whose last value is null',
    async (direction) => {
      await dated('D', TOMORROW_DAY);
      const nulls = [await undated('U0'), await undated('U1'), await undated('U2')];
      const nullIds = nulls.map((t) => t.id).sort();
      if (direction === 'desc') nullIds.reverse();

      // page 1 ends on the dated task, page 2 on the first undated one
      const first = tasks.listTasks({}, { sortBy: 'dueDate', direction }, { limit: 1 });
      const second = tasks.listTasks(
        {},
        { sortBy: 'dueDate', direction },
        { limit: 1, cursor: first.nextCursor! },
      );
      expect(second.items.map((t) => t.id)).toEqual([nullIds[0]]);

      const rest = tasks.listTasks(
        {},
        { sortBy: 'dueDate', direction },
        { limit: 10, cursor: second.nextCursor! },
      );
      expect(rest.items.map((t) => t.id)).toEqual(nullIds.slice(1));
      expect(rest.nextCursor).toBeNull();
    },
  );

  it('pages undated tasks under other sorts as before', async () => {
    const all = await seedMixed();
    const page = tasks.listTasks({}, { sortBy: 'createdAt', direction: 'asc' }, { limit: 200 });
    expect(page.items.map((t) => t.id)).toEqual(all.map((t) => t.id));
  });

  it('excludes undated tasks from dueBefore, dueAfter and dueOn', async () => {
    const before = await dated('Yesterday', YESTERDAY_DAY);
    const after = await dated('Next week', NEXT_WEEK_DAY);
    const on = await dated('Tomorrow', TOMORROW_DAY);
    await undated('No date');

    const ids = async (filter: Parameters<TaskService['listTasks']>[0]) =>
      tasks.listTasks(filter, undefined, { limit: 200 }).items.map((t) => t.id);

    expect(await ids({ dueBefore: toDateString(new Date()) })).toEqual([before.id]);
    expect(await ids({ dueAfter: TOMORROW_DAY })).toEqual([after.id]);
    expect(await ids({ dueOn: TOMORROW_DAY })).toEqual([on.id]);
  });

  it('filter.upcoming returns the open tasks due after today', async () => {
    const today = toDateString(new Date());
    const tomorrow = await dated('Tomorrow', TOMORROW_DAY);
    const nextWeek = await dated('Next week', NEXT_WEEK_DAY);
    await dated('Today', today);
    await dated('Yesterday', YESTERDAY_DAY);
    await undated('No date');
    const done = await dated('Done next week', NEXT_WEEK_DAY);
    tasks.updateStatus(done.id, TaskStatus.COMPLETED);
    const cancelled = await dated('Cancelled tomorrow', TOMORROW_DAY);
    tasks.updateStatus(cancelled.id, TaskStatus.CANCELLED);

    const ids = (filter: Parameters<TaskService['listTasks']>[0]) =>
      tasks
        .listTasks(filter, { sortBy: 'dueDate', direction: 'asc' }, { limit: 200 })
        .items.map((t) => t.id);

    expect(ids({ upcoming: { today } })).toEqual([tomorrow.id, nextWeek.id]);
    // a due filter narrows it rather than replacing its bound: "this week" starts yesterday
    expect(ids({ upcoming: { today }, dueAfter: YESTERDAY_DAY, dueBefore: NEXT_WEEK_DAY })).toEqual(
      [tomorrow.id],
    );
  });

  it('counts with the same filters it lists with: upcoming, and several statuses', async () => {
    const today = toDateString(new Date());
    await dated('Tomorrow', TOMORROW_DAY);
    await dated('Next week', NEXT_WEEK_DAY);
    await dated('Today', today);
    const done = await dated('Done next week', NEXT_WEEK_DAY);
    tasks.updateStatus(done.id, TaskStatus.COMPLETED);
    const started = await dated('Started tomorrow', TOMORROW_DAY);
    tasks.updateStatus(started.id, TaskStatus.IN_PROGRESS);

    const listed = (filter: Parameters<TaskService['listTasks']>[0]) =>
      tasks.listTasks(filter, undefined, { limit: 200 }).items.length;
    for (const filter of [
      { upcoming: { today } },
      { status: [TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED] },
      { upcoming: { today }, status: [TaskStatus.IN_PROGRESS] },
    ]) {
      expect(tasks.countTasks(filter)).toBe(listed(filter));
    }
    expect(tasks.countTasks({ upcoming: { today } })).toBe(3);
    expect(tasks.countTasks({ upcoming: { today }, status: [TaskStatus.IN_PROGRESS] })).toBe(1);
  });

  it('filter.status takes several statuses', async () => {
    const started = tasks.createTask({ title: 'Started', status: TaskStatus.IN_PROGRESS });
    const done = tasks.createTask({ title: 'Done', status: TaskStatus.COMPLETED });
    tasks.createTask({ title: 'Not started', status: TaskStatus.NOT_STARTED });
    const ids = tasks
      .listTasks({ status: [TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED] }, undefined, {
        limit: 200,
      })
      .items.map((t) => t.id);
    expect(ids.sort()).toEqual([started.id, done.id].sort());
    expect(tasks.listTasks({ status: [] }).items).toEqual([]);
  });

  it('filter.noDueDate returns only the undated tasks', async () => {
    await dated('Tomorrow', TOMORROW_DAY);
    const none = await undated('No date');
    const ids = tasks.listTasks({ noDueDate: true }, undefined, { limit: 200 }).items;
    expect(ids.map((t) => t.id)).toEqual([none.id]);
  });

  it('createSubtask under an undated parent, given no due date, has none', async () => {
    const parent = await undated('Undated parent');
    expect(tasks.createSubtask(parent.id, { title: 'Sub' }).dueDate).toBeNull();
  });

  it('createSubtask under an undated parent uses its own due date', async () => {
    const parent = await undated('Undated parent');
    const sub = tasks.createSubtask(parent.id, { title: 'Sub', dueDate: NEXT_WEEK_DAY });
    expect(sub.dueDate).toBe(NEXT_WEEK_DAY);
  });
});

describe('TaskService — cancelled tasks', () => {
  it('moves to CANCELLED and back, with completedAt null throughout', async () => {
    const task = tasks.createTask({ title: 'Task', dueDate: TOMORROW_DAY });
    expect(task.completedAt).toBeNull();

    const cancelled = tasks.updateStatus(task.id, TaskStatus.CANCELLED);
    expect(cancelled.status).toBe(TaskStatus.CANCELLED);
    expect(cancelled.completedAt).toBeNull();

    const reopened = tasks.updateStatus(task.id, TaskStatus.IN_PROGRESS);
    expect(reopened.status).toBe(TaskStatus.IN_PROGRESS);
    expect(reopened.completedAt).toBeNull();
  });

  it('clears completedAt when a completed task is cancelled', async () => {
    const task = tasks.createTask({
      title: 'Task',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    expect(task.completedAt).not.toBeNull();
    const cancelled = tasks.updateStatus(task.id, TaskStatus.CANCELLED);
    expect(cancelled.completedAt).toBeNull();
  });

  it('createTask with CANCELLED leaves completedAt null', async () => {
    const task = tasks.createTask({
      title: 'Task',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.CANCELLED,
    });
    expect(task.status).toBe(TaskStatus.CANCELLED);
    expect(task.completedAt).toBeNull();
  });

  it('listTasks({ status: CANCELLED }) returns only cancelled tasks', async () => {
    tasks.createTask({ title: 'Not started', dueDate: TOMORROW_DAY });
    tasks.createTask({
      title: 'Completed',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const cancelled = tasks.createTask({
      title: 'Cancelled',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.CANCELLED,
    });

    const page = tasks.listTasks({ status: TaskStatus.CANCELLED });
    expect(page.items.map((t) => t.id)).toEqual([cancelled.id]);
  });

  it('excludeClosed hides completed and cancelled tasks together', async () => {
    const notStarted = tasks.createTask({ title: 'Not started', dueDate: TOMORROW_DAY });
    const inProgress = tasks.createTask({
      title: 'In progress',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    tasks.createTask({ title: 'Completed', dueDate: TOMORROW_DAY, status: TaskStatus.COMPLETED });
    tasks.createTask({ title: 'Cancelled', dueDate: TOMORROW_DAY, status: TaskStatus.CANCELLED });

    const page = tasks.listTasks({ excludeClosed: true });
    expect(page.items.map((t) => t.id).sort()).toEqual([notStarted.id, inProgress.id].sort());
    // and onlyClosed keeps just those two
    expect(
      tasks
        .listTasks({ onlyClosed: true })
        .items.map((t) => t.title)
        .sort(),
    ).toEqual(['Cancelled', 'Completed']);
  });

  it('sorts cancelled tasks after completed ones by status', async () => {
    const cancelled = tasks.createTask({
      title: 'Cancelled',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.CANCELLED,
    });
    const completed = tasks.createTask({
      title: 'Completed',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const notStarted = tasks.createTask({ title: 'Not started', dueDate: TOMORROW_DAY });

    const page = tasks.listTasks({}, { sortBy: 'status', direction: 'asc' });
    expect(page.items.map((t) => t.id)).toEqual([notStarted.id, completed.id, cancelled.id]);
  });
});

describe('TaskService — onChange', () => {
  it('sends every write with the row as written', async () => {
    const changes: TaskChange[] = [];
    tasks.onChange((change) => changes.push(change));

    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const other = tasks.createTask({ title: 'Other', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });
    tasks.updateTask(parent.id, { title: 'Renamed' });
    tasks.updateStatus(parent.id, TaskStatus.IN_PROGRESS);
    tasks.updateProject(parent.id, FAKE_PROJECT_ID);
    tasks.updateLinks(parent.id, { linkedNoteId: FAKE_NOTE_ID });
    tasks.promoteSubtask(sub.id);
    tasks.demoteTask(sub.id, other.id);

    expect(changes.map((c) => [c.type, c.type !== 'deleted' && c.task.id])).toEqual([
      ['created', parent.id],
      ['created', other.id],
      ['created', sub.id],
      ['updated', parent.id],
      ['updated', parent.id],
      ['updated', parent.id],
      ['updated', parent.id],
      ['updated', sub.id],
      ['updated', sub.id],
    ]);
    expect(changes[3]).toMatchObject({ task: { title: 'Renamed' } });
    expect(changes[8]).toMatchObject({ task: { parentTaskId: other.id } });
  });

  it('sends nothing for a write that changed no row', async () => {
    const listener = vi.fn();
    tasks.onChange(listener);

    expect(() => tasks.updateTask(generateId('task'), { title: 'Missing' })).toThrow(NotFoundError);

    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps the write and the other listeners when a listener throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const listener = vi.fn();
    tasks.onChange(() => {
      throw new Error('boom');
    });
    tasks.onChange(listener);

    const task = tasks.createTask({ title: 'Kept', dueDate: TOMORROW_DAY });

    expect(tasks.getById(task.id)).toMatchObject({ title: 'Kept' });
    expect(listener).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('stops sending to an unsubscribed listener', async () => {
    const listener = vi.fn();
    const unsubscribe = tasks.onChange(listener);
    unsubscribe();

    tasks.createTask({ title: 'Unheard', dueDate: TOMORROW_DAY });

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('TaskService — clearing fields', () => {
  it('creates a task without a due date, left out or null', () => {
    expect(tasks.createTask({ title: 'Left out' }).dueDate).toBeNull();
    expect(tasks.createTask({ title: 'Null', dueDate: null }).dueDate).toBeNull();
  });

  it('clears the nullable fields with null, keeping the ones left out', () => {
    const task = tasks.createTask({
      title: 'Full',
      description: 'Notes',
      startDate: YESTERDAY_DAY,
      dueDate: TOMORROW_DAY,
      pullRequestUrl: 'https://github.com/acme/app/pull/1',
      priority: TaskPriority.HIGH,
    });

    const cleared = tasks.updateTask(task.id, {
      description: null,
      startDate: null,
      dueDate: null,
      pullRequestUrl: null,
    });

    expect(cleared).toMatchObject({
      title: 'Full',
      priority: TaskPriority.HIGH,
      description: null,
      startDate: null,
      dueDate: null,
      pullRequestUrl: null,
    });
    expect(tasks.getById(task.id)).toMatchObject({ dueDate: null, startDate: null });
  });

  it('clears the due date alone, leaving a start date after nothing (no date order is enforced)', () => {
    const task = tasks.createTask({
      title: 'Dated',
      startDate: TOMORROW_DAY,
      dueDate: NEXT_WEEK_DAY,
    });
    expect(tasks.updateTask(task.id, { dueDate: null })).toMatchObject({
      startDate: TOMORROW_DAY,
      dueDate: null,
    });
  });

  it('lists a cleared task with the undated ones: last by due date, and out of due filters', () => {
    const cleared = tasks.createTask({ title: 'Cleared', dueDate: YESTERDAY_DAY });
    const dated = tasks.createTask({ title: 'Dated', dueDate: TOMORROW_DAY });
    tasks.updateTask(cleared.id, { dueDate: null });

    for (const direction of ['asc', 'desc'] as const) {
      const ids = tasks.listTasks({}, { sortBy: 'dueDate', direction }).items.map((t) => t.id);
      expect(ids).toEqual([dated.id, cleared.id]);
    }
    expect(tasks.listTasks({ dueBefore: NEXT_WEEK_DAY }).items.map((t) => t.id)).toEqual([
      dated.id,
    ]);
  });
});

describe('TaskService — updateTasks', () => {
  it('keeps the time a task already completed was completed, and stamps the others', () => {
    const done = tasks.createTask({ title: 'Done long ago', status: TaskStatus.COMPLETED });
    const longAgo = new Date('2026-01-05T10:00:00.000Z');
    db.update(tasksTable).set({ completedAt: longAgo }).where(eq(tasksTable.id, done.id)).run();
    const open = tasks.createTask({ title: 'Open' });

    const before = Date.now();
    tasks.updateTasks([done.id, open.id], { status: TaskStatus.COMPLETED });

    expect(tasks.getById(done.id).completedAt).toEqual(longAgo);
    expect(tasks.getById(open.id).completedAt!.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('sets each field of the patch on every task, keeping the others', () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY, priority: TaskPriority.LOW });
    const b = tasks.createTask({ title: 'B', priority: TaskPriority.MEDIUM });

    const updated = tasks.updateTasks([a.id, b.id], {
      priority: TaskPriority.HIGH,
      dueDate: NEXT_WEEK_DAY,
      projectId: FAKE_PROJECT_ID,
    });

    expect(updated.map((t) => t.id)).toEqual([a.id, b.id]);
    for (const task of [tasks.getById(a.id), tasks.getById(b.id)]) {
      expect(task).toMatchObject({
        priority: TaskPriority.HIGH,
        dueDate: NEXT_WEEK_DAY,
        projectId: FAKE_PROJECT_ID,
        status: TaskStatus.NOT_STARTED,
        external: null,
      });
    }
    expect(tasks.getById(a.id).title).toBe('A');
  });

  it('clears the due date and project with null', () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY, projectId: FAKE_PROJECT_ID });
    const b = tasks.createTask({ title: 'B', dueDate: TOMORROW_DAY, projectId: FAKE_PROJECT_ID });

    tasks.updateTasks([a.id, b.id], { dueDate: null, projectId: null });

    expect(tasks.getByIds([a.id, b.id]).map((t) => [t.dueDate, t.projectId])).toEqual([
      [null, null],
      [null, null],
    ]);
  });

  it('sets completedAt with a completed status and clears it with any other', () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const b = tasks.createTask({ title: 'B', dueDate: TOMORROW_DAY, status: TaskStatus.COMPLETED });

    const completed = tasks.updateTasks([a.id, b.id], { status: TaskStatus.COMPLETED });
    expect(completed.every((t) => t.completedAt instanceof Date)).toBe(true);

    const cancelled = tasks.updateTasks([a.id, b.id], { status: TaskStatus.CANCELLED });
    expect(cancelled.map((t) => [t.status, t.completedAt])).toEqual([
      [TaskStatus.CANCELLED, null],
      [TaskStatus.CANCELLED, null],
    ]);
  });

  it("changes a subtask's priority and project like a top-level task's", () => {
    const parent = tasks.createTask({ title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = tasks.createSubtask(parent.id, { title: 'Sub' });

    expect(tasks.updateTasks([sub.id], { priority: TaskPriority.HIGH })[0].priority).toBe(
      TaskPriority.HIGH,
    );
    expect(tasks.updateTasks([sub.id], { projectId: FAKE_PROJECT_ID })[0].projectId).toBe(
      FAKE_PROJECT_ID,
    );
    expect(tasks.getById(parent.id).projectId).toBeNull();
  });

  it('fails as a whole for a missing or archived task, changing none', () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const archived = tasks.createTask({ title: 'Archived', dueDate: TOMORROW_DAY });
    archive.archiveTask(archived.id);
    const listener = vi.fn();
    tasks.onChange(listener);

    expect(() =>
      tasks.updateTasks([a.id, generateId('task')], { priority: TaskPriority.HIGH }),
    ).toThrow(NotFoundError);
    expect(() => tasks.updateTasks([a.id, archived.id], { priority: TaskPriority.HIGH })).toThrow(
      AlreadyArchivedError,
    );

    expect(tasks.getById(a.id).priority).toBe(TaskPriority.LOW);
    expect(listener).not.toHaveBeenCalled();
  });

  it('refuses a project that does not exist or is archived', () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const projectService = new ProjectService(db, new TaskService(db));
    const gone = projectService.createProject({ title: 'Gone' });
    archive.archiveProject(gone.id);

    expect(() => tasks.updateTasks([a.id], { projectId: generateId('project') })).toThrow(
      NotFoundError,
    );
    expect(() => tasks.updateTasks([a.id], { projectId: gone.id })).toThrow(NotFoundError);
    expect(tasks.getById(a.id).projectId).toBeNull();
  });

  it('refuses an empty patch, and returns nothing for no ids', () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    expect(() => tasks.updateTasks([a.id], {})).toThrow(InvalidInputError);
    expect(tasks.updateTasks([], { priority: TaskPriority.HIGH })).toEqual([]);
  });

  it('counts a repeated id once', () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    expect(tasks.updateTasks([a.id, a.id], { priority: TaskPriority.HIGH })).toHaveLength(1);
  });

  it('sends an updated per task, in order, inside the transaction', () => {
    const a = tasks.createTask({ title: 'A', dueDate: TOMORROW_DAY });
    const b = tasks.createTask({ title: 'B', dueDate: TOMORROW_DAY });
    const client = (db as typeof db & { $client: Database.Database }).$client;
    const sent: [string, string, boolean][] = [];
    tasks.onChange((change) => {
      if (change.type === 'updated') sent.push([change.type, change.task.id, client.inTransaction]);
    });

    tasks.updateTasks([b.id, a.id], { priority: TaskPriority.HIGH });

    expect(sent).toEqual([
      ['updated', b.id, true],
      ['updated', a.id, true],
    ]);
  });
});
