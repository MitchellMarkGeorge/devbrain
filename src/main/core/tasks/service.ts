import { generateId, ProjectId, TaskId } from '@common/ids';
import { tasks } from '@main/db/schema/tasks';
import { projects } from '@main/db/schema/projects';
import { notes } from '@main/db/schema/notes';
import { externalLinks } from '@main/db/schema/integrations';
import {
  eq,
  inArray,
  and,
  isNull,
  SQL,
  sql,
  desc,
  or,
  notExists,
  count,
  gte,
  lt,
} from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  DateString,
  LinkState,
  Note,
  Page,
  Project,
  ProjectStatus,
  SubtaskListItem,
  Task,
  TaskDeleteResult,
  TaskListItem,
  TaskPriority,
  TaskTreeItem,
  TaskStatus,
} from '@common/types';
import {
  BulkTaskPatch,
  CreateSubTaskOptions,
  CreateSubtaskTreeOptions,
  CreateTaskOptions,
  CreateTaskTreeOptions,
  TaskFilterOptions,
  TaskSortOptions,
  UpdateTaskLinkOptions,
  UpdateTaskOptions,
} from './types';
import {
  ExternalReadOnlyError,
  InvalidInputError,
  NotArchivedError,
  NotFoundError,
  TaskHierarchyError,
} from '../shared/errors';
import { copyTitle, isSubtask } from './utils';
import { FALLBACK_TASK_DEFAULTS, type SubtaskInheritanceRules } from './defaults';
import { subtreeOf, subtreeOfAll } from './subtree';
import { withListDetails, withSubtaskListDetails } from './details';
import { taskFilter, taskFilterClauses, taskPager } from './filter';
import { expandRoots, subtreeRows, TreeRow } from './tree';
import { alias } from 'drizzle-orm/sqlite-core';
import { toExportedTasks } from '../transfer/task-format';
import { taskAsMarkdown } from '../transfer/markdown-copy';
import { keyset, PageOptions } from '../shared/pagination';
import {
  assertEditable,
  assertRowEditable,
  isSynced,
  withExternalRef,
  withExternalRefs,
} from '../integrations/refs';
import { ChangeListener, ChangeListeners } from '../shared/changes';
import { linkColumns, linkFilter } from '../events/refs';
import { assertLinkable, assertNotTrashed, assertRowNotTrashed } from '../shared/trash';
import { assertHasValues } from '../shared/filters';
import { jsonList, type Db } from '../shared/db';

// the columns a new task is inserted with; the database fills in its id (unless given) and stamps
type NewTaskValues = Pick<
  Task,
  | 'title'
  | 'description'
  | 'status'
  | 'priority'
  | 'startDate'
  | 'dueDate'
  | 'parentTaskId'
  | 'projectId'
  | 'linkedEventId'
  | 'linkedEventOriginalStart'
  | 'linkedNoteId'
  | 'pullRequestUrl'
  | 'completedAt'
>;

// what a subtask takes from its parent
type SubtaskParent = Pick<
  Task,
  'id' | 'dueDate' | 'projectId' | 'linkedNoteId' | 'linkedEventId' | 'linkedEventOriginalStart'
>;

type TaskLinkColumns = Pick<Task, 'linkedNoteId' | 'linkedEventId' | 'linkedEventOriginalStart'>;

// rows per INSERT in createTaskTrees: about 15 bound values each, well under SQLite's limit on
// variables in one statement
const INSERT_CHUNK = 500;

// the status a project made from a task starts in
const PROJECT_STATUS_OF_TASK: Record<TaskStatus, ProjectStatus> = {
  [TaskStatus.NOT_STARTED]: ProjectStatus.NOT_STARTED,
  [TaskStatus.IN_PROGRESS]: ProjectStatus.ACTIVE,
  [TaskStatus.COMPLETED]: ProjectStatus.COMPLETED,
  [TaskStatus.CANCELLED]: ProjectStatus.ON_HOLD,
};

// What convertToProject made and changed, for its `converted` change.
export interface TaskConversion {
  // the task as archived
  task: Task;
  project: Project;
  // the task's subtasks, now top-level tasks of the project
  movedTasks: Task[];
  // the task's task note, now the project's and linked to no task; null when it had none
  note: Note | null;
}

// The row createTask inserts: a local top-level task, its event link normalized (linkColumns) in
// `db`, which may be the caller's transaction. Throws InvalidInputError for both links, and what
// normalize refuses.
function newTaskValues(db: Db, options: CreateTaskOptions): NewTaskValues {
  if (options.linkedEventId && options.linkedNoteId) {
    throw new InvalidInputError('Tasks cannot be linked to both an event and a note');
  }
  return {
    title: options.title,
    description: options.description ?? null,
    status: options.status ?? TaskStatus.NOT_STARTED,
    priority: options.priority ?? TaskPriority.LOW,
    dueDate: options.dueDate ?? null,
    startDate: options.startDate ?? null,
    // subtasts are created seperately
    parentTaskId: null,
    projectId: options.projectId ?? null,
    // only one of theses should be defined if at all
    linkedNoteId: options.linkedNoteId ?? null,
    ...linkColumns(db, options.linkedEventId, options.linkedEventOriginalStart),
    pullRequestUrl: options.pullRequestUrl ?? null,
    completedAt: options.status === TaskStatus.COMPLETED ? new Date() : null,
  };
}

// The parent's link, or no link.
function linkOf(parent: SubtaskParent | null): TaskLinkColumns {
  return {
    linkedNoteId: parent?.linkedNoteId ?? null,
    linkedEventId: parent?.linkedEventId ?? null,
    linkedEventOriginalStart: parent?.linkedEventOriginalStart ?? null,
  };
}

// The row createSubtask inserts under `parent`. Its project, link and due date are its own where
// given (null: none); left out, each is the parent's where `inherits` says a subtask takes it, else
// none. A link of its own is normalized (linkColumns) in `db`, which may be the caller's
// transaction. Throws InvalidInputError for both links, and what normalize refuses.
function newSubtaskValues(
  db: Db,
  parent: SubtaskParent,
  options: CreateSubTaskOptions,
  inherits: SubtaskInheritanceRules,
): NewTaskValues {
  if (options.linkedEventId && options.linkedNoteId) {
    throw new InvalidInputError('Tasks cannot be linked to both an event and a note');
  }
  // either link given (or null) says the subtask's link: the other is then none
  const ownLink = options.linkedEventId !== undefined || options.linkedNoteId !== undefined;
  const link: TaskLinkColumns = ownLink
    ? {
        linkedNoteId: options.linkedNoteId ?? null,
        ...linkColumns(db, options.linkedEventId, options.linkedEventOriginalStart),
      }
    : linkOf(inherits.link ? parent : null);
  return {
    title: options.title,
    description: options.description ?? null,
    status: options.status ?? TaskStatus.NOT_STARTED,
    priority: options.priority ?? TaskPriority.LOW,
    dueDate:
      options.dueDate !== undefined ? options.dueDate : inherits.dueDate ? parent.dueDate : null,
    startDate: options.startDate ?? null,
    parentTaskId: parent.id,
    projectId:
      options.projectId !== undefined
        ? options.projectId
        : inherits.project
          ? parent.projectId
          : null,
    ...link,
    pullRequestUrl: options.pullRequestUrl ?? null,
    completedAt: options.status === TaskStatus.COMPLETED ? new Date() : null,
  };
}

// What a write changed, for in-process subscribers: the workspace keeps search in step, and the IPC
// layer will forward them to the renderer. Sent after the write commits, with the row as written.
// `deleted` is sent as the delete's last step, inside its transaction, so search drops the rows in
// the same commit (as an archive does). `converted` names the project a task became and every row
// that conversion changed, after its commit.
export type TaskChange =
  | { type: 'created'; task: Task }
  | { type: 'updated'; task: Task }
  | ({ type: 'converted' } & TaskConversion)
  | ({ type: 'deleted' } & TaskDeleteResult);

// The completedAt of a task set to Completed: now, unless it is already completed, which keeps the
// time it was (setting Completed on a selection must not re-stamp the ones done long ago)
const completedNow = (): SQL => sql`coalesce(${tasks.completedAt}, ${Date.now()})`;

export class TaskService {
  private readonly changes = new ChangeListeners<TaskChange>('Task');

  /**
   * `subtaskInheritanceRules` says what a subtask made without its own takes from its parent, read at each
   * write (the `tasks.subtaskInheritanceRules` setting); left out, the project, the link and the due date.
   */
  constructor(
    private readonly db: BetterSQLite3Database,
    private readonly subtaskInheritanceRules: () => SubtaskInheritanceRules = () =>
      FALLBACK_TASK_DEFAULTS.subtaskInheritanceRules,
  ) {}

  // returns a function that unsubscribes the listener
  onChange(listener: ChangeListener<TaskChange>): () => void {
    return this.changes.add(listener);
  }

  // A task in the trash is found only with `includeArchived` (Trash opens it read-only)
  /**
   * The task as the task list shows it: its row with its provider ref, subtask progress, parent,
   * project and link (withListDetails), so its page and sheet draw them as its row does, whatever
   * the project's status. Throws NotFoundError for an unknown task, or an archived one unless
   * `includeArchived`.
   */
  getById(id: TaskId, options: { includeArchived?: boolean } = {}): TaskListItem {
    return withListDetails(this.db, [this.findTask(id, options)])[0];
  }

  getByIds(ids: TaskId[]): Task[] {
    return withExternalRefs(this.db, this.activeTasks(inArray(tasks.id, jsonList(ids))).all());
  }

  // the task's row with its provider ref, for the checks before a write: what they read, without
  // the list's details. Throws NotFoundError as getById does.
  private findTask(id: TaskId, options: { includeArchived?: boolean } = {}): Task {
    const row = options.includeArchived
      ? this.db.select().from(tasks).where(eq(tasks.id, id)).limit(1).get()
      : this.activeTasks(eq(tasks.id, id)).limit(1).get();
    if (!row) throw new NotFoundError(id);
    return withExternalRef(this.db, row);
  }

  // a local task can be created in a mirrored project: it stays local and sync never touches it
  createTask(options: CreateTaskOptions): Task {
    const row = this.db.insert(tasks).values(newTaskValues(this.db, options)).returning().get();
    // a new task is local, so it has no link
    const insertedTask = { ...row, external: null };
    this.changes.emit({ type: 'created', task: insertedTask });
    return insertedTask;
  }

  /**
   * Creates a local subtask of `parentTaskId`, at any depth. Its project, link and due date are
   * its own where `options` gives them; left out, each is the parent's where the subtask settings
   * say a subtask takes it (`subtaskInheritanceRules`), else none. They are starting values: the subtask's
   * own from then on, and a later change to the parent's leaves them.
   */
  createSubtask(parentTaskId: TaskId, options: CreateSubTaskOptions): Task {
    // throws NotFoundError when no task matches the provided id, AlreadyArchivedError for one in
    // the trash
    const parentTask = this.writableTask(parentTaskId);
    // a synced parent's subtree is provider-owned; local subtasks nest at any depth
    assertRowEditable(parentTask);

    const row = this.db
      .insert(tasks)
      .values(newSubtaskValues(this.db, parentTask, options, this.subtaskInheritanceRules()))
      .returning()
      .get();
    const insertedTask = { ...row, external: null };
    this.changes.emit({ type: 'created', task: insertedTask });
    return insertedTask;
  }

  /**
   * Creates tasks with their subtrees, all in one transaction: every task is created, or none is
   * when one is refused (InvalidInputError). Each is checked and filled as createTask and
   * createSubtask do. A `created` is sent for each task, in the order created, as the transaction's
   * last step, so what listeners write (the search index) commits with the rows.
   * Returns the tasks in that order: each before its subtasks, depth first.
   */
  createTaskTrees(trees: CreateTaskTreeOptions[]): Task[] {
    return this.db.transaction((tx) => {
      const { tasks: created, emitCreated } = this.insertTaskTrees(tx, trees);
      emitCreated();
      return created;
    });
  }

  /**
   * Inserts tasks with their subtrees as createTaskTrees does, in the caller's transaction `tx`,
   * and sends nothing: for a write that creates tasks with other rows, such as a project with its
   * first tasks (ProjectService.createProject). Returns the tasks, each before its subtasks, and
   * `emitCreated`, which sends their `created` changes in that order: call it once `tx` has
   * committed (or as its last step, when listeners' writes must commit with it).
   */
  insertTaskTrees(
    tx: Db,
    trees: CreateTaskTreeOptions[],
  ): { tasks: Task[]; emitCreated: () => void } {
    // Every row is built first, its id generated so its subtasks can name it, parents before their
    // subtasks; then they go in a few hundred per statement. One insert per row would cost an
    // import of the largest size several seconds.
    const rows: (NewTaskValues & { id: TaskId })[] = [];
    const add = (values: NewTaskValues): SubtaskParent => {
      const row = { ...values, id: generateId('task') };
      rows.push(row);
      return {
        id: row.id,
        dueDate: row.dueDate ?? null,
        projectId: row.projectId ?? null,
        linkedNoteId: row.linkedNoteId ?? null,
        linkedEventId: row.linkedEventId ?? null,
        linkedEventOriginalStart: row.linkedEventOriginalStart ?? null,
      };
    };
    const inherits = this.subtaskInheritanceRules();
    const addSubtasks = (parent: SubtaskParent, subtasks: CreateSubtaskTreeOptions[] = []) => {
      for (const subtask of subtasks) {
        addSubtasks(add(newSubtaskValues(tx, parent, subtask, inherits)), subtask.subtasks);
      }
    };
    for (const tree of trees) addSubtasks(add(newTaskValues(tx, tree)), tree.subtasks);

    const created = this.insertRows(tx, rows);
    const emitCreated = () => {
      for (const task of created) this.changes.emit({ type: 'created', task });
    };
    return { tasks: created, emitCreated };
  }

  listTasks(
    filter: TaskFilterOptions = {},
    sort: TaskSortOptions = { sortBy: 'createdAt' },
    page: PageOptions = {},
  ): Page<TaskListItem> {
    const pager = taskPager(sort, page);
    const rows = this.db
      .select()
      .from(tasks)
      .where(and(...taskFilterClauses(tasks, this.storedFilter(filter)), pager.after))
      .orderBy(...pager.orderBy)
      .limit(pager.fetchLimit)
      .all();

    // filled after the page is cut, so the lookups cover only the rows returned
    const result = pager.toPage(rows);
    return { ...result, items: withListDetails(this.db, result.items) };
  }

  /**
   * Every task due from `start` up to the day before `end` (days, `end` exclusive), by due date
   * then id, unpaged: the calendar's visible range, which bounds it as a page would. Archived
   * tasks are left out, as `listTasks` leaves them out; closed ones are in.
   */
  listDueBetween(start: DateString, end: DateString): TaskListItem[] {
    const rows = this.db
      .select()
      .from(tasks)
      .where(
        and(...taskFilterClauses(tasks, {}), gte(tasks.dueDate, start), lt(tasks.dueDate, end)),
      )
      .orderBy(tasks.dueDate, tasks.id)
      .all();
    return withListDetails(this.db, rows);
  }

  /**
   * How many tasks match `filter`: every one `listTasks` would list over all its pages (archived
   * tasks left out as it leaves them), without loading them. Home counts the tasks due today and
   * the overdue ones with it, and loads only the few it shows.
   */
  countTasks(filter: TaskFilterOptions = {}): number {
    const row = this.db
      .select({ count: count() })
      .from(tasks)
      .where(and(...taskFilterClauses(tasks, this.storedFilter(filter))))
      .get();
    return row?.count ?? 0;
  }

  /**
   * A page of the task list as a tree, for the tasks pages' list and grouped views. The page holds
   * `limit` roots in `sort`'s order (tasks matching `filter` whose parent is missing or doesn't
   * match it), each followed by its matching subtasks at any depth, in tree order with siblings in
   * `sort`'s order. A subtask whose parent is filtered out is a root, and keeps its parent's
   * summary. A root with more than `INLINE_SUBTREE_LIMIT` matching subtasks comes alone, with
   * `subtreeSize`; `listSubtree` loads them. The cursor is the last root's, so a page has `limit`
   * roots and as many rows as their subtrees add up to.
   */
  listTaskTree(
    filter: TaskFilterOptions = {},
    sort: TaskSortOptions = { sortBy: 'createdAt' },
    page: PageOptions = {},
  ): Page<TaskTreeItem> {
    filter = this.storedFilter(filter);
    const match = taskFilter(tasks, filter);
    // the row's parent, read against the same filter (typed as the table: see `TasksTable`)
    const parent = alias(tasks, 'parent') as unknown as typeof tasks;
    const isRoot = or(
      isNull(tasks.parentTaskId),
      notExists(
        this.db
          .select({ id: parent.id })
          .from(parent)
          .where(and(eq(parent.id, tasks.parentTaskId), taskFilter(parent, filter))),
      ),
    );
    const pager = taskPager(sort, page);
    const roots = this.db
      .select()
      .from(tasks)
      .where(and(match, isRoot, pager.after))
      .orderBy(...pager.orderBy)
      .limit(pager.fetchLimit)
      .all();

    const result = pager.toPage(roots);
    return {
      ...result,
      items: this.withTreeDetails(expandRoots(this.db, result.items, filter, sort)),
    };
  }

  /**
   * The matching subtasks of a root that `listTaskTree` sent alone (its `subtreeSize`), at any
   * depth, in tree order with siblings in `sort`'s order; depths count from the root's own
   * subtasks (1). The same rows `listTaskTree` would have placed under it.
   */
  listSubtree(
    rootId: TaskId,
    filter: TaskFilterOptions = {},
    sort: TaskSortOptions = { sortBy: 'createdAt' },
  ): TaskTreeItem[] {
    const root = this.db.select().from(tasks).where(eq(tasks.id, rootId)).get();
    if (!root) throw new NotFoundError(rootId);
    return this.withTreeDetails(subtreeRows(this.db, root, this.storedFilter(filter), sort));
  }

  // the filter with its event link as stored refs hold it (linkFilter): a series and the start of
  // an occurrence with an override become the override
  private storedFilter(filter: TaskFilterOptions): TaskFilterOptions {
    const link = linkFilter(this.db, filter.eventId, filter.eventOriginalStart);
    if (!link) return filter;
    return {
      ...filter,
      eventId: link.linkedEventId,
      eventOriginalStart: link.linkedEventOriginalStart,
    };
  }

  // the list's details on rows placed in the tree, keeping their place
  private withTreeDetails(rows: TreeRow[]): TaskTreeItem[] {
    return withListDetails(this.db, rows).map((item, i) => ({
      ...item,
      depth: rows[i].depth,
      subtreeSize: rows[i].subtreeSize,
    }));
  }

  listSubtasks(parentTaskId: TaskId, page: PageOptions = {}): Page<SubtaskListItem> {
    const pager = keyset<Task>(
      {
        sortKey: 'created',
        sortColumn: tasks.createdAt,
        idColumn: tasks.id,
        direction: 'desc',
        sortValue: (row) => row.createdAt,
        id: (row) => row.id,
      },
      page,
    );

    const rows = this.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.parentTaskId, parentTaskId), isNull(tasks.archivedAt), pager.after))
      .orderBy(...pager.orderBy)
      .limit(pager.fetchLimit)
      .all();

    // filled after the page is cut, so the lookups cover only the rows returned
    const result = pager.toPage(rows);
    return { ...result, items: withSubtaskListDetails(this.db, result.items) };
  }

  updateTask(id: TaskId, updates: UpdateTaskOptions): Task {
    assertNotTrashed(this.db, id);
    assertEditable(this.db, id);
    assertHasValues(updates);
    const row = this.db.update(tasks).set(updates).where(eq(tasks.id, id)).returning().get();
    return this.updated(id, row);
  }

  /**
   * Sets the task's status. `completedAt` is for putting a status back (an Undo of reopening a
   * task): with Completed, the task is completed at that time again, not now. Throws
   * InvalidInputError for one given with another status, or in the future.
   */
  updateStatus(id: TaskId, newStatus: TaskStatus, options: { completedAt?: Date } = {}): Task {
    const { completedAt } = options;
    if (completedAt !== undefined) {
      if (newStatus !== TaskStatus.COMPLETED) {
        throw new InvalidInputError('Only a completed task has a time it was completed');
      }
      if (Number.isNaN(completedAt.getTime()) || completedAt.getTime() > Date.now()) {
        throw new InvalidInputError('A task cannot have been completed in the future');
      }
    }
    assertNotTrashed(this.db, id);
    assertEditable(this.db, id);
    const row = this.db
      .update(tasks)
      .set({
        // if a task is now complete, set a new completedAt timestamp (one already complete keeps
        // the time it was completed)
        // if not, set it to null (this also applies to tasks that were once completed and have their status changed)
        // a cancelled task is closed but not completed, so it keeps completedAt null
        completedAt: newStatus === TaskStatus.COMPLETED ? (completedAt ?? completedNow()) : null,
        status: newStatus,
      })
      .where(eq(tasks.id, id))
      .returning()
      .get();

    // if all the tasks in a project are marked as completed, then the project shoudl be marked as completed
    // this shoudl also happen vice versa
    return this.updated(id, row);
  }

  updateProject(id: TaskId, projectId: ProjectId | null): Task {
    const task = this.writableTask(id);
    // a synced task's project follows the provider; a local one can move into a mirrored project
    assertRowEditable(task);
    if (projectId !== null && projectId !== task.projectId) assertLinkable(this.db, projectId);

    // a subtask's project is its own, as a Linear sub-issue's is: moving its parent leaves it
    const row = this.db
      .update(tasks)
      .set({
        projectId,
      })
      .where(eq(tasks.id, id))
      .returning()
      .get();
    return this.updated(id, row);
  }

  /**
   * Sets `patch` on every task in `ids`, for the selection bar, in one transaction: every task is
   * changed, or none is. Each is checked as its own route checks it, and one refusal fails the
   * batch:
   *
   * - NotFoundError for an id with no task, or a `projectId` with no active project.
   * - AlreadyArchivedError for a task in the trash, which opens read-only.
   * - ExternalReadOnlyError for a synced task (its provider owns these fields). The whole batch is
   *   refused rather than skipping it, so the user sees why nothing changed, not a half-applied
   *   selection; detaching it first makes it editable.
   *
   * A status sets completedAt as updateStatus does. An `updated` is sent for each task, in the order
   * of `ids`, as the transaction's last step, so what listeners write (the search index) commits
   * with the rows. Returns the tasks in that order; a repeated id counts once.
   */
  updateTasks(ids: TaskId[], patch: BulkTaskPatch): Task[] {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return [];
    const { status, priority, dueDate, projectId } = patch;
    const values: Partial<Omit<NewTaskValues, 'completedAt'>> & { completedAt?: SQL | null } = {};
    if (status !== undefined) {
      values.status = status;
      // a cancelled task is closed but not completed, so it keeps completedAt null
      values.completedAt = status === TaskStatus.COMPLETED ? completedNow() : null;
    }
    if (priority !== undefined) values.priority = priority;
    if (dueDate !== undefined) values.dueDate = dueDate;
    if (projectId !== undefined) values.projectId = projectId;
    if (Object.keys(values).length === 0) {
      throw new InvalidInputError('A bulk update needs at least one field to set');
    }

    return this.db.transaction((tx) => {
      const existing = withExternalRefs(
        tx,
        tx
          .select()
          .from(tasks)
          .where(inArray(tasks.id, jsonList(uniqueIds)))
          .all(),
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

      const rows = tx
        .update(tasks)
        .set(values)
        .where(inArray(tasks.id, jsonList(uniqueIds)))
        .returning()
        .all();
      const updatedById = new Map(rows.map((row) => [row.id, row]));
      const updated = uniqueIds.map((id) => ({
        ...updatedById.get(id)!,
        external: byId.get(id)!.external,
      }));
      for (const task of updated) this.changes.emit({ type: 'updated', task });
      return updated;
    });
  }

  /**
   * Sets the task's link, replacing both: an event or a note, or neither. Links are DevBrain's
   * own, so a synced task takes one too. Every task carries its own link, a subtask included: only
   * this task changes, and its subtasks keep theirs.
   */
  updateLinks(id: TaskId, options: UpdateTaskLinkOptions): Task {
    // throws NotFoundError for an unknown task, AlreadyArchivedError for one in the trash
    const task = this.writableTask(id);

    if (options.linkedEventId && options.linkedNoteId) {
      throw new InvalidInputError('Tasks cannot be linked to both an event and a note');
    }
    if (options.linkedNoteId && options.linkedNoteId !== task.linkedNoteId) {
      assertLinkable(this.db, options.linkedNoteId);
    }

    // normalized in the transaction, so the occurrence it names can't get a row or be cancelled in
    // between
    const row = this.db.transaction((tx) => {
      const links = {
        ...linkColumns(tx, options.linkedEventId, options.linkedEventOriginalStart),
        linkedNoteId: options.linkedNoteId ?? null,
      };
      return tx.update(tasks).set(links).where(eq(tasks.id, id)).returning().get();
    });
    return this.updated(id, row);
  }

  promoteSubtask(id: TaskId): Task {
    // makes an existing subtask a top level task
    const task = this.writableTask(id);
    assertRowEditable(task);

    if (!isSubtask(task)) {
      throw new TaskHierarchyError(id, 'not_subtask', 'Task is not a subtask');
    }

    const row = this.db
      .update(tasks)
      .set({
        parentTaskId: null,
      })
      .where(eq(tasks.id, id))
      .returning()
      .get();
    return this.updated(id, row);
  }

  /**
   * Makes a task a subtask of another (or moves a subtask under a new parent). It keeps its own
   * project and link; where it has none, it takes the new parent's, if the subtask settings say a
   * subtask takes it (`subtaskInheritanceRules`), as a subtask made without one does. Its due date and its
   * own subtasks are left as they are.
   */
  demoteTask(id: TaskId, newParentId: TaskId): Task {
    if (id === newParentId) {
      throw new TaskHierarchyError(id, 'cycle', 'Tasks cannot be their own parent');
    }

    // both throw NotFoundError when the id has no task behind it, AlreadyArchivedError when it is
    // in the trash
    const task = this.writableTask(id);
    const parentTask = this.writableTask(newParentId);
    // both sides are guarded; local tasks nest at any depth
    assertRowEditable(task);
    assertRowEditable(parentTask);

    const cycle = this.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, newParentId), inArray(tasks.id, subtreeOf(id))))
      .limit(1)
      .get();
    if (cycle) {
      throw new TaskHierarchyError(
        id,
        'cycle',
        'Tasks cannot become a subtask of their own subtask',
      );
    }

    const inherits = this.subtaskInheritanceRules();
    const unlinked = task.linkedEventId === null && task.linkedNoteId === null;
    const row = this.db
      .update(tasks)
      .set({
        parentTaskId: newParentId,
        ...(inherits.project && task.projectId === null && { projectId: parentTask.projectId }),
        ...(inherits.link && unlinked && linkOf(parentTask)),
      })
      .where(eq(tasks.id, id))
      .returning()
      .get();
    return this.updated(id, row);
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
   * One `converted` change is sent after the commit. Returns the new project. Throws NotFoundError
   * for an unknown task, AlreadyArchivedError for one in the trash, and ExternalReadOnlyError for a
   * synced one: its provider owns it, so it is detached first.
   */
  convertToProject(id: TaskId): Project {
    const conversion = this.db.transaction((tx): TaskConversion => {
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
      const now = new Date();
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
          .where(inArray(tasks.id, jsonList(childIds)))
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

      return {
        task: withExternalRef(tx, archived),
        project: { ...projectRow, external: null },
        movedTasks: withExternalRefs(tx, movedRows),
        note,
      };
    });
    this.changes.emit({ type: 'converted', ...conversion });
    return conversion.project;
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
   * A `created` is sent for each new task after the commit, the copy first. Returns the copy.
   * Throws NotFoundError for an unknown or archived task.
   */
  duplicateTask(id: TaskId): Task {
    const created = this.db.transaction((tx) => {
      const subtree = tx
        .select()
        .from(tasks)
        .where(and(inArray(tasks.id, subtreeOf(id)), isNull(tasks.archivedAt)))
        .orderBy(tasks.createdAt, tasks.id)
        .all();
      const root = subtree.find((row) => row.id === id);
      if (!root) throw new NotFoundError(id);

      let parentTaskId: TaskId | null = null;
      if (root.parentTaskId) {
        const parent = tx
          .select()
          .from(tasks)
          .where(and(eq(tasks.id, root.parentTaskId), isNull(tasks.archivedAt)))
          .get();
        if (parent && !isSynced(withExternalRef(tx, parent))) parentTaskId = parent.id;
      }

      const childrenOf = new Map<TaskId, Task[]>();
      for (const row of subtree) {
        if (row.id === id || !row.parentTaskId) continue;
        childrenOf.set(row.parentTaskId, [...(childrenOf.get(row.parentTaskId) ?? []), row]);
      }
      // parents before their subtasks, so each parent row exists when its subtasks go in; a row
      // under an archived task is not reached, as it is not shown under the task
      const rows: (NewTaskValues & { id: TaskId })[] = [];
      const copy = (row: Task, newParentId: TaskId | null, title: string) => {
        const newId = generateId('task');
        rows.push({
          id: newId,
          title,
          description: row.description,
          status: row.status,
          priority: row.priority,
          startDate: row.startDate,
          dueDate: row.dueDate,
          parentTaskId: newParentId,
          projectId: row.projectId,
          linkedEventId: row.linkedEventId,
          linkedEventOriginalStart: row.linkedEventOriginalStart,
          linkedNoteId: row.linkedNoteId,
          pullRequestUrl: row.pullRequestUrl,
          completedAt: row.completedAt,
        });
        for (const child of childrenOf.get(row.id) ?? []) copy(child, newId, child.title);
      };
      copy(root, parentTaskId, copyTitle(root.title));
      return this.insertRows(tx, rows);
    });
    for (const task of created) this.changes.emit({ type: 'created', task });
    return created[0];
  }

  /**
   * An active task as Markdown (Copy as Markdown): its title, properties and description, then its
   * active subtasks at any depth as a checklist, oldest first. Throws NotFoundError for an unknown
   * or archived task.
   */
  toMarkdown(id: TaskId): string {
    const rows = this.db
      .select()
      .from(tasks)
      .where(and(inArray(tasks.id, subtreeOf(id)), isNull(tasks.archivedAt)))
      .orderBy(tasks.createdAt, tasks.id)
      .all();
    // a subtask under an archived one would come out as a tree of its own; only the task's is kept
    const task = toExportedTasks(withListDetails(this.db, rows)).find((root) => root.id === id);
    if (!task) throw new NotFoundError(id);
    return taskAsMarkdown(task);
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
  deleteTask(id: TaskId): TaskDeleteResult {
    return this.db.transaction((tx) => {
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
        .where(inArray(notes.linkedTaskId, jsonList(taskIds)))
        .all()
        .map((row) => row.id);

      tx.delete(tasks)
        .where(inArray(tasks.id, jsonList(taskIds)))
        .run();

      const result: TaskDeleteResult = { taskIds, unlinkedNoteIds };
      this.changes.emit({ type: 'deleted', ...result });
      return result;
    });
  }

  // Inserts new local task rows a few hundred per statement, parents before their subtasks, and
  // returns them as tasks in the order given.
  private insertRows(tx: Db, rows: (NewTaskValues & { id: TaskId })[]): Task[] {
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
    return rows.map(({ id }) => inserted.get(id)!);
  }

  // A task a user's write may change: NotFoundError for an unknown id, AlreadyArchivedError for one
  // in the trash. Whether a synced task may take the write is the caller's to check.
  private writableTask(id: TaskId): Task {
    const task = this.findTask(id, { includeArchived: true });
    assertRowNotTrashed(task);
    return task;
  }

  // An update's result as every read returns it, with `external`, after sending the change. Throws
  // NotFoundError when the update matched no row.
  private updated(id: TaskId, row: Task | undefined): Task {
    if (!row) throw new NotFoundError(id);
    const task = withExternalRef(this.db, row);
    this.changes.emit({ type: 'updated', task });
    return task;
  }

  private activeTasks(condition: SQL<unknown>) {
    // automatically filters out archived tasks
    return (
      this.db
        .select()
        .from(tasks)
        .where(and(condition, isNull(tasks.archivedAt)))
        // by default sort by created at (come back to this)
        .orderBy(desc(tasks.createdAt))
    );
  }
}
