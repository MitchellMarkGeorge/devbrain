import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateId, ProjectId, NoteId, EventId } from '@common/ids';
import type { TaskChange } from '../../tasks';
import {
  convertTaskToProject,
  countTasks,
  createSubtask,
  createTask,
  createTaskTrees,
  deleteTask,
  demoteTask,
  getTask,
  getTasksByIds,
  listSubtasks,
  listTaskTree,
  listTasks,
  listTasksDueBetween,
  promoteSubtask,
  updateTask,
  updateTaskLinks,
  updateTaskProject,
  updateTaskStatus,
  updateTasks,
} from '../../tasks';
import type { TaskFilterOptions, TaskSortOptions } from '../../tasks/types';
import { listMentions } from '../../mentions';
import { search } from '../../search';
import { setSetting } from '../../settings';
import { createTimeBlock } from '../../time-blocks';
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
import { eq, sql } from 'drizzle-orm';
import { createDb, testScope } from '../utils';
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

// the setting for what a subtask takes from its parent
const INHERITS = 'settings.tasks.subtaskInheritanceRules';

let db: BetterSQLite3Database;
let scope: ReturnType<typeof testScope>;
let archive: ArchiveService;
let notesService: NoteService;
let workspacePath: string;

beforeEach(async () => {
  db = createDb();
  scope = testScope(db);
  archive = new ArchiveService(db);
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-tasks-service-'));
  notesService = new NoteService(db, workspacePath);

  const projectService = new ProjectService(scope);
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

describe('tasks — createTask', () => {
  it('creates a task and returns it with an assigned id', async () => {
    const task = createTask(scope, { title: 'Buy milk', dueDate: TOMORROW_DAY });
    expect(task.id).toBeTruthy();
    expect(task.title).toBe('Buy milk');
  });

  it('defaults status to NOT_STARTED', async () => {
    const task = createTask(scope, { title: 'Default status', dueDate: TOMORROW_DAY });
    expect(task.status).toBe(TaskStatus.NOT_STARTED);
  });

  it('defaults priority to LOW', async () => {
    const task = createTask(scope, { title: 'Default priority', dueDate: TOMORROW_DAY });
    expect(task.priority).toBe(TaskPriority.LOW);
  });

  it('accepts explicit status and priority overrides', async () => {
    const task = createTask(scope, {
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
    const task = createTask(scope, {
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
    const notStarted = createTask(scope, { title: 'Not started', dueDate: TOMORROW_DAY });
    const inProgress = createTask(scope, {
      title: 'In progress',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    expect(notStarted.completedAt).toBeNull();
    expect(inProgress.completedAt).toBeNull();
  });

  it('throws when both linkedEventId and linkedNoteId are provided', async () => {
    expect(() =>
      createTask(scope, {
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
    const task = createTask(scope, {
      title: 'Note task',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    expect(task.linkedNoteId).toBe(FAKE_NOTE_ID);
    expect(task.linkedEventId).toBeNull();
  });

  it('creates a task linked only to an event', async () => {
    const task = createTask(scope, {
      title: 'Event task',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_EVENT_ID,
    });
    expect(task.linkedEventId).toBe(FAKE_EVENT_ID);
    expect(task.linkedNoteId).toBeNull();
  });

  it('sets parentTaskId to null for top-level tasks', async () => {
    const task = createTask(scope, { title: 'Top level', dueDate: TOMORROW_DAY });
    expect(task.parentTaskId).toBeNull();
  });

  it('stores the provided description', async () => {
    const task = createTask(scope, {
      title: 'With description',
      dueDate: TOMORROW_DAY,
      description: 'Some notes',
    });
    expect(task.description).toBe('Some notes');
  });

  it('stores the provided projectId', async () => {
    const task = createTask(scope, {
      title: 'In project',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    expect(task.projectId).toBe(FAKE_PROJECT_ID);
  });
});

describe('tasks — createSubtask', () => {
  it('creates a subtask linked to the parent', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Subtask' });
    expect(sub.parentTaskId).toBe(parent.id);
  });

  it('throws NotFoundError when parent does not exist', async () => {
    expect(() => createSubtask(scope, generateId('task'), { title: 'Orphan' })).toThrow(
      NotFoundError,
    );
  });

  it('creates a subtask of a subtask, inheriting its context', async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const child = createSubtask(scope, parent.id, { title: 'Child' });
    const grandchild = createSubtask(scope, child.id, { title: 'Grandchild' });
    expect(grandchild.parentTaskId).toBe(child.id);
    expect(grandchild.projectId).toBe(FAKE_PROJECT_ID);
  });

  it("inherits the parent's dueDate when none is provided", async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    expect(sub.dueDate).toBe(parent.dueDate);
  });

  it('uses its own dueDate when one is provided', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub', dueDate: NEXT_WEEK_DAY });
    expect(sub.dueDate).toBe(NEXT_WEEK_DAY);
  });

  it('has no due date when given null, though its parent has one', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    expect(createSubtask(scope, parent.id, { title: 'Sub', dueDate: null }).dueDate).toBeNull();
  });

  it("inherits the parent's projectId", async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    expect(sub.projectId).toBe(FAKE_PROJECT_ID);
  });

  it("inherits the parent's linkedNoteId", async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    expect(sub.linkedNoteId).toBe(FAKE_NOTE_ID);
  });

  it("inherits the parent's linkedEventId", async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_EVENT_ID,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    expect(sub.linkedEventId).toBe(FAKE_EVENT_ID);
  });

  it("takes a project and a link of its own, or none, over its parent's", async () => {
    const other = new ProjectService(scope).createProject({ title: 'Other' });
    const parent = createTask(scope, {
      title: 'Parent',
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });

    const own = createSubtask(scope, parent.id, {
      title: 'Own',
      projectId: other.id,
      linkedEventId: FAKE_EVENT_ID,
    });
    expect(own).toMatchObject({
      projectId: other.id,
      linkedEventId: FAKE_EVENT_ID,
      linkedNoteId: null,
    });

    const none = createSubtask(scope, parent.id, {
      title: 'None',
      projectId: null,
      linkedNoteId: null,
    });
    expect(none).toMatchObject({ projectId: null, linkedEventId: null, linkedNoteId: null });
  });

  it('refuses a subtask linked to both an event and a note', async () => {
    const parent = createTask(scope, { title: 'Parent' });
    expect(() =>
      createSubtask(scope, parent.id, {
        title: 'Sub',
        linkedEventId: FAKE_EVENT_ID,
        linkedNoteId: FAKE_NOTE_ID,
      }),
    ).toThrow(InvalidInputError);
  });

  it('takes from its parent only what the subtask settings say', async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });

    setSetting(scope.app, `${INHERITS}.project`, false);
    expect(createSubtask(scope, parent.id, { title: 'No project' })).toMatchObject({
      projectId: null,
      linkedNoteId: FAKE_NOTE_ID,
      dueDate: TOMORROW_DAY,
    });

    // read at each write: a change applies to the next subtask
    setSetting(scope.app, `${INHERITS}.link`, false);
    setSetting(scope.app, `${INHERITS}.dueDate`, false);
    expect(createSubtask(scope, parent.id, { title: 'Nothing' })).toMatchObject({
      projectId: null,
      linkedNoteId: null,
      linkedEventId: null,
      dueDate: null,
    });
    // what it is given is its own either way
    expect(
      createSubtask(scope, parent.id, {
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
    const [, child] = createTaskTrees(scope, [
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
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, {
      title: 'Done sub',
      status: TaskStatus.COMPLETED,
    });
    expect(sub.completedAt).not.toBeNull();
  });

  it('defaults status and priority when not provided', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    expect(sub.status).toBe(TaskStatus.NOT_STARTED);
    expect(sub.priority).toBe(TaskPriority.LOW);
  });
});

describe('tasks — getTask', () => {
  it('returns the task for a valid id', async () => {
    const created = createTask(scope, { title: 'Find me', dueDate: TOMORROW_DAY });
    const found = getTask(db, created.id);
    expect(found.id).toBe(created.id);
    expect(found.title).toBe('Find me');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => getTask(db, generateId('task'))).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an archived task', async () => {
    const task = createTask(scope, { title: 'Soon archived', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    expect(() => getTask(db, task.id)).toThrow(NotFoundError);
  });

  it('returns the task with its list details: its project, whatever its status, and its parent', () => {
    const projects = new ProjectService(scope);
    const project = projects.createProject({
      title: 'Shipped',
      dueDate: TOMORROW_DAY,
      color: '#123456',
    });
    projects.updateStatus(project.id, ProjectStatus.COMPLETED);
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: project.id,
    });
    const subtask = createSubtask(scope, parent.id, { title: 'Child' });

    expect(getTask(db, subtask.id)).toMatchObject({
      id: subtask.id,
      project: { id: project.id, title: 'Shipped', color: '#123456' },
      parentTask: { id: parent.id, title: 'Parent' },
      external: null,
    });
  });

  it('reads an archived task only when asked to, and throws NotFoundError otherwise', () => {
    const task = createTask(scope, { title: 'Soon archived', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    expect(() => getTask(db, task.id)).toThrow(NotFoundError);
    expect(getTask(db, task.id, { includeArchived: true })).toMatchObject({ id: task.id });
    expect(() => getTask(db, generateId('task'))).toThrow(NotFoundError);
  });
});

describe('tasks — getTasksByIds', () => {
  it('returns all tasks matching the provided ids', async () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const b = createTask(scope, { title: 'B', dueDate: TOMORROW_DAY });
    createTask(scope, { title: 'C', dueDate: TOMORROW_DAY }); // not requested
    const result = getTasksByIds(db, [a.id, b.id]);
    expect(result).toHaveLength(2);
    const ids = result.map((t) => t.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
  });

  it('returns an empty array when none of the ids match', async () => {
    const result = getTasksByIds(db, [generateId('task'), generateId('task')]);
    expect(result).toHaveLength(0);
  });

  it('excludes archived tasks even when their id is requested', async () => {
    const task = createTask(scope, { title: 'Archived', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    const result = getTasksByIds(db, [task.id]);
    expect(result).toHaveLength(0);
  });
});

describe('tasks — listTasks', () => {
  it('returns all non-archived tasks regardless of status by default', async () => {
    const notStarted = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const inProgress = createTask(scope, {
      title: 'B',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const completed = createTask(scope, {
      title: 'C',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const archived = createTask(scope, { title: 'D', dueDate: TOMORROW_DAY });
    archive.archiveTask(archived.id);

    const result = listTasks(db).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(notStarted.id);
    expect(ids).toContain(inProgress.id);
    expect(ids).toContain(completed.id);
    expect(ids).not.toContain(archived.id);
  });

  it('filter.status returns only tasks with that status', async () => {
    createTask(scope, { title: 'Not started', dueDate: TOMORROW_DAY });
    const inProg = createTask(scope, {
      title: 'In progress',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { status: TaskStatus.IN_PROGRESS }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(inProg.id);
  });

  it('filter.notScheduledFrom leaves out tasks with time scheduled that has not ended', () => {
    const hour = 3_600_000;
    const now = new Date(2026, 5, 22, 12);
    const at = (hours: number) => new Date(now.getTime() + hours * hour);
    const none = createTask(scope, { title: 'No time' });
    const past = createTask(scope, { title: 'Time that ended' });
    createTimeBlock(scope, { taskId: past.id, startAt: at(-3), endAt: at(-2) });
    const running = createTask(scope, { title: 'Time running' });
    createTimeBlock(scope, { taskId: running.id, startAt: at(-1), endAt: at(1) });
    const coming = createTask(scope, { title: 'Time coming' });
    createTimeBlock(scope, { taskId: coming.id, startAt: at(-3), endAt: at(-2) });
    createTimeBlock(scope, { taskId: coming.id, startAt: at(24), endAt: at(25) });

    const ids = listTasks(db, { notScheduledFrom: now }).items.map((t) => t.id);
    expect(ids.sort()).toEqual([none.id, past.id].sort());
  });

  it('filter.scheduled keeps the tasks with time that has not ended, or the ones without', () => {
    const hour = 3_600_000;
    const at = (hours: number) => new Date(Date.now() + hours * hour);
    const none = createTask(scope, { title: 'No time' });
    const past = createTask(scope, { title: 'Time that ended' });
    createTimeBlock(scope, { taskId: past.id, startAt: at(-3), endAt: at(-2) });
    const running = createTask(scope, { title: 'Time running' });
    createTimeBlock(scope, { taskId: running.id, startAt: at(-1), endAt: at(1) });
    const coming = createTask(scope, { title: 'Time coming' });
    createTimeBlock(scope, { taskId: coming.id, startAt: at(24), endAt: at(25) });

    const ids = (scheduled: boolean) =>
      listTasks(db, { scheduled })
        .items.map((t) => t.id)
        .sort();
    expect(ids(true)).toEqual([running.id, coming.id].sort());
    expect(ids(false)).toEqual([none.id, past.id].sort());
  });

  it('filter.hasTaskNote keeps the tasks with a task note, or those without, one in the trash not counting', () => {
    const [noted, trashed, plain] = ['Noted', 'Trashed', 'Plain'].map((title) =>
      createTask(scope, { title }),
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
      listTasks(db, { hasTaskNote }).items.map((task) => task.id);
    expect(ids(true)).toEqual([noted.id]);
    expect(ids(false).sort()).toEqual([trashed.id, plain.id].sort());
  });

  it('filter.excludeSubtasks omits subtasks', async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    const result = listTasks(db, {
      excludeSubtasks: true,
      status: TaskStatus.IN_PROGRESS,
    }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(parent.id);
    expect(ids).not.toContain(sub.id);
  });

  it('filter.projectId=null returns tasks with no project', async () => {
    const withProject = createTask(scope, {
      title: 'With project',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const noProject = createTask(scope, {
      title: 'No project',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { projectId: null, status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(noProject.id);
    expect(ids).not.toContain(withProject.id);
  });

  it('filter.projectId=<id> returns tasks in that project', async () => {
    const inProject = createTask(scope, {
      title: 'In project',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, {
      title: 'No project',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { projectId: FAKE_PROJECT_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(inProject.id);
  });

  it('filter.noteId=null returns tasks not linked to any note', async () => {
    const linked = createTask(scope, {
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const unlinked = createTask(scope, {
      title: 'Unlinked',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { noteId: null, status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(unlinked.id);
    expect(ids).not.toContain(linked.id);
  });

  it('filter.noteId=<id> returns tasks linked to that note', async () => {
    const linked = createTask(scope, {
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, {
      title: 'Other',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_OTHER_NOTE_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { noteId: FAKE_NOTE_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(linked.id);
  });

  it('filter.eventId=null returns tasks not linked to any event', async () => {
    createTask(scope, {
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_EVENT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const unlinked = createTask(scope, {
      title: 'Unlinked',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { eventId: null, status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(unlinked.id);
  });

  it('filter.eventId=<id> returns tasks linked to that event', async () => {
    const linked = createTask(scope, {
      title: 'Event task',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_EVENT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, {
      title: 'Other event',
      dueDate: TOMORROW_DAY,
      linkedEventId: FAKE_OTHER_EVENT_ID,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { eventId: FAKE_EVENT_ID }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(linked.id);
  });

  it('filter.priority returns only tasks with that priority', async () => {
    const high = createTask(scope, {
      title: 'High',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.HIGH,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, {
      title: 'Low',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.LOW,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { priority: TaskPriority.HIGH }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(high.id);
  });

  it('filter.priority takes a list: the tasks with any of those priorities', () => {
    const make = (
      title: string,
      priority: TaskPriority.HIGH | TaskPriority.MEDIUM | TaskPriority.LOW,
    ) => createTask(scope, { title, dueDate: TOMORROW_DAY, priority });
    const high = make('High', TaskPriority.HIGH);
    const medium = make('Medium', TaskPriority.MEDIUM);
    const low = make('Low', TaskPriority.LOW);
    const idsFor = (priority: TaskPriority[]) =>
      listTasks(db, { priority })
        .items.map((task) => task.id)
        .sort();
    expect(idsFor([TaskPriority.HIGH, TaskPriority.MEDIUM])).toEqual([high.id, medium.id].sort());
    expect(idsFor([TaskPriority.LOW])).toEqual([low.id]);
    // an empty list asks for nothing
    expect(idsFor([])).toEqual([]);
  });

  it('filter.projectId takes a list, null among them being the tasks in no project', () => {
    const other = new ProjectService(scope).createProject({ title: 'Other' }).id;
    const inFake = createTask(scope, {
      title: 'Fake',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const inOther = createTask(scope, { title: 'Other', dueDate: TOMORROW_DAY, projectId: other });
    const inNone = createTask(scope, { title: 'None', dueDate: TOMORROW_DAY });
    const idsFor = (projectId: (ProjectId | null)[]) =>
      listTasks(db, { projectId })
        .items.map((task) => task.id)
        .sort();
    expect(idsFor([FAKE_PROJECT_ID, other])).toEqual([inFake.id, inOther.id].sort());
    expect(idsFor([other, null])).toEqual([inOther.id, inNone.id].sort());
    expect(idsFor([null])).toEqual([inNone.id]);
    // the tree reads the same filter
    expect(
      listTaskTree(db, { projectId: [other, null] })
        .items.map((task) => task.id)
        .sort(),
    ).toEqual([inOther.id, inNone.id].sort());
  });

  it('filter.priority finds the tasks with no priority (NONE is 0, not "no filter")', () => {
    const none = createTask(scope, { title: 'Synced, no priority', dueDate: TOMORROW_DAY });
    // only sync sets NONE; stand in for it with a direct write
    db.update(tasksTable)
      .set({ priority: TaskPriority.NONE })
      .where(eq(tasksTable.id, none.id))
      .run();
    createTask(scope, { title: 'Low', dueDate: TOMORROW_DAY, priority: TaskPriority.LOW });

    const result = listTasks(db, { priority: TaskPriority.NONE }).items;
    expect(result.map((task) => task.id)).toEqual([none.id]);
    // and it sorts below Low
    const sorted = listTasks(db, {}, { sortBy: 'priority', direction: 'asc' }).items;
    expect(sorted[0].id).toBe(none.id);
  });

  it('filter.dueBefore returns tasks due strictly before the date', async () => {
    const early = createTask(scope, {
      title: 'Early',
      dueDate: YESTERDAY_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, {
      title: 'Late',
      dueDate: NEXT_WEEK_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, {
      dueBefore: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(early.id);
  });

  it('countTasks counts every task the filter matches, past any page', async () => {
    for (let i = 0; i < 5; i++) createTask(scope, { title: `Late ${i}`, dueDate: YESTERDAY_DAY });
    createTask(scope, { title: 'Later', dueDate: NEXT_WEEK_DAY });
    const done = createTask(scope, { title: 'Done', dueDate: YESTERDAY_DAY });
    updateTaskStatus(scope, done.id, TaskStatus.COMPLETED);
    const overdue = { dueBefore: TOMORROW_DAY, excludeClosed: true };
    expect(listTasks(db, overdue, undefined, { limit: 2 }).items).toHaveLength(2);
    expect(countTasks(db, overdue)).toBe(5);
    expect(countTasks(db)).toBe(7);
  });

  it('filter.dueAfter returns tasks due strictly after the date', async () => {
    const late = createTask(scope, {
      title: 'Late',
      dueDate: NEXT_WEEK_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, {
      title: 'Early',
      dueDate: YESTERDAY_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, {
      dueAfter: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    }).items;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(late.id);
  });

  it('filter.dueOn returns tasks due on that calendar day', async () => {
    const today = toDateString(new Date());
    const onDay = createTask(scope, {
      title: 'Today',
      dueDate: today,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, {
      title: 'Yesterday',
      dueDate: YESTERDAY_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { dueOn: today, status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(onDay.id);
  });

  it('sort=dueDate orders by dueDate descending', async () => {
    const early = createTask(scope, {
      title: 'Early',
      dueDate: YESTERDAY_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const late = createTask(scope, {
      title: 'Late',
      dueDate: NEXT_WEEK_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const result = listTasks(db, { status: TaskStatus.IN_PROGRESS }, { sortBy: 'dueDate' }).items;
    expect(result[0].id).toBe(late.id);
    expect(result[result.length - 1].id).toBe(early.id);
  });

  it('sort=priority orders by priority descending', async () => {
    const high = createTask(scope, {
      title: 'High',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.HIGH,
    });
    const medium = createTask(scope, {
      title: 'Medium',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.MEDIUM,
    });
    const low = createTask(scope, {
      title: 'Low',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.LOW,
    });
    const result = listTasks(db, {}, { sortBy: 'priority' }).items;
    expect(result[0].id).toBe(high.id);
    expect(result[1].id).toBe(medium.id);
    expect(result[2].id).toBe(low.id);
  });

  it('sort=status orders by status descending', async () => {
    const completed = createTask(scope, {
      title: 'Completed',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const inProgress = createTask(scope, {
      title: 'In progress',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const notStarted = createTask(scope, {
      title: 'Not started',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.NOT_STARTED,
    });
    const result = listTasks(db, {}, { sortBy: 'status' }).items;
    expect(result[0].id).toBe(completed.id);
    expect(result[1].id).toBe(inProgress.id);
    expect(result[2].id).toBe(notStarted.id);
  });

  it('sort=updatedAt orders by updatedAt descending', async () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const b = createTask(scope, { title: 'B', dueDate: TOMORROW_DAY });
    // inserts take updatedAt from SQLite's unixepoch() (whole seconds) and updates from new Date()
    // (ms), so an update landing on the same second's .000 ties with B; move the clock ahead to break it
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 });
    try {
      updateTask(scope, a.id, { title: 'A updated' });
    } finally {
      vi.useRealTimers();
    }
    const result = listTasks(db, {}, { sortBy: 'updatedAt' }).items;
    const ids = result.map((t) => t.id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
  });

  it('direction=asc reverses the sort order', async () => {
    const low = createTask(scope, {
      title: 'Low',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.LOW,
    });
    const medium = createTask(scope, {
      title: 'Medium',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.MEDIUM,
    });
    const high = createTask(scope, {
      title: 'High',
      dueDate: TOMORROW_DAY,
      priority: TaskPriority.HIGH,
    });
    const result = listTasks(db, {}, { sortBy: 'priority', direction: 'asc' }).items;
    expect(result[0].id).toBe(low.id);
    expect(result[1].id).toBe(medium.id);
    expect(result[2].id).toBe(high.id);
  });

  it('excludes archived tasks regardless of filter', async () => {
    const task = createTask(scope, {
      title: 'Will archive',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    archive.archiveTask(task.id);
    const result = listTasks(db, { status: TaskStatus.IN_PROGRESS }).items;
    const ids = result.map((t) => t.id);
    expect(ids).not.toContain(task.id);
  });
});

describe('tasks — listTasksDueBetween', () => {
  it('lists every task due in the days from start up to end, by due date, unpaged', () => {
    const start = '2026-06-22' as DateString;
    const end = '2026-06-29' as DateString;
    createTask(scope, { title: 'Before', dueDate: '2026-06-21' as DateString });
    createTask(scope, { title: 'On the end', dueDate: end });
    createTask(scope, { title: 'Undated' });
    const late = createTask(scope, { title: 'Last day', dueDate: '2026-06-28' as DateString });
    const done = createTask(scope, {
      title: 'Done first day',
      dueDate: start,
      status: TaskStatus.COMPLETED,
    });
    const trashed = createTask(scope, { title: 'Trashed', dueDate: start });
    archive.archiveTask(trashed.id);
    // more than a page of tasks.list's, all in one read
    for (let i = 0; i < 210; i++) {
      createTask(scope, { title: `Mid ${i}`, dueDate: '2026-06-25' as DateString });
    }

    const listed = listTasksDueBetween(db, start, end);
    expect(listed).toHaveLength(212);
    expect(listed[0].id).toBe(done.id);
    expect(listed.at(-1)!.id).toBe(late.id);
    expect(listed.map((t) => t.title)).not.toContain('Before');
    expect(listed.map((t) => t.title)).not.toContain('On the end');
    // with the list's details, as tasks.list returns them
    expect(listed[0]).toHaveProperty('project');
  });
});

describe('tasks — listSubtasks', () => {
  it('returns subtasks for the given parent id', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub1 = createSubtask(scope, parent.id, { title: 'Sub 1' });
    const sub2 = createSubtask(scope, parent.id, { title: 'Sub 2' });
    const result = listSubtasks(db, parent.id).items;
    const ids = result.map((t) => t.id);
    expect(ids).toContain(sub1.id);
    expect(ids).toContain(sub2.id);
    expect(result).toHaveLength(2);
  });

  it('returns an empty array when the parent has no subtasks', async () => {
    const parent = createTask(scope, { title: 'Lonely parent', dueDate: TOMORROW_DAY });
    const result = listSubtasks(db, parent.id).items;
    expect(result).toHaveLength(0);
  });

  it('excludes archived subtasks', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    archive.archiveTask(sub.id);
    const result = listSubtasks(db, parent.id).items;
    expect(result).toHaveLength(0);
  });

  it('does not return subtasks belonging to a different parent', async () => {
    const parent1 = createTask(scope, { title: 'Parent 1', dueDate: TOMORROW_DAY });
    const parent2 = createTask(scope, { title: 'Parent 2', dueDate: TOMORROW_DAY });
    createSubtask(scope, parent2.id, { title: 'Sub of parent 2' });
    const result = listSubtasks(db, parent1.id).items;
    expect(result).toHaveLength(0);
  });
});

describe('tasks — list row details', () => {
  it('names the time scheduled for a task that is running or coming soonest, and how many follow', () => {
    const hour = 3_600_000;
    const at = (hours: number) => new Date(Date.now() + hours * hour);
    const planned = createTask(scope, { title: 'Planned' });
    createTimeBlock(scope, { taskId: planned.id, startAt: at(-5), endAt: at(-4) });
    createTimeBlock(scope, { taskId: planned.id, startAt: at(26), endAt: at(27) });
    const next = createTimeBlock(scope, { taskId: planned.id, startAt: at(-1), endAt: at(1) });
    const worked = createTask(scope, { title: 'Worked on' });
    createTimeBlock(scope, { taskId: worked.id, startAt: at(-5), endAt: at(-4) });
    const plain = createTask(scope, { title: 'Plain' });

    const items = listTasks(db).items;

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
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    createSubtask(scope, parent.id, { title: 'Done', status: TaskStatus.COMPLETED });
    createSubtask(scope, parent.id, { title: 'Open' });
    createSubtask(scope, parent.id, { title: 'Dropped', status: TaskStatus.CANCELLED });
    archive.archiveTask(createSubtask(scope, parent.id, { title: 'Archived' }).id);
    const plain = createTask(scope, { title: 'Plain', dueDate: TOMORROW_DAY });

    const items = listTasks(db, { excludeSubtasks: true }).items;

    expect(items.find((t) => t.id === parent.id)?.subtaskProgress).toEqual({
      completed: 1,
      total: 2,
    });
    expect(items.find((t) => t.id === plain.id)?.subtaskProgress).toBeNull();
  });

  it('gives no progress to a parent whose subtasks are all cancelled', () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    createSubtask(scope, parent.id, { title: 'Dropped', status: TaskStatus.CANCELLED });
    createSubtask(scope, parent.id, { title: 'Also dropped', status: TaskStatus.CANCELLED });

    const [item] = listTasks(db).items.filter((t) => t.id === parent.id);

    expect(item.subtaskProgress).toBeNull();
  });

  it('gives a subtask its parent, and a top-level task none', () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });

    const items = listTasks(db).items;

    expect(items.find((t) => t.id === sub.id)?.parentTask).toEqual({
      id: parent.id,
      title: 'Parent',
      status: TaskStatus.IN_PROGRESS,
    });
    expect(items.find((t) => t.id === parent.id)?.parentTask).toBeNull();
  });

  it('gives a task its project and its linked note', () => {
    const task = createTask(scope, {
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });

    const [item] = listTasks(db).items.filter((t) => t.id === task.id);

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
    const task = createTask(scope, {
      title: 'Prep',
      dueDate: TOMORROW_DAY,
      linkedEventId: event.id,
    });

    const [item] = listTasks(db).items.filter((t) => t.id === task.id);

    expect(item.link).toMatchObject({
      type: 'event',
      id: event.id,
      title: 'Mitchell/Jesse 1:1',
      color: '#22c55e',
    });
  });

  it('leaves out a linked note that is archived', async () => {
    const task = createTask(scope, {
      title: 'Linked',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    archive.archiveNote(FAKE_NOTE_ID);

    const [item] = listTasks(db).items.filter((t) => t.id === task.id);

    expect(item.link).toBeNull();
  });

  it('fills the same details on subtasks, without their parent', () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
      linkedEventId: FAKE_EVENT_ID,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    createSubtask(scope, sub.id, { title: 'Grandchild', status: TaskStatus.COMPLETED });

    const [item] = listSubtasks(db, parent.id).items;

    expect(item.id).toBe(sub.id);
    expect(item.subtaskProgress).toEqual({ completed: 1, total: 1 });
    expect(item).not.toHaveProperty('parentTask');
    expect(item.project?.id).toBe(FAKE_PROJECT_ID);
    expect(item.link).toMatchObject({ type: 'event', id: FAKE_EVENT_ID, title: 'Fake Event' });
  });
});

describe('tasks — updateTask', () => {
  it('updates the title', async () => {
    const task = createTask(scope, { title: 'Old title', dueDate: TOMORROW_DAY });
    const updated = updateTask(scope, task.id, { title: 'New title' });
    expect(updated.title).toBe('New title');
  });

  it('updates the description', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTask(scope, task.id, { description: 'Added description' });
    expect(updated.description).toBe('Added description');
  });

  it('updates the priority', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTask(scope, task.id, { priority: TaskPriority.HIGH });
    expect(updated.priority).toBe(TaskPriority.HIGH);
  });

  it('updates the dueDate', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTask(scope, task.id, { dueDate: NEXT_WEEK_DAY });
    expect(updated.dueDate).toBe(NEXT_WEEK_DAY);
  });

  it('updates the pullRequestUrl', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTask(scope, task.id, {
      pullRequestUrl: 'https://github.com/org/repo/pull/1',
    });
    expect(updated.pullRequestUrl).toBe('https://github.com/org/repo/pull/1');
  });

  it('throws NotFoundError for an unknown id', async () => {
    expect(() => updateTask(scope, generateId('task'), { title: 'Ghost' })).toThrow(NotFoundError);
  });
});

describe('tasks — updateTaskStatus', () => {
  it('throws NotFoundError for an unknown id', async () => {
    expect(() => updateTaskStatus(scope, generateId('task'), TaskStatus.COMPLETED)).toThrow(
      NotFoundError,
    );
  });

  it('updates the task status', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTaskStatus(scope, task.id, TaskStatus.IN_PROGRESS);
    expect(updated.status).toBe(TaskStatus.IN_PROGRESS);
  });

  it('sets completedAt when transitioning to COMPLETED', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const before = new Date();
    const updated = updateTaskStatus(scope, task.id, TaskStatus.COMPLETED);
    const after = new Date();
    expect(updated.completedAt).not.toBeNull();
    expect(updated.completedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(updated.completedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  // an Undo of reopening a task
  it('completes a task at the time given, for putting its status back', () => {
    const task = createTask(scope, { title: 'Reopened' });
    const longAgo = new Date('2026-01-05T10:00:00.000Z');

    const updated = updateTaskStatus(scope, task.id, TaskStatus.COMPLETED, {
      completedAt: longAgo,
    });

    expect(updated.completedAt).toEqual(longAgo);
  });

  it('refuses a completion time with another status, or in the future', () => {
    const task = createTask(scope, { title: 'Task' });
    expect(() =>
      updateTaskStatus(scope, task.id, TaskStatus.IN_PROGRESS, { completedAt: new Date(0) }),
    ).toThrow(InvalidInputError);
    expect(() =>
      updateTaskStatus(scope, task.id, TaskStatus.COMPLETED, {
        completedAt: new Date(Date.now() + 60_000),
      }),
    ).toThrow(InvalidInputError);
    expect(getTask(db, task.id).status).toBe(TaskStatus.NOT_STARTED);
  });

  it('keeps the time a task was completed when it is set to COMPLETED again', () => {
    const done = createTask(scope, { title: 'Done long ago', status: TaskStatus.COMPLETED });
    const longAgo = new Date('2026-01-05T10:00:00.000Z');
    db.update(tasksTable).set({ completedAt: longAgo }).where(eq(tasksTable.id, done.id)).run();

    expect(updateTaskStatus(scope, done.id, TaskStatus.COMPLETED).completedAt).toEqual(longAgo);
  });

  it('clears completedAt when transitioning away from COMPLETED', async () => {
    const task = createTask(scope, {
      title: 'Task',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    expect(task.completedAt).not.toBeNull();
    const updated = updateTaskStatus(scope, task.id, TaskStatus.IN_PROGRESS);
    expect(updated.completedAt).toBeNull();
  });

  it('completedAt remains null when transitioning between non-COMPLETED statuses', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTaskStatus(scope, task.id, TaskStatus.IN_PROGRESS);
    expect(updated.completedAt).toBeNull();
  });
});

describe('tasks — updateTaskProject', () => {
  it("updates the task's projectId", async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTaskProject(scope, task.id, FAKE_PROJECT_ID);
    expect(updated.projectId).toBe(FAKE_PROJECT_ID);
  });

  it('removes the project when null is passed', async () => {
    const task = createTask(scope, {
      title: 'Task',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const updated = updateTaskProject(scope, task.id, null);
    expect(updated.projectId).toBeNull();
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() => updateTaskProject(scope, generateId('task'), FAKE_PROJECT_ID)).toThrow(
      NotFoundError,
    );
  });

  it("moves a subtask to a project other than its parent's, leaving the parent as it was", async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      projectId: FAKE_PROJECT_ID,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    expect(sub.projectId).toBe(FAKE_PROJECT_ID);

    const other = new ProjectService(scope).createProject({
      title: 'Other',
      dueDate: TOMORROW_DAY,
    });
    expect(updateTaskProject(scope, sub.id, other.id).projectId).toBe(other.id);
    expect(getTask(db, parent.id).projectId).toBe(FAKE_PROJECT_ID);
    expect(updateTaskProject(scope, sub.id, null).projectId).toBeNull();
  });
});

describe('tasks — updateTaskLinks', () => {
  it('sets linkedNoteId on a task', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTaskLinks(scope, task.id, { linkedNoteId: FAKE_NOTE_ID });
    expect(updated.linkedNoteId).toBe(FAKE_NOTE_ID);
    expect(updated.linkedEventId).toBeNull();
  });

  it('sets linkedEventId on a task', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const updated = updateTaskLinks(scope, task.id, { linkedEventId: FAKE_EVENT_ID });
    expect(updated.linkedEventId).toBe(FAKE_EVENT_ID);
    expect(updated.linkedNoteId).toBeNull();
  });

  it('clears both links when nulls are passed', async () => {
    const task = createTask(scope, {
      title: 'Task',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const updated = updateTaskLinks(scope, task.id, {
      linkedNoteId: null,
      linkedEventId: null,
    });
    expect(updated.linkedNoteId).toBeNull();
    expect(updated.linkedEventId).toBeNull();
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() =>
      updateTaskLinks(scope, generateId('task'), { linkedNoteId: FAKE_NOTE_ID }),
    ).toThrow(NotFoundError);
  });

  it("sets, changes and removes a subtask's own link, leaving its parent's", async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    expect(sub.linkedNoteId).toBe(FAKE_NOTE_ID);

    expect(updateTaskLinks(scope, sub.id, { linkedEventId: FAKE_EVENT_ID })).toMatchObject({
      linkedEventId: FAKE_EVENT_ID,
      linkedNoteId: null,
    });
    expect(updateTaskLinks(scope, sub.id, {})).toMatchObject({
      linkedEventId: null,
      linkedNoteId: null,
    });
    expect(getTask(db, parent.id).linkedNoteId).toBe(FAKE_NOTE_ID);
  });

  it("leaves a task's subtasks their own links when its link changes", async () => {
    const parent = createTask(scope, {
      title: 'Parent',
      dueDate: TOMORROW_DAY,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const took = createSubtask(scope, parent.id, { title: "Took its parent's" });
    const own = createSubtask(scope, parent.id, { title: 'Own', linkedEventId: FAKE_EVENT_ID });
    const none = createSubtask(scope, parent.id, { title: 'None', linkedNoteId: null });

    updateTaskLinks(scope, parent.id, {});

    expect(getTask(db, took.id).linkedNoteId).toBe(FAKE_NOTE_ID);
    expect(getTask(db, own.id).linkedEventId).toBe(FAKE_EVENT_ID);
    expect(getTask(db, none.id)).toMatchObject({ linkedEventId: null, linkedNoteId: null });
  });

  it('throws when both linkedEventId and linkedNoteId are provided', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    expect(() =>
      updateTaskLinks(scope, task.id, {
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

describe('tasks — promoteSubtask', () => {
  it('sets parentTaskId to null, making the subtask a top-level task', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    const promoted = promoteSubtask(scope, sub.id);
    expect(promoted.parentTaskId).toBeNull();
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() => promoteSubtask(scope, generateId('task'))).toThrow(NotFoundError);
  });

  it('throws when the task is not a subtask', async () => {
    const task = createTask(scope, { title: 'Top level', dueDate: TOMORROW_DAY });
    expect(() => promoteSubtask(scope, task.id)).toThrow(
      expect.objectContaining({
        code: 'task_hierarchy',
        reason: 'not_subtask',
        message: expect.stringContaining('Task is not a subtask'),
      }),
    );
  });

  it('promoted task appears as a top-level task in listSubtasks', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    promoteSubtask(scope, sub.id);
    const remaining = listSubtasks(db, parent.id).items;
    expect(remaining).toHaveLength(0);
  });
});

describe('tasks — demoteTask', () => {
  it('throws when id and newParentId are the same', async () => {
    const task = createTask(scope, { title: 'Self', dueDate: TOMORROW_DAY });
    expect(() => demoteTask(scope, task.id, task.id)).toThrow(
      expect.objectContaining({
        code: 'task_hierarchy',
        reason: 'cycle',
        message: expect.stringContaining('Tasks cannot be their own parent'),
      }),
    );
  });

  it('demotes a task by setting its parentTaskId to newParentId', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const child = createTask(scope, { title: 'Future child', dueDate: TOMORROW_DAY });
    const demoted = demoteTask(scope, child.id, parent.id);
    expect(demoted.parentTaskId).toBe(parent.id);
  });

  it('throws NotFoundError when the task to demote does not exist', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    expect(() => demoteTask(scope, generateId('task'), parent.id)).toThrow(NotFoundError);
  });

  it('throws NotFoundError when the new parent does not exist', async () => {
    const child = createTask(scope, { title: 'Future child', dueDate: TOMORROW_DAY });
    expect(() => demoteTask(scope, child.id, generateId('task'))).toThrow(NotFoundError);
  });

  it('demotes a task under a subtask', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    const child = createTask(scope, { title: 'Future child', dueDate: TOMORROW_DAY });
    const demoted = demoteTask(scope, child.id, sub.id);
    expect(demoted.parentTaskId).toBe(sub.id);
  });

  it("gives a demoted task its new parent's project and link where it has none, and leaves its subtasks", async () => {
    const task = createTask(scope, { title: 'Future child', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, task.id, { title: 'Sub' });
    const subSub = createSubtask(scope, sub.id, { title: 'Sub sub' });
    const newParent = createTask(scope, {
      title: 'New parent',
      dueDate: NEXT_WEEK_DAY,
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });
    const demoted = demoteTask(scope, task.id, newParent.id);
    expect(demoted).toMatchObject({
      parentTaskId: newParent.id,
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
      // its due date is left as it was
      dueDate: TOMORROW_DAY,
    });
    for (const id of [sub.id, subSub.id]) {
      expect(getTask(db, id)).toMatchObject({ projectId: null, linkedNoteId: null });
    }
    // the subtree keeps its own shape
    expect(getTask(db, subSub.id).parentTaskId).toBe(sub.id);
  });

  it("keeps a demoted task's own project and link", async () => {
    const other = new ProjectService(scope).createProject({ title: 'Other' });
    const task = createTask(scope, {
      title: 'Future child',
      projectId: other.id,
      linkedEventId: FAKE_EVENT_ID,
    });
    const newParent = createTask(scope, {
      title: 'New parent',
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });
    expect(demoteTask(scope, task.id, newParent.id)).toMatchObject({
      parentTaskId: newParent.id,
      projectId: other.id,
      linkedEventId: FAKE_EVENT_ID,
      linkedNoteId: null,
    });
  });

  it('gives a demoted task nothing the subtask settings leave out', async () => {
    setSetting(scope.app, INHERITS, { project: false, link: false, dueDate: true });
    const task = createTask(scope, { title: 'Future child' });
    const newParent = createTask(scope, {
      title: 'New parent',
      projectId: FAKE_PROJECT_ID,
      linkedNoteId: FAKE_NOTE_ID,
    });
    expect(demoteTask(scope, task.id, newParent.id)).toMatchObject({
      parentTaskId: newParent.id,
      projectId: null,
      linkedNoteId: null,
    });
  });

  it('throws when the new parent is in the task subtree', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, task.id, { title: 'Sub' });
    const subSub = createSubtask(scope, sub.id, { title: 'Sub sub' });
    for (const id of [sub.id, subSub.id]) {
      expect(() => demoteTask(scope, task.id, id)).toThrow(
        expect.objectContaining({
          code: 'task_hierarchy',
          reason: 'cycle',
          message: expect.stringContaining('Tasks cannot become a subtask of their own subtask'),
        }),
      );
    }
    expect(getTask(db, task.id).parentTaskId).toBeNull();
  });
});

describe('ArchiveService — archiveTask', () => {
  it('sets archivedAt to a recent timestamp', async () => {
    const task = createTask(scope, { title: 'To archive', dueDate: TOMORROW_DAY });
    const before = new Date();
    const archived = archive.archiveTask(task.id);
    const after = new Date();
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.archivedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(archived.archivedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('returns the updated task row', async () => {
    const task = createTask(scope, { title: 'Archivable', dueDate: TOMORROW_DAY });
    const result = archive.archiveTask(task.id);
    expect(result.id).toBe(task.id);
    expect(result.title).toBe('Archivable');
  });

  it('archived task is no longer returned by getTask', async () => {
    const task = createTask(scope, { title: 'Gone', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    expect(() => getTask(db, task.id)).toThrow(NotFoundError);
  });

  it('archived task is excluded from listTasks', async () => {
    const task = createTask(scope, {
      title: 'Gone',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    archive.archiveTask(task.id);
    const result = listTasks(db, { status: TaskStatus.IN_PROGRESS }).items;
    expect(result.map((t) => t.id)).not.toContain(task.id);
  });

  it('archived subtask is excluded from listSubtasks', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    archive.archiveTask(sub.id);
    const result = listSubtasks(db, parent.id).items;
    expect(result).toHaveLength(0);
  });

  it('archives and restores subtasks at every depth', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    const subSub = createSubtask(scope, sub.id, { title: 'Sub sub' });
    const unrelated = createTask(scope, { title: 'Unrelated', dueDate: TOMORROW_DAY });
    archive.archiveTask(parent.id);
    expect(() => getTask(db, sub.id)).toThrow(NotFoundError);
    expect(() => getTask(db, subSub.id)).toThrow(NotFoundError);
    expect(getTask(db, unrelated.id).archivedAt).toBeNull();

    archive.restoreTask(parent.id);
    expect(getTask(db, subSub.id).archivedAt).toBeNull();
  });

  it('archives all subtasks when the parent task is archived', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub1 = createSubtask(scope, parent.id, { title: 'Sub 1' });
    const sub2 = createSubtask(scope, parent.id, { title: 'Sub 2' });
    archive.archiveTask(parent.id);
    expect(() => getTask(db, sub1.id)).toThrow(NotFoundError);
    expect(() => getTask(db, sub2.id)).toThrow(NotFoundError);
    expect(listSubtasks(db, parent.id).items).toHaveLength(0);
  });

  it('does not overwrite archivedAt of already-archived subtasks', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Pre-archived sub' });
    const archivedSub = archive.archiveTask(sub.id);
    const originalArchivedAt = archivedSub.archivedAt!.getTime();
    archive.archiveTask(parent.id);
    const row = db.select().from(tasksTable).where(eq(tasksTable.id, sub.id)).get()!;
    expect(row.archivedAt!.getTime()).toBe(originalArchivedAt);
  });

  it("archives the task's linked note", async () => {
    const task = createTask(scope, { title: 'Has a note', dueDate: TOMORROW_DAY });
    const note = await notesService.createNote({ linkedTaskId: task.id });
    archive.archiveTask(task.id);
    expect(() => notesService.getById(note.id)).toThrow(NotFoundError);
  });

  it('does not archive notes linked to a different task', async () => {
    const taskA = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const taskB = createTask(scope, { title: 'B', dueDate: TOMORROW_DAY });
    const noteB = await notesService.createNote({ linkedTaskId: taskB.id });
    archive.archiveTask(taskA.id);
    expect(notesService.getById(noteB.id)).toMatchObject({ id: noteB.id });
  });

  it("archives a subtask's own linked note when the parent is archived", async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    const subNote = await notesService.createNote({ linkedTaskId: sub.id });
    archive.archiveTask(parent.id);
    expect(() => notesService.getById(subNote.id)).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an unknown task id', async () => {
    expect(() => archive.archiveTask(generateId('task'))).toThrow(NotFoundError);
  });

  it('throws AlreadyArchivedError when the task is already archived', async () => {
    const task = createTask(scope, { title: 'Archive me once', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    expect(() => archive.archiveTask(task.id)).toThrow(AlreadyArchivedError);
  });
});

describe('ArchiveService — restoreTask', () => {
  it('sets archivedAt back to null', async () => {
    const task = createTask(scope, { title: 'Restore me', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    const restored = archive.restoreTask(task.id);
    expect(restored.archivedAt).toBeNull();
  });

  it('returns the updated task row', async () => {
    const task = createTask(scope, { title: 'Restore me', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    const result = archive.restoreTask(task.id);
    expect(result.id).toBe(task.id);
  });

  it('restored task is visible via getTask', async () => {
    const task = createTask(scope, { title: 'Restored', dueDate: TOMORROW_DAY });
    archive.archiveTask(task.id);
    archive.restoreTask(task.id);
    const found = getTask(db, task.id);
    expect(found.id).toBe(task.id);
  });

  it('restored task appears in listTasks', async () => {
    const task = createTask(scope, {
      title: 'Restored',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    archive.archiveTask(task.id);
    archive.restoreTask(task.id);
    const result = listTasks(db, { status: TaskStatus.IN_PROGRESS }).items;
    expect(result.map((t) => t.id)).toContain(task.id);
  });

  it('restored subtask reappears in listSubtasks', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    archive.archiveTask(sub.id);
    archive.restoreTask(sub.id);
    const result = listSubtasks(db, parent.id).items;
    expect(result.map((t) => t.id)).toContain(sub.id);
  });

  it('restores all subtasks when the parent task is restored', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub1 = createSubtask(scope, parent.id, { title: 'Sub 1' });
    const sub2 = createSubtask(scope, parent.id, { title: 'Sub 2' });
    archive.archiveTask(parent.id);
    archive.restoreTask(parent.id);
    const subtasks = listSubtasks(db, parent.id).items;
    const ids = subtasks.map((t) => t.id);
    expect(ids).toContain(sub1.id);
    expect(ids).toContain(sub2.id);
  });

  it("restores the task's linked note", async () => {
    const task = createTask(scope, { title: 'Has a note', dueDate: TOMORROW_DAY });
    const note = await notesService.createNote({ linkedTaskId: task.id });
    archive.archiveTask(task.id);
    archive.restoreTask(task.id);
    expect(notesService.getById(note.id)).toMatchObject({ id: note.id });
  });

  it("restores a subtask's own linked note when the parent is restored", async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    const subNote = await notesService.createNote({ linkedTaskId: sub.id });
    archive.archiveTask(parent.id);
    archive.restoreTask(parent.id);
    expect(notesService.getById(subNote.id)).toMatchObject({ id: subNote.id });
  });

  it('does not restore notes linked to a different task', async () => {
    const taskA = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const taskB = createTask(scope, { title: 'B', dueDate: TOMORROW_DAY });
    const noteB = await notesService.createNote({ linkedTaskId: taskB.id });
    archive.archiveNote(noteB.id);
    archive.archiveTask(taskA.id);
    archive.restoreTask(taskA.id);
    expect(() => notesService.getById(noteB.id)).toThrow(NotFoundError);
  });

  it('leaves a subtask trashed on its own before the parent in the trash', async () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const earlier = createSubtask(scope, parent.id, { title: 'Trashed first' });
    const withIt = createSubtask(scope, parent.id, { title: 'Went with it' });
    archive.archiveTask(earlier.id);
    // a minute before the parent, so its time differs from the parent's
    db.update(tasksTable)
      .set({ archivedAt: new Date(Date.now() - 60_000) })
      .where(eq(tasksTable.id, earlier.id))
      .run();
    archive.archiveTask(parent.id);
    archive.restoreTask(parent.id);
    expect(listSubtasks(db, parent.id).items.map((t) => t.id)).toEqual([withIt.id]);
    expect(getTask(db, earlier.id, { includeArchived: true }).archivedAt).not.toBeNull();
  });

  it('leaves a task note trashed on its own before the task in the trash', async () => {
    const task = createTask(scope, { title: 'Has a note', dueDate: TOMORROW_DAY });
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
    const task = createTask(scope, { title: 'Never archived', dueDate: TOMORROW_DAY });
    expect(() => archive.restoreTask(task.id)).toThrow(NotArchivedError);
  });
});

describe('tasks — cursor pagination', () => {
  async function seed(n: number) {
    const created = [];
    for (let i = 0; i < n; i++) {
      created.push(
        createTask(scope, {
          title: `T${i}`,
          dueDate: TOMORROW_DAY,
          priority: ((i % 3) + 1) as SettablePriority,
        }),
      );
    }
    return created;
  }

  async function collect(sort: TaskSortOptions, limit: number, filter: TaskFilterOptions = {}) {
    const ids: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = listTasks(db, filter, sort, { limit, cursor });
      expect(page.items.length).toBeLessThanOrEqual(limit);
      ids.push(...page.items.map((t) => t.id));
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor);
    return { ids, pages };
  }

  it('returns a null nextCursor when everything fits in one page', async () => {
    await seed(3);
    const page = listTasks(db);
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
        const full = listTasks(db, {}, { sortBy, direction }, { limit: 200 }).items;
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
    createTask(scope, { title: 'done', dueDate: TOMORROW_DAY, status: TaskStatus.COMPLETED });
    const { ids } = await collect({ sortBy: 'createdAt' }, 2, { status: TaskStatus.NOT_STARTED });
    expect(ids).toHaveLength(5);
  });

  it('a task created between page requests does not cause duplicates or skips', async () => {
    const created = await seed(4);
    const first = listTasks(db, {}, { sortBy: 'createdAt' }, { limit: 2 });
    createTask(scope, { title: 'late', dueDate: TOMORROW_DAY });
    const second = listTasks(
      db,
      {},
      { sortBy: 'createdAt' },
      { limit: 2, cursor: first.nextCursor! },
    );
    const ids = [...first.items, ...second.items].map((t) => t.id);
    expect(ids).toEqual(created.map((t) => t.id).reverse());
  });

  it('a task archived between page requests is not returned, others are unaffected', async () => {
    const created = await seed(4);
    const first = listTasks(db, {}, { sortBy: 'createdAt' }, { limit: 2 });
    archive.archiveTask(created[0].id);
    const second = listTasks(
      db,
      {},
      { sortBy: 'createdAt' },
      { limit: 2, cursor: first.nextCursor! },
    );
    expect(second.items.map((t) => t.id)).toEqual([created[1].id]);
    expect(second.nextCursor).toBeNull();
  });

  it('clamps limit to the maximum and rejects invalid limits', async () => {
    await seed(1);
    expect(() => listTasks(db, {}, undefined, { limit: 0 })).toThrow(RangeError);
    const page = listTasks(db, {}, undefined, { limit: 100_000 });
    expect(page.items).toHaveLength(1);
  });

  it('rejects garbage cursors and cursors from a different sort', async () => {
    await seed(3);
    expect(() => listTasks(db, {}, undefined, { cursor: 'garbage' })).toThrow(InvalidCursorError);
    const page = listTasks(db, {}, { sortBy: 'createdAt' }, { limit: 1 });
    expect(() => listTasks(db, {}, { sortBy: 'priority' }, { cursor: page.nextCursor! })).toThrow(
      InvalidCursorError,
    );
  });

  it('listSubtasks paginates', async () => {
    const parent = createTask(scope, { title: 'P', dueDate: TOMORROW_DAY });
    const subs = [];
    for (let i = 0; i < 5; i++) subs.push(createSubtask(scope, parent.id, { title: `S${i}` }));
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = listSubtasks(db, parent.id, { limit: 2, cursor });
      ids.push(...page.items.map((t) => t.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(ids).toEqual(subs.map((t) => t.id).reverse());
  });
});

describe('tasks — undated tasks', () => {
  // created without one, as the create dialog and quick capture allow
  async function undated(title: string) {
    return createTask(scope, { title });
  }

  async function dated(title: string, dueDate: DateString) {
    return createTask(scope, { title, dueDate });
  }

  async function collect(direction: 'asc' | 'desc', limit: number) {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = listTasks(db, {}, { sortBy: 'dueDate', direction }, { limit, cursor });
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
    expect(getTask(db, task.id).dueDate).toBeNull();
  });

  it.each(['asc', 'desc'] as const)(
    'sorts undated tasks last when sorting by dueDate %s',
    async (direction) => {
      const all = await seedMixed();
      const page = listTasks(db, {}, { sortBy: 'dueDate', direction }, { limit: 200 });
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
      const first = listTasks(db, {}, { sortBy: 'dueDate', direction }, { limit: 1 });
      const second = listTasks(
        db,
        {},
        { sortBy: 'dueDate', direction },
        { limit: 1, cursor: first.nextCursor! },
      );
      expect(second.items.map((t) => t.id)).toEqual([nullIds[0]]);

      const rest = listTasks(
        db,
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
    const page = listTasks(db, {}, { sortBy: 'createdAt', direction: 'asc' }, { limit: 200 });
    expect(page.items.map((t) => t.id)).toEqual(all.map((t) => t.id));
  });

  it('excludes undated tasks from dueBefore, dueAfter and dueOn', async () => {
    const before = await dated('Yesterday', YESTERDAY_DAY);
    const after = await dated('Next week', NEXT_WEEK_DAY);
    const on = await dated('Tomorrow', TOMORROW_DAY);
    await undated('No date');

    const ids = async (filter: TaskFilterOptions) =>
      listTasks(db, filter, undefined, { limit: 200 }).items.map((t) => t.id);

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
    updateTaskStatus(scope, done.id, TaskStatus.COMPLETED);
    const cancelled = await dated('Canceled tomorrow', TOMORROW_DAY);
    updateTaskStatus(scope, cancelled.id, TaskStatus.CANCELLED);

    const ids = (filter: TaskFilterOptions) =>
      listTasks(db, filter, { sortBy: 'dueDate', direction: 'asc' }, { limit: 200 }).items.map(
        (t) => t.id,
      );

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
    updateTaskStatus(scope, done.id, TaskStatus.COMPLETED);
    const started = await dated('Started tomorrow', TOMORROW_DAY);
    updateTaskStatus(scope, started.id, TaskStatus.IN_PROGRESS);

    const listed = (filter: TaskFilterOptions) =>
      listTasks(db, filter, undefined, { limit: 200 }).items.length;
    for (const filter of [
      { upcoming: { today } },
      { status: [TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED] },
      { upcoming: { today }, status: [TaskStatus.IN_PROGRESS] },
    ]) {
      expect(countTasks(db, filter)).toBe(listed(filter));
    }
    expect(countTasks(db, { upcoming: { today } })).toBe(3);
    expect(countTasks(db, { upcoming: { today }, status: [TaskStatus.IN_PROGRESS] })).toBe(1);
  });

  it('filter.status takes several statuses', async () => {
    const started = createTask(scope, { title: 'Started', status: TaskStatus.IN_PROGRESS });
    const done = createTask(scope, { title: 'Done', status: TaskStatus.COMPLETED });
    createTask(scope, { title: 'Not started', status: TaskStatus.NOT_STARTED });
    const ids = listTasks(
      db,
      { status: [TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED] },
      undefined,
      {
        limit: 200,
      },
    ).items.map((t) => t.id);
    expect(ids.sort()).toEqual([started.id, done.id].sort());
    expect(listTasks(db, { status: [] }).items).toEqual([]);
  });

  it('filter.noDueDate returns only the undated tasks', async () => {
    await dated('Tomorrow', TOMORROW_DAY);
    const none = await undated('No date');
    const ids = listTasks(db, { noDueDate: true }, undefined, { limit: 200 }).items;
    expect(ids.map((t) => t.id)).toEqual([none.id]);
  });

  it('createSubtask under an undated parent, given no due date, has none', async () => {
    const parent = await undated('Undated parent');
    expect(createSubtask(scope, parent.id, { title: 'Sub' }).dueDate).toBeNull();
  });

  it('createSubtask under an undated parent uses its own due date', async () => {
    const parent = await undated('Undated parent');
    const sub = createSubtask(scope, parent.id, { title: 'Sub', dueDate: NEXT_WEEK_DAY });
    expect(sub.dueDate).toBe(NEXT_WEEK_DAY);
  });
});

describe('tasks — cancelled tasks', () => {
  it('moves to CANCELLED and back, with completedAt null throughout', async () => {
    const task = createTask(scope, { title: 'Task', dueDate: TOMORROW_DAY });
    expect(task.completedAt).toBeNull();

    const cancelled = updateTaskStatus(scope, task.id, TaskStatus.CANCELLED);
    expect(cancelled.status).toBe(TaskStatus.CANCELLED);
    expect(cancelled.completedAt).toBeNull();

    const reopened = updateTaskStatus(scope, task.id, TaskStatus.IN_PROGRESS);
    expect(reopened.status).toBe(TaskStatus.IN_PROGRESS);
    expect(reopened.completedAt).toBeNull();
  });

  it('clears completedAt when a completed task is cancelled', async () => {
    const task = createTask(scope, {
      title: 'Task',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    expect(task.completedAt).not.toBeNull();
    const cancelled = updateTaskStatus(scope, task.id, TaskStatus.CANCELLED);
    expect(cancelled.completedAt).toBeNull();
  });

  it('createTask with CANCELLED leaves completedAt null', async () => {
    const task = createTask(scope, {
      title: 'Task',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.CANCELLED,
    });
    expect(task.status).toBe(TaskStatus.CANCELLED);
    expect(task.completedAt).toBeNull();
  });

  it('listTasks({ status: CANCELLED }) returns only cancelled tasks', async () => {
    createTask(scope, { title: 'Not started', dueDate: TOMORROW_DAY });
    createTask(scope, {
      title: 'Completed',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const cancelled = createTask(scope, {
      title: 'Canceled',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.CANCELLED,
    });

    const page = listTasks(db, { status: TaskStatus.CANCELLED });
    expect(page.items.map((t) => t.id)).toEqual([cancelled.id]);
  });

  it('excludeClosed hides completed and cancelled tasks together', async () => {
    const notStarted = createTask(scope, { title: 'Not started', dueDate: TOMORROW_DAY });
    const inProgress = createTask(scope, {
      title: 'In progress',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.IN_PROGRESS,
    });
    createTask(scope, { title: 'Completed', dueDate: TOMORROW_DAY, status: TaskStatus.COMPLETED });
    createTask(scope, { title: 'Canceled', dueDate: TOMORROW_DAY, status: TaskStatus.CANCELLED });

    const page = listTasks(db, { excludeClosed: true });
    expect(page.items.map((t) => t.id).sort()).toEqual([notStarted.id, inProgress.id].sort());
    // and onlyClosed keeps just those two
    expect(
      listTasks(db, { onlyClosed: true })
        .items.map((t) => t.title)
        .sort(),
    ).toEqual(['Canceled', 'Completed']);
  });

  it('sorts cancelled tasks after completed ones by status', async () => {
    const cancelled = createTask(scope, {
      title: 'Canceled',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.CANCELLED,
    });
    const completed = createTask(scope, {
      title: 'Completed',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });
    const notStarted = createTask(scope, { title: 'Not started', dueDate: TOMORROW_DAY });

    const page = listTasks(db, {}, { sortBy: 'status', direction: 'asc' });
    expect(page.items.map((t) => t.id)).toEqual([notStarted.id, completed.id, cancelled.id]);
  });
});

describe('tasks — changes', () => {
  it('sends every write with the row as written', async () => {
    const changes: TaskChange[] = [];
    scope.changes.add((change) => change.area === 'task' && changes.push(change));

    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const other = createTask(scope, { title: 'Other', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    updateTask(scope, parent.id, { title: 'Renamed' });
    updateTaskStatus(scope, parent.id, TaskStatus.IN_PROGRESS);
    updateTaskProject(scope, parent.id, FAKE_PROJECT_ID);
    updateTaskLinks(scope, parent.id, { linkedNoteId: FAKE_NOTE_ID });
    promoteSubtask(scope, sub.id);
    demoteTask(scope, sub.id, other.id);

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
    scope.changes.add(listener);

    expect(() => updateTask(scope, generateId('task'), { title: 'Missing' })).toThrow(
      NotFoundError,
    );

    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps the write and the other listeners when a listener throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const listener = vi.fn();
    scope.changes.add(() => {
      throw new Error('boom');
    });
    scope.changes.add(listener);

    const task = createTask(scope, { title: 'Kept', dueDate: TOMORROW_DAY });

    expect(getTask(db, task.id)).toMatchObject({ title: 'Kept' });
    expect(listener).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('stops sending to an unsubscribed listener', async () => {
    const listener = vi.fn();
    const unsubscribe = scope.changes.add(listener);
    unsubscribe();

    createTask(scope, { title: 'Unheard', dueDate: TOMORROW_DAY });

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('tasks — clearing fields', () => {
  it('creates a task without a due date, left out or null', () => {
    expect(createTask(scope, { title: 'Left out' }).dueDate).toBeNull();
    expect(createTask(scope, { title: 'Null', dueDate: null }).dueDate).toBeNull();
  });

  it('clears the nullable fields with null, keeping the ones left out', () => {
    const task = createTask(scope, {
      title: 'Full',
      description: 'Notes',
      startDate: YESTERDAY_DAY,
      dueDate: TOMORROW_DAY,
      pullRequestUrl: 'https://github.com/acme/app/pull/1',
      priority: TaskPriority.HIGH,
    });

    const cleared = updateTask(scope, task.id, {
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
    expect(getTask(db, task.id)).toMatchObject({ dueDate: null, startDate: null });
  });

  it('clears the due date alone, leaving a start date after nothing (no date order is enforced)', () => {
    const task = createTask(scope, {
      title: 'Dated',
      startDate: TOMORROW_DAY,
      dueDate: NEXT_WEEK_DAY,
    });
    expect(updateTask(scope, task.id, { dueDate: null })).toMatchObject({
      startDate: TOMORROW_DAY,
      dueDate: null,
    });
  });

  it('lists a cleared task with the undated ones: last by due date, and out of due filters', () => {
    const cleared = createTask(scope, { title: 'Cleared', dueDate: YESTERDAY_DAY });
    const dated = createTask(scope, { title: 'Dated', dueDate: TOMORROW_DAY });
    updateTask(scope, cleared.id, { dueDate: null });

    for (const direction of ['asc', 'desc'] as const) {
      const ids = listTasks(db, {}, { sortBy: 'dueDate', direction }).items.map((t) => t.id);
      expect(ids).toEqual([dated.id, cleared.id]);
    }
    expect(listTasks(db, { dueBefore: NEXT_WEEK_DAY }).items.map((t) => t.id)).toEqual([dated.id]);
  });
});

describe('tasks — updateTasks', () => {
  it('keeps the time a task already completed was completed, and stamps the others', () => {
    const done = createTask(scope, { title: 'Done long ago', status: TaskStatus.COMPLETED });
    const longAgo = new Date('2026-01-05T10:00:00.000Z');
    db.update(tasksTable).set({ completedAt: longAgo }).where(eq(tasksTable.id, done.id)).run();
    const open = createTask(scope, { title: 'Open' });

    const before = Date.now();
    updateTasks(scope, [done.id, open.id], { status: TaskStatus.COMPLETED });

    expect(getTask(db, done.id).completedAt).toEqual(longAgo);
    expect(getTask(db, open.id).completedAt!.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('sets each field of the patch on every task, keeping the others', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY, priority: TaskPriority.LOW });
    const b = createTask(scope, { title: 'B', priority: TaskPriority.MEDIUM });

    const updated = updateTasks(scope, [a.id, b.id], {
      priority: TaskPriority.HIGH,
      dueDate: NEXT_WEEK_DAY,
      projectId: FAKE_PROJECT_ID,
    });

    expect(updated.map((t) => t.id)).toEqual([a.id, b.id]);
    for (const task of [getTask(db, a.id), getTask(db, b.id)]) {
      expect(task).toMatchObject({
        priority: TaskPriority.HIGH,
        dueDate: NEXT_WEEK_DAY,
        projectId: FAKE_PROJECT_ID,
        status: TaskStatus.NOT_STARTED,
        external: null,
      });
    }
    expect(getTask(db, a.id).title).toBe('A');
  });

  it('clears the due date and project with null', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY, projectId: FAKE_PROJECT_ID });
    const b = createTask(scope, { title: 'B', dueDate: TOMORROW_DAY, projectId: FAKE_PROJECT_ID });

    updateTasks(scope, [a.id, b.id], { dueDate: null, projectId: null });

    expect(getTasksByIds(db, [a.id, b.id]).map((t) => [t.dueDate, t.projectId])).toEqual([
      [null, null],
      [null, null],
    ]);
  });

  it('sets completedAt with a completed status and clears it with any other', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const b = createTask(scope, {
      title: 'B',
      dueDate: TOMORROW_DAY,
      status: TaskStatus.COMPLETED,
    });

    const completed = updateTasks(scope, [a.id, b.id], { status: TaskStatus.COMPLETED });
    expect(completed.every((t) => t.completedAt instanceof Date)).toBe(true);

    const cancelled = updateTasks(scope, [a.id, b.id], { status: TaskStatus.CANCELLED });
    expect(cancelled.map((t) => [t.status, t.completedAt])).toEqual([
      [TaskStatus.CANCELLED, null],
      [TaskStatus.CANCELLED, null],
    ]);
  });

  it("changes a subtask's priority and project like a top-level task's", () => {
    const parent = createTask(scope, { title: 'Parent', dueDate: TOMORROW_DAY });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });

    expect(updateTasks(scope, [sub.id], { priority: TaskPriority.HIGH })[0].priority).toBe(
      TaskPriority.HIGH,
    );
    expect(updateTasks(scope, [sub.id], { projectId: FAKE_PROJECT_ID })[0].projectId).toBe(
      FAKE_PROJECT_ID,
    );
    expect(getTask(db, parent.id).projectId).toBeNull();
  });

  it('fails as a whole for a missing or archived task, changing none', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const archived = createTask(scope, { title: 'Archived', dueDate: TOMORROW_DAY });
    archive.archiveTask(archived.id);
    const listener = vi.fn();
    scope.changes.add(listener);

    expect(() =>
      updateTasks(scope, [a.id, generateId('task')], { priority: TaskPriority.HIGH }),
    ).toThrow(NotFoundError);
    expect(() => updateTasks(scope, [a.id, archived.id], { priority: TaskPriority.HIGH })).toThrow(
      AlreadyArchivedError,
    );

    expect(getTask(db, a.id).priority).toBe(TaskPriority.LOW);
    expect(listener).not.toHaveBeenCalled();
  });

  it('refuses a project that does not exist or is archived', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const projectService = new ProjectService(scope);
    const gone = projectService.createProject({ title: 'Gone' });
    archive.archiveProject(gone.id);

    expect(() => updateTasks(scope, [a.id], { projectId: generateId('project') })).toThrow(
      NotFoundError,
    );
    expect(() => updateTasks(scope, [a.id], { projectId: gone.id })).toThrow(NotFoundError);
    expect(getTask(db, a.id).projectId).toBeNull();
  });

  it('refuses an empty patch, and returns nothing for no ids', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    expect(() => updateTasks(scope, [a.id], {})).toThrow(InvalidInputError);
    expect(updateTasks(scope, [], { priority: TaskPriority.HIGH })).toEqual([]);
  });

  it('counts a repeated id once', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    expect(updateTasks(scope, [a.id, a.id], { priority: TaskPriority.HIGH })).toHaveLength(1);
  });

  it('sends an updated per task, in order, inside the transaction', () => {
    const a = createTask(scope, { title: 'A', dueDate: TOMORROW_DAY });
    const b = createTask(scope, { title: 'B', dueDate: TOMORROW_DAY });
    const client = (db as typeof db & { $client: Database.Database }).$client;
    const sent: [string, string, boolean][] = [];
    scope.changes.add((change) => {
      if (change.area !== 'task' || change.type !== 'updated') return;
      sent.push([change.type, change.task.id, client.inTransaction]);
    });

    updateTasks(scope, [b.id, a.id], { priority: TaskPriority.HIGH });

    expect(sent).toEqual([
      ['updated', b.id, true],
      ['updated', a.id, true],
    ]);
  });
});

describe('tasks — search and mentions', () => {
  const found = (query: string) =>
    search(db, { query, entityType: [] }).map((result) => result.entity.id);
  const mentionedBy = (id: NoteId) => listMentions(db, id).map((mention) => mention.source.id);
  const toNote = (id: NoteId) => `See [it](devbrain://note/${id})`;

  it('follow a task as it is created, changed and deleted', () => {
    const task = createTask(scope, { title: 'Apricot', description: toNote(FAKE_NOTE_ID) });
    expect(found('Apricot')).toEqual([task.id]);
    expect(mentionedBy(FAKE_NOTE_ID)).toEqual([task.id]);

    updateTask(scope, task.id, { title: 'Bilberry', description: toNote(FAKE_OTHER_NOTE_ID) });
    expect(found('Apricot')).toEqual([]);
    expect(found('Bilberry')).toEqual([task.id]);
    expect(mentionedBy(FAKE_NOTE_ID)).toEqual([]);
    expect(mentionedBy(FAKE_OTHER_NOTE_ID)).toEqual([task.id]);

    archive.archiveTask(task.id);
    deleteTask(scope, task.id);
    expect(found('Bilberry')).toEqual([]);
    expect(mentionedBy(FAKE_OTHER_NOTE_ID)).toEqual([]);
  });

  it('take the project a task became in its place', () => {
    const task = createTask(scope, { title: 'Apricot', description: toNote(FAKE_NOTE_ID) });
    const project = convertTaskToProject(scope, task.id);
    expect(found('Apricot')).toEqual([project.id]);
    // the trashed task's own mention is kept for a restore, and left out of the list
    expect(mentionedBy(FAKE_NOTE_ID)).toEqual([project.id]);
  });

  it('are written with the rows in the transaction of a caller, and undone with it', () => {
    const trees = [{ title: 'Apricot', subtasks: [{ title: 'Apricot stone' }] }];
    expect(() =>
      db.transaction((tx) => {
        const created = createTaskTrees({ ...scope, db: tx }, trees);
        expect(found('Apricot').sort()).toEqual(created.map((task) => task.id).sort());
        throw new Error('the caller failed');
      }),
    ).toThrow('the caller failed');
    expect(found('Apricot')).toEqual([]);
    expect(listTasks(db).items).toEqual([]);

    db.transaction((tx) => createTaskTrees({ ...scope, db: tx }, trees));
    expect(found('Apricot')).toHaveLength(2);
  });

  it('leave the task as it was when they cannot be written, and send nothing', () => {
    const task = createTask(scope, { title: 'Apricot' });
    db.run(sql`drop table search_index`);
    const listener = vi.fn();
    scope.changes.add(listener);
    expect(() => updateTask(scope, task.id, { title: 'Bilberry' })).toThrow();
    expect(getTask(db, task.id).title).toBe('Apricot');
    expect(listener).not.toHaveBeenCalled();
  });
});
