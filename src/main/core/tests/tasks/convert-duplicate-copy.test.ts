import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { ExternalSourceId, TaskId } from '@common/ids';
import {
  AuthType,
  LinkState,
  ProjectStatus,
  Provider,
  SourceType,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import { integrations, externalSources, externalLinks } from '@main/db/schema/integrations';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { notes as notesTable } from '@main/db/schema/notes';
import { createDb, testScope } from '../utils';
import {
  convertTaskToProject,
  createSubtask,
  createTask,
  duplicateTask,
  getTask,
  listSubtasks,
  taskToMarkdown,
  updateTask,
} from '../../tasks';
import { ProjectChange, ProjectService } from '../../projects/service';
import type { Change } from '../../scope';
import { ArchiveService } from '../../archive/service';
import { setTaskFavorite } from '../../favorites';
import { EventService } from '../../events/service';
import { AlreadyArchivedError, ExternalReadOnlyError, NotFoundError } from '../../shared/errors';
import { readNoteFile } from '../../local/notes';
import { toDateString } from '@common/dates';
import {
  createNote,
  duplicateNote,
  getNote,
  listNotes,
  noteToMarkdown,
  readNoteContent,
  updateNoteContent,
} from '../../notes';

// C1–C3: convert a task to a project, duplicate a task or note, copy a task, project or note as
// Markdown.

const START = new Date(2026, 10, 2);
const START_DAY = toDateString(START);
const DUE = new Date(2026, 10, 9);
const DUE_DAY = toDateString(DUE);

let db: BetterSQLite3Database;
let projects: ProjectService;
let archive: ArchiveService;
let scope: ReturnType<typeof testScope>;
let workspacePath: string;
let sourceId: ExternalSourceId;
let linkCount = 0;

function linkTask(taskId: TaskId, state: LinkState = LinkState.SYNCED) {
  linkCount += 1;
  db.insert(externalLinks)
    .values({
      sourceId,
      provider: Provider.LINEAR,
      externalId: `item-${linkCount}`,
      externalKey: `ENG-${linkCount}`,
      externalUrl: `https://linear.app/acme/issue/ENG-${linkCount}`,
      externalUpdatedAt: START,
      lastSyncedAt: START,
      state,
      taskId,
    })
    .run();
}

function row(id: TaskId) {
  return db.select().from(tasksTable).where(eq(tasksTable.id, id)).get()!;
}

beforeEach(async () => {
  db = createDb();
  archive = new ArchiveService(db);
  workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'devbrain-convert-'));
  scope = testScope(db, path.join(workspacePath, 'notes'));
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

afterEach(async () => {
  await fs.rm(workspacePath, { recursive: true, force: true });
});

describe('convertTaskToProject', () => {
  it('makes a project from the task, moves its subtasks and note, and archives it', async () => {
    const home = projects.createProject({ title: 'Home', color: '#ff0000' });
    const event = new EventService(db).createEvent({
      title: 'Kickoff',
      startAt: START,
      endAt: DUE,
    });
    const task = createTask(scope, {
      title: 'Auth overhaul',
      description: 'Replace **OAuth**',
      status: TaskStatus.IN_PROGRESS,
      startDate: START_DAY,
      dueDate: DUE_DAY,
      projectId: home.id,
      linkedEventId: event.id,
    });
    setTaskFavorite(scope, task.id, true);
    const first = createSubtask(scope, task.id, { title: 'PKCE' });
    const nested = createSubtask(scope, first.id, { title: 'Verifier' });
    const second = createSubtask(scope, task.id, { title: 'Fallback' });
    const trashed = createSubtask(scope, task.id, { title: 'Dropped' });
    archive.archiveTask(trashed.id);
    const note = await createNote(scope, { title: 'Plan', linkedTaskId: task.id });
    const other = await createNote(scope, { title: 'Unrelated' });

    const changes: Change[] = [];
    scope.changes.add((change) => changes.push(change));
    const project = convertTaskToProject(scope, task.id);

    expect(project).toMatchObject({
      title: 'Auth overhaul',
      description: 'Replace **OAuth**',
      startDate: START_DAY,
      dueDate: DUE_DAY,
      color: '#ff0000',
      status: ProjectStatus.ACTIVE,
      archivedAt: null,
      external: null,
    });
    // the favorite moved to the project
    expect(project.favoritedAt).not.toBeNull();
    expect(projects.getById(project.id).favoritedAt).toEqual(project.favoritedAt);

    // the subtasks are top-level tasks of the project, keeping the link they took from the task;
    // theirs stay under them
    for (const id of [first.id, second.id]) {
      expect(row(id)).toMatchObject({
        parentTaskId: null,
        projectId: project.id,
        linkedEventId: event.id,
        archivedAt: null,
      });
    }
    expect(row(nested.id)).toMatchObject({ parentTaskId: first.id, projectId: project.id });
    // an archived subtask stays with the task, in the trash
    expect(row(trashed.id)).toMatchObject({ parentTaskId: task.id, projectId: home.id });

    // the task note is the project's, and no task's
    expect(getNote(scope.db, note.id)).toMatchObject({ projectId: project.id, linkedTaskId: null });
    expect(getNote(scope.db, other.id)).toMatchObject({ projectId: null });

    // the task is in the trash, keeping its link and project, without its favorite
    expect(row(task.id)).toMatchObject({
      linkedEventId: event.id,
      projectId: home.id,
      favoritedAt: null,
    });
    expect(row(task.id).archivedAt).not.toBeNull();
    expect(() => getTask(db, task.id)).toThrow(NotFoundError);

    expect(changes).toHaveLength(1);
    const [change] = changes;
    expect(change.type).toBe('converted');
    if (change.type !== 'converted') return;
    expect(change.project.id).toBe(project.id);
    expect(change.task.id).toBe(task.id);
    expect(change.task.archivedAt).not.toBeNull();
    expect(change.movedTasks.map((moved) => moved.id).sort()).toEqual([first.id, second.id].sort());
    expect(change.note?.id).toBe(note.id);
  });

  it('restoring the task brings it back without its subtasks or note', async () => {
    const task = createTask(scope, { title: 'Task' });
    const subtask = createSubtask(scope, task.id, { title: 'Sub' });
    const note = await createNote(scope, { title: 'Note', linkedTaskId: task.id });
    const project = convertTaskToProject(scope, task.id);

    archive.restoreTask(task.id);
    expect(getTask(db, task.id).archivedAt).toBeNull();
    expect(row(subtask.id)).toMatchObject({ parentTaskId: null, projectId: project.id });
    expect(getNote(scope.db, note.id)).toMatchObject({ linkedTaskId: null, projectId: project.id });
  });

  it('archiving the new project takes the moved tasks and the note with it', async () => {
    const task = createTask(scope, { title: 'Task' });
    const subtask = createSubtask(scope, task.id, { title: 'Sub' });
    const note = await createNote(scope, { title: 'Note', linkedTaskId: task.id });
    const project = convertTaskToProject(scope, task.id);

    const changed = archive.archiveProject(project.id);
    expect(changed.archivedAt).not.toBeNull();
    expect(row(subtask.id).archivedAt).not.toBeNull();
    const noteRow = db.select().from(notesTable).where(eq(notesTable.id, note.id)).get()!;
    expect(noteRow.archivedAt).not.toBeNull();
  });

  it('maps the status, and a task with no project or note makes a plain project', () => {
    const done = createTask(scope, { title: 'Done', status: TaskStatus.COMPLETED });
    expect(convertTaskToProject(scope, done.id)).toMatchObject({
      status: ProjectStatus.COMPLETED,
      color: null,
      favoritedAt: null,
    });
    const cancelled = createTask(scope, { title: 'Dropped', status: TaskStatus.CANCELLED });
    expect(convertTaskToProject(scope, cancelled.id).status).toBe(ProjectStatus.ON_HOLD);
    const fresh = createTask(scope, { title: 'Fresh' });
    const project = convertTaskToProject(scope, fresh.id);
    expect(project).toMatchObject({ status: ProjectStatus.NOT_STARTED, completedAt: null });
    expect(projects.getProjectStats(project.id).totalTasks).toBe(0);
  });

  it('converts a subtask, which leaves its parent', () => {
    const parent = createTask(scope, { title: 'Parent' });
    const subtask = createSubtask(scope, parent.id, { title: 'Sub' });
    const project = convertTaskToProject(scope, subtask.id);
    expect(project.title).toBe('Sub');
    expect(listSubtasks(db, parent.id).items).toEqual([]);
  });

  it('refuses a synced task and changes nothing; a detached one converts', () => {
    const synced = createTask(scope, { title: 'Synced' });
    linkTask(synced.id);
    expect(() => convertTaskToProject(scope, synced.id)).toThrow(ExternalReadOnlyError);
    expect(row(synced.id).archivedAt).toBeNull();
    expect(projects.listProjects().items).toEqual([]);

    const detached = createTask(scope, { title: 'Detached' });
    linkTask(detached.id, LinkState.DETACHED);
    expect(convertTaskToProject(scope, detached.id).title).toBe('Detached');
  });

  it('throws AlreadyArchivedError for an archived task and NotFoundError for an unknown one', () => {
    const task = createTask(scope, { title: 'Task' });
    archive.archiveTask(task.id);
    expect(() => convertTaskToProject(scope, task.id)).toThrow(AlreadyArchivedError);
    expect(() => convertTaskToProject(scope, 'tsk_missing' as TaskId)).toThrow(NotFoundError);
  });
});

describe('duplicateTask', () => {
  it('copies the task and its active subtree, titling only the copy', () => {
    const project = projects.createProject({ title: 'Project' });
    const task = createTask(scope, {
      title: 'Write docs',
      description: 'All of them',
      priority: TaskPriority.HIGH,
      status: TaskStatus.COMPLETED,
      startDate: START_DAY,
      dueDate: DUE_DAY,
      projectId: project.id,
      pullRequestUrl: 'https://github.com/acme/app/pull/1',
    });
    setTaskFavorite(scope, task.id, true);
    const sub = createSubtask(scope, task.id, { title: 'Outline' });
    createSubtask(scope, sub.id, { title: 'Headings' });
    const trashed = createSubtask(scope, task.id, { title: 'Trashed' });
    archive.archiveTask(trashed.id);

    const changes: Change[] = [];
    scope.changes.add((change) => changes.push(change));
    const copy = duplicateTask(scope, task.id);

    expect(copy).toMatchObject({
      title: 'Copy of Write docs',
      description: 'All of them',
      priority: TaskPriority.HIGH,
      status: TaskStatus.COMPLETED,
      completedAt: task.completedAt,
      startDate: START_DAY,
      dueDate: DUE_DAY,
      projectId: project.id,
      pullRequestUrl: 'https://github.com/acme/app/pull/1',
      parentTaskId: null,
      favoritedAt: null,
      external: null,
    });
    expect(copy.id).not.toBe(task.id);
    const [copiedSub] = listSubtasks(db, copy.id).items;
    expect(copiedSub).toMatchObject({ title: 'Outline' });
    expect(copiedSub.id).not.toBe(sub.id);
    expect(listSubtasks(db, copiedSub.id).items.map((t) => t.title)).toEqual(['Headings']);
    // the original is untouched
    expect(listSubtasks(db, task.id).items.map((t) => t.title)).toEqual(['Outline']);

    expect(changes.map((change) => change.type)).toEqual(['created', 'created', 'created']);
    expect(changes[0]).toMatchObject({ task: { id: copy.id } });
  });

  it('keeps the link and leaves the task note behind', async () => {
    const source = await createNote(scope, { title: 'Source' });
    const task = createTask(scope, { title: 'From a note', linkedNoteId: source.id });
    await createNote(scope, { title: 'Task note', linkedTaskId: task.id });
    const copy = duplicateTask(scope, task.id);
    expect(copy.linkedNoteId).toBe(source.id);
    expect(listNotes(scope.db, { linkedTaskId: copy.id }).items).toEqual([]);
  });

  it("puts a subtask's copy under the same parent", () => {
    const parent = createTask(scope, { title: 'Parent' });
    const sub = createSubtask(scope, parent.id, { title: 'Sub' });
    const copy = duplicateTask(scope, sub.id);
    expect(copy.parentTaskId).toBe(parent.id);
    expect(listSubtasks(db, parent.id).items).toHaveLength(2);
  });

  it('copies a synced task and its subtree as local tasks, top-level under a synced parent', () => {
    const parent = createTask(scope, { title: 'Synced parent' });
    linkTask(parent.id);
    const child = db
      .insert(tasksTable)
      .values({ title: 'Synced child', parentTaskId: parent.id })
      .returning()
      .get();
    linkTask(child.id);
    db.insert(tasksTable).values({ title: 'Synced grandchild', parentTaskId: child.id }).run();

    const copy = duplicateTask(scope, child.id);
    expect(copy).toMatchObject({
      title: 'Copy of Synced child',
      parentTaskId: null,
      external: null,
    });
    expect(getTask(db, copy.id).external).toBeNull();
    const [grandchild] = listSubtasks(db, copy.id).items;
    expect(grandchild).toMatchObject({ title: 'Synced grandchild', external: null });

    const parentCopy = duplicateTask(scope, parent.id);
    expect(parentCopy.external).toBeNull();
    // a local copy can be edited
    expect(updateTask(scope, parentCopy.id, { title: 'Mine' }).title).toBe('Mine');
  });

  it('throws NotFoundError for an unknown or archived task', () => {
    const task = createTask(scope, { title: 'Task' });
    archive.archiveTask(task.id);
    expect(() => duplicateTask(scope, task.id)).toThrow(NotFoundError);
    expect(() => duplicateTask(scope, 'tsk_missing' as TaskId)).toThrow(NotFoundError);
  });
});

describe('duplicateNote', () => {
  it('copies the row and the file, keeping the project but not the event link', async () => {
    const project = projects.createProject({ title: 'Project' });
    const event = new EventService(db).createEvent({
      title: 'Standup',
      startAt: START,
      endAt: DUE,
    });
    const note = await createNote(scope, {
      title: 'Minutes',
      projectId: project.id,
      linkedEventId: event.id,
      content: '# Agenda\n\n- [ ] Ship',
    });
    const changes: Change[] = [];
    scope.changes.add((change) => changes.push(change));

    const copy = await duplicateNote(scope, note.id);
    expect(copy).toMatchObject({
      title: 'Copy of Minutes',
      projectId: project.id,
      // an event has one note, the original
      linkedEventId: null,
      linkedTaskId: null,
      preview: note.preview,
    });
    expect(copy.id).not.toBe(note.id);
    expect(await readNoteContent(scope, copy.id)).toBe('# Agenda\n\n- [ ] Ship');
    const file = await readNoteFile(path.join(workspacePath, 'notes', `${copy.id}.md`));
    expect(file.content).toBe('# Agenda\n\n- [ ] Ship');
    expect(changes).toEqual([{ area: 'note', type: 'created', note: copy }]);
  });

  it("leaves a task note's copy linked to no task, and an untitled note untitled", async () => {
    const task = createTask(scope, { title: 'Task' });
    const note = await createNote(scope, { linkedTaskId: task.id });
    const copy = await duplicateNote(scope, note.id);
    expect(copy).toMatchObject({ title: '', linkedTaskId: null });
  });

  it('copies the content of a save still in flight', async () => {
    const note = await createNote(scope, { title: 'Draft', content: 'old' });
    const save = updateNoteContent(scope, note.id, 'new');
    const copy = await duplicateNote(scope, note.id);
    await save;
    expect(await readNoteContent(scope, copy.id)).toBe('new');
  });

  it('removes the copied file when the row fails, and throws NotFoundError for a missing note', async () => {
    const note = await createNote(scope, { title: 'Note', content: 'body' });
    const before = await fs.readdir(path.join(workspacePath, 'notes'));
    // the row's insert fails
    vi.spyOn(db, 'transaction').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    await expect(duplicateNote(scope, note.id)).rejects.toThrow('disk full');
    expect(await fs.readdir(path.join(workspacePath, 'notes'))).toEqual(before);

    await expect(duplicateNote(scope, 'nte_missing' as never)).rejects.toThrow(NotFoundError);
  });
});

describe('toMarkdown', () => {
  it('writes a task with its properties and its subtasks as a checklist', () => {
    const project = projects.createProject({ title: 'Auth' });
    const task = createTask(scope, {
      title: 'Ship PKCE',
      description: 'Use **S256**.\n',
      status: TaskStatus.IN_PROGRESS,
      priority: TaskPriority.HIGH,
      startDate: START_DAY,
      dueDate: DUE_DAY,
      projectId: project.id,
      pullRequestUrl: 'https://github.com/acme/app/pull/7',
    });
    const first = createSubtask(scope, task.id, {
      title: 'Verifier',
      status: TaskStatus.COMPLETED,
    });
    createSubtask(scope, first.id, { title: 'Length check' });
    createSubtask(scope, task.id, { title: 'Old flow', status: TaskStatus.CANCELLED });
    const trashed = createSubtask(scope, task.id, { title: 'Trashed' });
    archive.archiveTask(trashed.id);

    expect(taskToMarkdown(db, task.id)).toBe(
      [
        '# Ship PKCE',
        '',
        '- **Status:** In progress',
        '- **Priority:** High',
        '- **Start:** 2026-11-02',
        '- **Due:** 2026-11-09',
        '- **Project:** Auth',
        '- **Pull request:** https://github.com/acme/app/pull/7',
        '',
        'Use **S256**.',
        '',
        '## Subtasks',
        '',
        '- [x] Verifier',
        '  - [ ] Length check',
        '- [ ] ~~Old flow~~',
        '',
      ].join('\n'),
    );
  });

  it('writes a bare task as its title and properties', () => {
    const task = createTask(scope, { title: 'Quick' });
    expect(taskToMarkdown(db, task.id)).toBe(
      '# Quick\n\n- **Status:** Not started\n- **Priority:** Low\n',
    );
  });

  it('writes a project with its tasks grouped by status', () => {
    const project = projects.createProject({
      title: 'Launch',
      description: 'The **v1** launch',
      status: ProjectStatus.ACTIVE,
      dueDate: DUE_DAY,
    });
    const started = createTask(scope, {
      title: 'Landing page',
      projectId: project.id,
      status: TaskStatus.IN_PROGRESS,
    });
    // a subtask stays under its parent whatever its status
    createSubtask(scope, started.id, { title: 'Copy', status: TaskStatus.COMPLETED });
    createTask(scope, { title: 'Pricing', projectId: project.id });
    createTask(scope, { title: 'Domain', projectId: project.id, status: TaskStatus.COMPLETED });
    const trashed = createTask(scope, { title: 'Trashed', projectId: project.id });
    archive.archiveTask(trashed.id);
    createTask(scope, { title: 'Elsewhere' });

    expect(projects.toMarkdown(project.id)).toBe(
      [
        '# Launch',
        '',
        '- **Status:** Active',
        '- **Due:** 2026-11-09',
        '',
        'The **v1** launch',
        '',
        '## Not started',
        '',
        '- [ ] Pricing',
        '',
        '## In progress',
        '',
        '- [ ] Landing page',
        '  - [x] Copy',
        '',
        '## Completed',
        '',
        '- [x] Domain',
        '',
      ].join('\n'),
    );
  });

  it('writes a note as its title and content', async () => {
    const note = await createNote(scope, {
      title: 'Minutes',
      content: 'Shipped it.\n\n- [x] Ship\n',
    });
    expect(await noteToMarkdown(scope, note.id)).toBe('# Minutes\n\nShipped it.\n\n- [x] Ship\n');
    const empty = await createNote(scope, {});
    expect(await noteToMarkdown(scope, empty.id)).toBe('# Untitled\n');
  });

  it('throws NotFoundError for an archived or unknown entity, and changes nothing', async () => {
    const task = createTask(scope, { title: 'Task' });
    const project = projects.createProject({ title: 'Project' });
    const note = await createNote(scope, { title: 'Note' });
    const changes: (Change | ProjectChange)[] = [];
    scope.changes.add((change) => changes.push(change));
    projects.onChange((change) => changes.push(change));
    taskToMarkdown(db, task.id);
    projects.toMarkdown(project.id);
    await noteToMarkdown(scope, note.id);
    expect(changes).toEqual([]);

    archive.archiveTask(task.id);
    archive.archiveProject(project.id);
    expect(() => taskToMarkdown(db, task.id)).toThrow(NotFoundError);
    expect(() => projects.toMarkdown(project.id)).toThrow(NotFoundError);
    await expect(noteToMarkdown(scope, 'nte_missing' as never)).rejects.toThrow(NotFoundError);
  });
});
