import type { ProjectId, TaskId } from '@common/ids';
import {
  LinkState,
  type Project,
  ProjectStatus,
  type Task,
  type TaskDeleteResult,
  TaskStatus,
} from '@common/types';
import { externalLinks } from '@main/db/schema/integrations';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNull, SQL, sql } from 'drizzle-orm';
import { linkColumns } from '../events/refs';
import {
  assertEditable,
  assertRowEditable,
  isSynced,
  withExternalRef,
  withExternalRefs,
} from '../integrations/refs';
import { indexMentions, removeMentionItems } from '../mentions';
import type { WorkspaceScope } from '../scope';
import { indexCreatedTask, indexProject, indexTask, removeFromIndex } from '../search';
import { getSetting } from '../settings';
import {
  ExternalReadOnlyError,
  InvalidInputError,
  NotArchivedError,
  NotFoundError,
  TaskHierarchyError,
} from '../shared/errors';
import { assertNotTrashed, assertRowNotTrashed } from '../shared/trash';
import { findTask } from './queries';
import { subtreeOf, subtreeOfAll } from './subtree';
import type {
  BulkTaskPatch,
  CreateSubTaskOptions,
  CreateTaskOptions,
  CreateTaskTreeOptions,
  TaskConversion,
  UpdateTaskLinkOptions,
  UpdateTaskOptions,
} from './types';
import { isSubtask } from './utils';
import {
  copiedRows,
  linkOf,
  type NewTaskRow,
  type NewTaskValues,
  newSubtaskValues,
  newTaskValues,
  newTreeRows,
  PROJECT_STATUS_OF_TASK,
} from './values';

// The user's writes of tasks; sync's are in core/sync/write. Each checks what it is given, then writes
// the rows, their search entries and what their descriptions mention in one transaction: all of it
// commits, or none does. Given a scope whose `db` is a transaction, it runs inside it.
//
// A task in the trash opens read-only, so writing one throws AlreadyArchivedError (docs/deleting.md,
// "Writes to items in the trash"). A synced task's fields are its provider's: a write of them
// throws ExternalReadOnlyError. Each throws NotFoundError for an unknown id.

// what a task command works with
export type TaskWrite = Pick<WorkspaceScope, 'db' | 'changes' | 'now'>;

// what one works with that gives a subtask what it takes from its parent: the settings say what
export type SubtaskWrite = TaskWrite & Pick<WorkspaceScope, 'app'>;

// rows per INSERT when creating many tasks: about 15 bound values each, well under SQLite's limit
// on variables in one statement
const INSERT_CHUNK = 500;

// The completedAt of a task set to Completed: `now`, unless it is already completed, which keeps the
// time it was (setting Completed on a selection must not re-stamp the ones done long ago)
const completedAsOf = (now: Date): SQL => sql`coalesce(${tasks.completedAt}, ${now.getTime()})`;

// the columns an update sets; completedAt may be worked out from the row's own
type TaskUpdate = Partial<Omit<NewTaskValues, 'completedAt'>> & { completedAt?: Date | SQL | null };

// a local task can be created in a mirrored project: it stays local and sync never touches it
export function createTask(ws: TaskWrite, options: CreateTaskOptions): Task {
  return insertTask(ws, newTaskValues(ws.db, options, ws.now()));
}

/**
 * Creates a local subtask of `parentTaskId`, at any depth. Its project, link and due date are
 * its own where `options` gives them; left out, each is the parent's where the subtask settings
 * say a subtask takes it (`tasks.subtaskInheritanceRules`), else none. They are starting values:
 * the subtask's own from then on, and a later change to the parent's leaves them.
 */
export function createSubtask(
  ws: SubtaskWrite,
  parentTaskId: TaskId,
  options: CreateSubTaskOptions,
): Task {
  const parentTask = writableTask(ws, parentTaskId);
  // a synced parent's subtree is provider-owned; local subtasks nest at any depth
  assertRowEditable(parentTask);
  return insertTask(
    ws,
    newSubtaskValues(ws.db, parentTask, options, inheritanceRules(ws), ws.now()),
  );
}

/**
 * Creates tasks with their subtrees: every task is created, or none is when one is refused
 * (InvalidInputError). Each is checked and filled as createTask and createSubtask do. A `created`
 * is sent for each task, in the order created. Returns the tasks in that order: each before its
 * subtasks, depth first.
 */
export function createTaskTrees(ws: SubtaskWrite, trees: CreateTaskTreeOptions[]): Task[] {
  // Every row is built first, its id generated so its subtasks can name it; then they go in a few
  // hundred per statement. One insert per row would cost an import of the largest size several
  // seconds.
  return insertTasks(ws, newTreeRows(ws.db, trees, inheritanceRules(ws), ws.now()));
}

export function updateTask(ws: TaskWrite, id: TaskId, updates: UpdateTaskOptions): Task {
  assertNotTrashed(ws.db, id);
  assertEditable(ws.db, id);
  return writeTask(ws, id, updates);
}

/**
 * Sets the task's status. `completedAt` is for putting a status back (an Undo of reopening a
 * task): with Completed, the task is completed at that time again, not now. Throws
 * InvalidInputError for one given with another status, or in the future.
 */
export function updateTaskStatus(
  ws: TaskWrite,
  id: TaskId,
  newStatus: TaskStatus,
  options: { completedAt?: Date } = {},
): Task {
  const { completedAt } = options;
  const now = ws.now();
  if (completedAt !== undefined) {
    if (newStatus !== TaskStatus.COMPLETED) {
      throw new InvalidInputError('Only a completed task has a time it was completed');
    }
    if (Number.isNaN(completedAt.getTime()) || completedAt > now) {
      throw new InvalidInputError('A task cannot have been completed in the future');
    }
  }
  assertNotTrashed(ws.db, id);
  assertEditable(ws.db, id);
  // if all the tasks in a project are marked as completed, then the project shoudl be marked as completed
  // this shoudl also happen vice versa
  return writeTask(ws, id, {
    // if a task is now complete, set a new completedAt timestamp (one already complete keeps
    // the time it was completed)
    // if not, set it to null (this also applies to tasks that were once completed and have their status changed)
    // a cancelled task is closed but not completed, so it keeps completedAt null
    completedAt: newStatus === TaskStatus.COMPLETED ? (completedAt ?? completedAsOf(now)) : null,
    status: newStatus,
  });
}

export function updateTaskProject(ws: TaskWrite, id: TaskId, projectId: ProjectId | null): Task {
  // a synced task's project follows the provider; a local one can move into a mirrored project
  assertRowEditable(writableTask(ws, id));
  // a subtask's project is its own, as a Linear sub-issue's is: moving its parent leaves it
  return writeTask(ws, id, { projectId });
}

/**
 * Sets `patch` on every task in `ids`, for the selection bar: every task is changed, or none is.
 * Each is checked as its own route checks it, and one refusal fails the batch:
 *
 * - NotFoundError for an id with no task, or a `projectId` with no active project.
 * - AlreadyArchivedError for a task in the trash, which opens read-only.
 * - ExternalReadOnlyError for a synced task (its provider owns these fields). The whole batch is
 *   refused rather than skipping it, so the user sees why nothing changed, not a half-applied
 *   selection; detaching it first makes it editable.
 *
 * A status sets completedAt as updateTaskStatus does. An `updated` is sent for each task, in the
 * order of `ids`. Returns the tasks in that order; a repeated id counts once.
 */
export function updateTasks(ws: TaskWrite, ids: TaskId[], patch: BulkTaskPatch): Task[] {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return [];
  const { status, priority, dueDate, projectId } = patch;
  const values: TaskUpdate = {};
  if (status !== undefined) {
    values.status = status;
    // a cancelled task is closed but not completed, so it keeps completedAt null
    values.completedAt = status === TaskStatus.COMPLETED ? completedAsOf(ws.now()) : null;
  }
  if (priority !== undefined) values.priority = priority;
  if (dueDate !== undefined) values.dueDate = dueDate;
  if (projectId !== undefined) values.projectId = projectId;
  if (Object.keys(values).length === 0) {
    throw new InvalidInputError('A bulk update needs at least one field to set');
  }

  return ws.db.transaction((tx) => {
    const existing = withExternalRefs(
      tx,
      tx.select().from(tasks).where(inArray(tasks.id, uniqueIds)).all(),
    );
    const byId = new Map(existing.map((task) => [task.id, task]));
    for (const id of uniqueIds) {
      const task = byId.get(id);
      if (!task) throw new NotFoundError(id);
      assertRowNotTrashed(task);
      assertRowEditable(task);
    }
    if (projectId) {
      const project = tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, projectId), isNull(projects.archivedAt)))
        .get();
      if (!project) throw new NotFoundError(projectId);
    }

    const rows = tx.update(tasks).set(values).where(inArray(tasks.id, uniqueIds)).returning().all();
    const updatedById = new Map(rows.map((row) => [row.id, row]));
    const updated = uniqueIds.map((id) => ({
      ...updatedById.get(id)!,
      external: byId.get(id)!.external,
    }));
    for (const task of updated) taskUpdated({ ...ws, db: tx }, task);
    return updated;
  });
}

/**
 * Sets the task's link, replacing both: an event or a note, or neither. Links are DevBrain's
 * own, so a synced task takes one too. Every task carries its own link, a subtask included: only
 * this task changes, and its subtasks keep theirs.
 */
export function updateTaskLinks(ws: TaskWrite, id: TaskId, options: UpdateTaskLinkOptions): Task {
  writableTask(ws, id);

  if (options.linkedEventId && options.linkedNoteId) {
    throw new InvalidInputError('Tasks cannot be linked to both an event and a note');
  }

  // synchronous from here to the update, so the occurrence it names can't get a row or be cancelled
  // in between
  return writeTask(ws, id, {
    ...linkColumns(ws.db, options.linkedEventId, options.linkedEventOriginalStart),
    linkedNoteId: options.linkedNoteId ?? null,
  });
}

// makes an existing subtask a top level task
export function promoteSubtask(ws: TaskWrite, id: TaskId): Task {
  const task = writableTask(ws, id);
  assertRowEditable(task);

  if (!isSubtask(task)) {
    throw new TaskHierarchyError(id, 'not_subtask', 'Task is not a subtask');
  }
  return writeTask(ws, id, { parentTaskId: null });
}

/**
 * Makes a task a subtask of another (or moves a subtask under a new parent). It keeps its own
 * project and link; where it has none, it takes the new parent's, if the subtask settings say a
 * subtask takes it (`tasks.subtaskInheritanceRules`), as a subtask made without one does. Its due
 * date and its own subtasks are left as they are.
 */
export function demoteTask(ws: SubtaskWrite, id: TaskId, newParentId: TaskId): Task {
  if (id === newParentId) {
    throw new TaskHierarchyError(id, 'cycle', 'Tasks cannot be their own parent');
  }

  const task = writableTask(ws, id);
  const parentTask = writableTask(ws, newParentId);
  // both sides are guarded; local tasks nest at any depth
  assertRowEditable(task);
  assertRowEditable(parentTask);

  const cycle = ws.db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.id, newParentId), inArray(tasks.id, subtreeOf(id))))
    .limit(1)
    .get();
  if (cycle) {
    throw new TaskHierarchyError(id, 'cycle', 'Tasks cannot become a subtask of their own subtask');
  }

  const inherits = inheritanceRules(ws);
  const unlinked = task.linkedEventId === null && task.linkedNoteId === null;
  return writeTask(ws, id, {
    parentTaskId: newParentId,
    ...(inherits.project && task.projectId === null && { projectId: parentTask.projectId }),
    ...(inherits.link && unlinked && linkOf(parentTask)),
  });
}

/**
 * Turns a task into a project (the task page's Convert to project), in one transaction:
 *
 * - The project takes the task's title, description, start and due dates, and the colour of the
 *   task's project if it has one. Its status follows the task's (in progress → active, completed
 *   → completed, cancelled → on hold, else not started).
 * - The task's active subtasks become top-level tasks of the project. Their own subtasks stay
 *   under them, and their whole subtrees join the project. They keep their own event or note link, as a
 *   promoted subtask does.
 * - The task's task note (the note whose `linkedTaskId` is the task) moves to the project and
 *   links to no task, so archiving the task leaves it out.
 * - The task is archived (it can be restored from the trash). It keeps its own link: a project
 *   has none. Its favorite moves to the project: the project is what the user starred now.
 *
 * One `converted` change is sent. Returns the new project. Throws ExternalReadOnlyError for a
 * synced task: its provider owns it, so it is detached first.
 */
export function convertTaskToProject(ws: TaskWrite, id: TaskId): Project {
  return ws.db.transaction((tx) => {
    const row = tx.select().from(tasks).where(eq(tasks.id, id)).get();
    if (!row) throw new NotFoundError(id);
    assertRowNotTrashed(row);
    assertRowEditable(withExternalRef(tx, row));

    const color = row.projectId
      ? (tx
          .select({ color: projects.color })
          .from(projects)
          .where(eq(projects.id, row.projectId))
          .get()?.color ?? null)
      : null;
    const now = ws.now();
    const status = PROJECT_STATUS_OF_TASK[row.status];
    const projectRow = tx
      .insert(projects)
      .values({
        title: row.title,
        description: row.description,
        startDate: row.startDate,
        dueDate: row.dueDate,
        color,
        status,
        completedAt: status === ProjectStatus.COMPLETED ? (row.completedAt ?? now) : null,
        favoritedAt: row.favoritedAt,
      })
      .returning()
      .get();

    const childIds = tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.parentTaskId, id), isNull(tasks.archivedAt)))
      .all()
      .map((child) => child.id);
    let movedRows: Task[] = [];
    if (childIds.length > 0) {
      // archived rows in their subtrees too, so a restore puts them back in the project
      tx.update(tasks)
        .set({ projectId: projectRow.id })
        .where(inArray(tasks.id, subtreeOfAll(childIds)))
        .run();
      movedRows = tx
        .update(tasks)
        .set({ parentTaskId: null })
        .where(inArray(tasks.id, childIds))
        .returning()
        .all();
    }

    const note =
      tx
        .update(notes)
        .set({ projectId: projectRow.id, linkedTaskId: null })
        .where(and(eq(notes.linkedTaskId, id), isNull(notes.archivedAt)))
        .returning()
        .get() ?? null;

    // what is left below the task is archived already, so only its own row changes
    const archived = tx
      .update(tasks)
      .set({ archivedAt: now, favoritedAt: null })
      .where(eq(tasks.id, id))
      .returning()
      .get();

    const conversion: TaskConversion = {
      task: withExternalRef(tx, archived),
      project: { ...projectRow, external: null },
      movedTasks: withExternalRefs(tx, movedRows),
      note,
    };
    const { project } = conversion;
    // The task went to the trash and its project, with its description, took its place; nothing
    // searched for in the moved tasks or the note changed. The task's own mentions stay, left out
    // of lists until it is restored
    removeFromIndex(tx, [id]);
    indexProject(tx, project);
    indexMentions({ ...ws, db: tx }, project.id, project.description);
    ws.changes.emit({ area: 'task', type: 'converted', ...conversion });
    return project;
  });
}

/**
 * Copies a task with its active subtasks at any depth (the menus' Duplicate), in one
 * transaction. The copy is titled "Copy of …"; its subtasks keep their titles. Every other field
 * is copied as it is: status (and completedAt), priority, dates, project, link and pull request.
 * Its favorite, views and task note are not: a task has at most one task note.
 *
 * A copy is always local: a synced task (and its synced subtree) is copied as local tasks, which
 * sync never touches. A subtask's copy goes under the same parent, unless that parent is synced
 * (a synced task only has synced tasks below it): then it is a top-level task.
 *
 * A `created` is sent for each new task, the copy first. Returns the copy. Throws NotFoundError
 * for an unknown or archived task.
 */
export function duplicateTask(ws: TaskWrite, id: TaskId): Task {
  const subtree = ws.db
    .select()
    .from(tasks)
    .where(and(inArray(tasks.id, subtreeOf(id)), isNull(tasks.archivedAt)))
    .orderBy(tasks.createdAt, tasks.id)
    .all();
  const root = subtree.find((row) => row.id === id);
  if (!root) throw new NotFoundError(id);

  let parentTaskId: TaskId | null = null;
  if (root.parentTaskId) {
    const parent = ws.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, root.parentTaskId), isNull(tasks.archivedAt)))
      .get();
    if (parent && !isSynced(withExternalRef(ws.db, parent))) parentTaskId = parent.id;
  }
  return insertTasks(ws, copiedRows(root, subtree, parentTaskId))[0];
}

/**
 * Deletes an archived task for good (the UI calls archived items "in the trash"; deleting is
 * only offered there), with every task below it at any depth: the `parentTaskId` foreign key
 * cascades. The task and everything below it must be archived, or it throws NotArchivedError:
 * archiving takes the whole subtree along, and sync, which archives a removed task on its own,
 * makes its sub-issues that stay top-level. The check guards against a live task below it
 * anyway, which a delete must not take with it.
 *
 * What only pointed at them is kept, by the foreign keys' `set null`: their task notes lose
 * `linkedTaskId` (so a task still has at most one task note, now none), and nothing else links to
 * a task. Their external links cascade; favorites and recents are columns of the rows and go
 * with them.
 *
 * Synced tasks: a synced task belongs to its provider, is never archived, and leaves only
 * through sync; it is refused (ExternalReadOnlyError is checked too, as archive does). A detached
 * task is the user's own copy, and deleting it deletes only that copy: nothing is recorded for
 * sync. If the provider later sends the same item again (it is still assigned and changes, or is
 * assigned again), sync treats it as never mirrored and adds it as a new synced task. The same
 * holds for a removed task (archived by sync).
 *
 * Throws NotFoundError for an unknown id, and NotArchivedError for one not in the trash.
 */
export function deleteTask(ws: TaskWrite, id: TaskId): TaskDeleteResult {
  return ws.db.transaction((tx) => {
    // the task first: subtreeOf starts from the id itself
    const subtree = tx
      .select({
        taskId: tasks.id,
        archivedAt: tasks.archivedAt,
        state: externalLinks.state,
      })
      .from(tasks)
      .leftJoin(externalLinks, eq(externalLinks.taskId, tasks.id))
      .where(inArray(tasks.id, subtreeOf(id)))
      .all();
    if (!subtree.some((row) => row.taskId === id)) throw new NotFoundError(id);
    if (subtree.some((row) => row.archivedAt === null)) throw new NotArchivedError(id);
    // a synced task is never archived; checked anyway, as archive does
    if (subtree.some((row) => row.state === LinkState.SYNCED)) {
      throw new ExternalReadOnlyError(id);
    }

    const taskIds = [id, ...subtree.map((row) => row.taskId).filter((taskId) => taskId !== id)];
    // read before the delete clears their link
    const unlinkedNoteIds = tx
      .select({ id: notes.id })
      .from(notes)
      .where(inArray(notes.linkedTaskId, taskIds))
      .all()
      .map((row) => row.id);

    tx.delete(tasks).where(inArray(tasks.id, taskIds)).run();
    removeFromIndex(tx, taskIds);
    removeMentionItems({ ...ws, db: tx }, taskIds);

    const result: TaskDeleteResult = { taskIds, unlinkedNoteIds };
    ws.changes.emit({ area: 'task', type: 'deleted', ...result });
    return result;
  });
}

// what a subtask made without its own takes from its parent, as the settings now say
function inheritanceRules({ app }: Pick<SubtaskWrite, 'app'>) {
  return getSetting(app, 'settings.tasks').subtaskInheritanceRules;
}

// A task a user's write may change: NotFoundError for an unknown id, AlreadyArchivedError for one
// in the trash. Whether a synced task may take the write is the caller's to check.
function writableTask({ db }: Pick<TaskWrite, 'db'>, id: TaskId): Task {
  const task = findTask(db, id, { includeArchived: true });
  assertRowNotTrashed(task);
  return task;
}

function insertTask(ws: TaskWrite, values: NewTaskValues): Task {
  return ws.db.transaction((tx) => {
    const row = tx.insert(tasks).values(values).returning().get();
    // a new task is local, so it has no link
    const task = { ...row, external: null };
    taskCreated({ ...ws, db: tx }, task);
    return task;
  });
}

// Inserts new local task rows a few hundred per statement, parents before their subtasks, and
// returns them as tasks in the order given.
function insertTasks(ws: TaskWrite, rows: NewTaskRow[]): Task[] {
  return ws.db.transaction((tx) => {
    const inserted = new Map<TaskId, Task>();
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      const chunk = tx
        .insert(tasks)
        .values(rows.slice(i, i + INSERT_CHUNK))
        .returning()
        .all();
      for (const row of chunk) inserted.set(row.id, { ...row, external: null });
    }
    // RETURNING gives no order, so the tasks are put back in the order built
    const created = rows.map(({ id }) => inserted.get(id)!);
    for (const task of created) taskCreated({ ...ws, db: tx }, task);
    return created;
  });
}

// Updates one task's row, and returns it as every read does, with `external`. Throws NotFoundError
// when there is no row to update.
function writeTask(ws: TaskWrite, id: TaskId, values: TaskUpdate): Task {
  return ws.db.transaction((tx) => {
    const row = tx.update(tasks).set(values).where(eq(tasks.id, id)).returning().get();
    if (!row) throw new NotFoundError(id);
    const task = withExternalRef(tx, row);
    taskUpdated({ ...ws, db: tx }, task);
    return task;
  });
}

// What follows a task's insert: search and mentions take it in, and its `created` is sent. It has
// no search entry to replace: inserting alone keeps an import linear.
function taskCreated(ws: TaskWrite, task: Task): void {
  indexCreatedTask(ws.db, task);
  indexMentions(ws, task.id, task.description);
  ws.changes.emit({ area: 'task', type: 'created', task });
}

// What follows a task's update: search and mentions follow its text, and its `updated` is sent. A
// task in the trash stays out of search; restoring it brings it back. Text that did not change is
// indexed as it was, and announces no mention.
function taskUpdated(ws: TaskWrite, task: Task): void {
  if (task.archivedAt === null) indexTask(ws.db, task);
  indexMentions(ws, task.id, task.description);
  ws.changes.emit({ area: 'task', type: 'updated', task });
}
