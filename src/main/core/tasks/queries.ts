import type { TaskId } from '@common/ids';
import type {
  DateString,
  Page,
  SubtaskListItem,
  Task,
  TaskListItem,
  TaskTreeItem,
} from '@common/types';
import { tasks } from '@main/db/schema/tasks';
import { and, count, desc, eq, gte, inArray, isNull, lt, notExists, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { linkFilter } from '../events/refs';
import { withExternalRef, withExternalRefs } from '../integrations/refs';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';
import { keyset, type PageOptions } from '../shared/pagination';
import { taskAsMarkdown } from '../transfer/markdown-copy';
import { toExportedTasks } from '../transfer/task-format';
import { withListDetails, withSubtaskListDetails } from './details';
import { taskFilter, taskFilterClauses, taskPager } from './filter';
import { subtreeOf } from './subtree';
import { expandRoots, subtreeRows, type TreeRow } from './tree';
import type { TaskFilterOptions, TaskSortOptions } from './types';

// what a read of tasks works with: the time says which of what is scheduled for one is still to come
export type TaskRead = Pick<WorkspaceScope, 'db' | 'now'>;

/**
 * The task as the task list shows it: its row with its provider ref, subtask progress, parent,
 * project and link (withListDetails), so its page and sheet draw them as its row does, whatever
 * the project's status. Throws NotFoundError for an unknown task, or one in the trash unless
 * `includeArchived` (Trash opens it read-only).
 */
export function getTask(
  ws: TaskRead,
  id: TaskId,
  options: { includeArchived?: boolean } = {},
): TaskListItem {
  return withListDetails(ws.db, [findTask(ws.db, id, options)], ws.now())[0];
}

// the active tasks among `ids`, newest first
export function getTasksByIds(db: Db, ids: TaskId[]): Task[] {
  const rows = db
    .select()
    .from(tasks)
    .where(and(inArray(tasks.id, ids), isNull(tasks.archivedAt)))
    .orderBy(desc(tasks.createdAt))
    .all();
  return withExternalRefs(db, rows);
}

// The task's row with its provider ref, for the checks before a write: what they read, without
// the list's details. Throws NotFoundError as getTask does. The area's own: others read getTask.
export function findTask(
  db: Db,
  id: TaskId,
  { includeArchived = false }: { includeArchived?: boolean } = {},
): Task {
  const row = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), includeArchived ? undefined : isNull(tasks.archivedAt)))
    .get();
  if (!row) throw new NotFoundError(id);
  return withExternalRef(db, row);
}

export function listTasks(
  ws: TaskRead,
  filter: TaskFilterOptions = {},
  sort: TaskSortOptions = { sortBy: 'createdAt' },
  page: PageOptions = {},
): Page<TaskListItem> {
  const { db } = ws;
  const now = ws.now();
  const pager = taskPager(sort, page);
  const rows = db
    .select()
    .from(tasks)
    .where(and(...taskFilterClauses(tasks, storedFilter(db, filter), now), pager.after))
    .orderBy(...pager.orderBy)
    .limit(pager.fetchLimit)
    .all();

  // filled after the page is cut, so the lookups cover only the rows returned
  const result = pager.toPage(rows);
  return { ...result, items: withListDetails(db, result.items, now) };
}

/**
 * Every task due from `start` up to the day before `end` (days, `end` exclusive), by due date
 * then id, unpaged: the calendar's visible range, which bounds it as a page would. Archived
 * tasks are left out, as `listTasks` leaves them out; closed ones are in.
 */
export function listTasksDueBetween(
  ws: TaskRead,
  start: DateString,
  end: DateString,
): TaskListItem[] {
  const { db } = ws;
  const now = ws.now();
  const rows = db
    .select()
    .from(tasks)
    .where(
      and(...taskFilterClauses(tasks, {}, now), gte(tasks.dueDate, start), lt(tasks.dueDate, end)),
    )
    .orderBy(tasks.dueDate, tasks.id)
    .all();
  return withListDetails(db, rows, now);
}

/**
 * How many tasks match `filter`: every one `listTasks` would list over all its pages (archived
 * tasks left out as it leaves them), without loading them. Home counts the tasks due today and
 * the overdue ones with it, and loads only the few it shows.
 */
export function countTasks(ws: TaskRead, filter: TaskFilterOptions = {}): number {
  const row = ws.db
    .select({ count: count() })
    .from(tasks)
    .where(and(...taskFilterClauses(tasks, storedFilter(ws.db, filter), ws.now())))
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
export function listTaskTree(
  ws: TaskRead,
  filter: TaskFilterOptions = {},
  sort: TaskSortOptions = { sortBy: 'createdAt' },
  page: PageOptions = {},
): Page<TaskTreeItem> {
  const { db } = ws;
  const now = ws.now();
  filter = storedFilter(db, filter);
  const match = taskFilter(tasks, filter, now);
  // the row's parent, read against the same filter (typed as the table: see `TasksTable`)
  const parent = alias(tasks, 'parent') as unknown as typeof tasks;
  const isRoot = or(
    isNull(tasks.parentTaskId),
    notExists(
      db
        .select({ id: parent.id })
        .from(parent)
        .where(and(eq(parent.id, tasks.parentTaskId), taskFilter(parent, filter, now))),
    ),
  );
  const pager = taskPager(sort, page);
  const roots = db
    .select()
    .from(tasks)
    .where(and(match, isRoot, pager.after))
    .orderBy(...pager.orderBy)
    .limit(pager.fetchLimit)
    .all();

  const result = pager.toPage(roots);
  return {
    ...result,
    items: withTreeDetails(db, expandRoots(db, result.items, filter, sort, now), now),
  };
}

/**
 * The matching subtasks of a root that `listTaskTree` sent alone (its `subtreeSize`), at any
 * depth, in tree order with siblings in `sort`'s order; depths count from the root's own
 * subtasks (1). The same rows `listTaskTree` would have placed under it.
 */
export function listSubtree(
  ws: TaskRead,
  rootId: TaskId,
  filter: TaskFilterOptions = {},
  sort: TaskSortOptions = { sortBy: 'createdAt' },
): TaskTreeItem[] {
  const { db } = ws;
  const now = ws.now();
  const root = db.select().from(tasks).where(eq(tasks.id, rootId)).get();
  if (!root) throw new NotFoundError(rootId);
  return withTreeDetails(db, subtreeRows(db, root, storedFilter(db, filter), sort, now), now);
}

// the filter with its event link as stored refs hold it (linkFilter): a series and the start of
// an occurrence with an override become the override
function storedFilter(db: Db, filter: TaskFilterOptions): TaskFilterOptions {
  const link = linkFilter(db, filter.eventId, filter.eventOriginalStart);
  if (!link) return filter;
  return {
    ...filter,
    eventId: link.linkedEventId,
    eventOriginalStart: link.linkedEventOriginalStart,
  };
}

// the list's details on rows placed in the tree, keeping their place
function withTreeDetails(db: Db, rows: TreeRow[], now: Date): TaskTreeItem[] {
  return withListDetails(db, rows, now).map((item, i) => ({
    ...item,
    depth: rows[i].depth,
    subtreeSize: rows[i].subtreeSize,
  }));
}

// a page of the task's direct subtasks, newest first
export function listSubtasks(
  ws: TaskRead,
  parentTaskId: TaskId,
  page: PageOptions = {},
): Page<SubtaskListItem> {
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

  const rows = ws.db
    .select()
    .from(tasks)
    .where(and(eq(tasks.parentTaskId, parentTaskId), isNull(tasks.archivedAt), pager.after))
    .orderBy(...pager.orderBy)
    .limit(pager.fetchLimit)
    .all();

  // filled after the page is cut, so the lookups cover only the rows returned
  const result = pager.toPage(rows);
  return { ...result, items: withSubtaskListDetails(ws.db, result.items, ws.now()) };
}

/**
 * An active task as Markdown (Copy as Markdown): its title, properties and description, then its
 * active subtasks at any depth as a checklist, oldest first. Throws NotFoundError for an unknown
 * or archived task.
 */
export function taskToMarkdown(ws: TaskRead, id: TaskId): string {
  const rows = ws.db
    .select()
    .from(tasks)
    .where(and(inArray(tasks.id, subtreeOf(id)), isNull(tasks.archivedAt)))
    .orderBy(tasks.createdAt, tasks.id)
    .all();
  // a subtask under an archived one would come out as a tree of its own; only the task's is kept
  const task = toExportedTasks(withListDetails(ws.db, rows, ws.now())).find(
    (root) => root.id === id,
  );
  if (!task) throw new NotFoundError(id);
  return taskAsMarkdown(task);
}
