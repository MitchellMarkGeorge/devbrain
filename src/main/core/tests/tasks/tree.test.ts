import { beforeEach, describe, expect, it } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { generateId } from '@common/ids';
import {
  TaskPriority,
  TaskStatus,
  type SettablePriority,
  type Task,
  type TaskTreeItem,
} from '@common/types';
import { createSubtask, createTask, listSubtree, listTaskTree, listTasks } from '../../tasks';
import { archiveTask } from '../../archive';
import { collectPages } from '../../shared/pagination';
import { INLINE_SUBTREE_LIMIT } from '../../tasks/tree';
import { NotFoundError } from '../../shared/errors';
import { createDb, testScope } from '../utils';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { eq } from 'drizzle-orm';
import { toDateString } from '@common/dates';

let db: BetterSQLite3Database;
let scope: ReturnType<typeof testScope>;

beforeEach(() => {
  db = createDb();
  scope = testScope(db);
});

const HIGH: SettablePriority = TaskPriority.HIGH;
const MEDIUM: SettablePriority = TaskPriority.MEDIUM;
const LOW: SettablePriority = TaskPriority.LOW;
const BY_PRIORITY = { sortBy: 'priority' } as const;

// the rows as "title@depth", in the order they came
const shape = (items: TaskTreeItem[]) => items.map((item) => `${item.title}@${item.depth}`);

const sub = (parent: Task, title: string, priority: SettablePriority = LOW, status?: TaskStatus) =>
  createSubtask(scope, parent.id, { title, priority, status });

describe('tasks — listTaskTree', () => {
  it('places each subtask under its parent, siblings in the sort order, at any depth', () => {
    const low = createTask(scope, { title: 'Low parent', priority: LOW });
    const high = createTask(scope, { title: 'High parent', priority: HIGH });
    sub(high, 'A low', LOW);
    const aHigh = sub(high, 'A high', HIGH);
    sub(aHigh, 'Deep medium', MEDIUM);
    sub(aHigh, 'Deep high', HIGH);
    // a High subtask of a Low parent stays under its parent
    sub(low, 'Under low', HIGH);

    const page = listTaskTree(scope, {}, BY_PRIORITY);
    expect(shape(page.items)).toEqual([
      'High parent@0',
      'A high@1',
      'Deep high@2',
      'Deep medium@2',
      'A low@1',
      'Low parent@0',
      'Under low@1',
    ]);
    expect(page.items.every((item) => item.subtreeSize === null)).toBe(true);
  });

  it('orders siblings ascending too, with undated tasks last', () => {
    const parent = createTask(scope, { title: 'Parent' });
    const day = (n: number) => toDateString(new Date(2027, 0, n));
    createSubtask(scope, parent.id, { title: 'Undated', dueDate: null });
    createSubtask(scope, parent.id, { title: 'Third', dueDate: day(3) });
    createSubtask(scope, parent.id, { title: 'First', dueDate: day(1) });

    const page = listTaskTree(scope, {}, { sortBy: 'dueDate', direction: 'asc' });
    expect(shape(page.items)).toEqual(['Parent@0', 'First@1', 'Third@1', 'Undated@1']);
  });

  it('makes a subtask whose parent is filtered out a root, keeping its parent summary', () => {
    const parent = createTask(scope, { title: 'Done parent', status: TaskStatus.COMPLETED });
    const open = sub(parent, 'Open subtask');
    sub(open, 'Open grandchild');
    sub(parent, 'Done subtask', LOW, TaskStatus.COMPLETED);

    const page = listTaskTree(scope, { excludeClosed: true });
    expect(shape(page.items)).toEqual(['Open subtask@0', 'Open grandchild@1']);
    expect(page.items[0].parentTask?.title).toBe('Done parent');
  });

  it('leaves a filtered-out subtask out, and its matching subtask becomes a root', () => {
    const parent = createTask(scope, { title: 'Parent' });
    const done = sub(parent, 'Done', LOW, TaskStatus.COMPLETED);
    sub(done, 'Open under done');

    const page = listTaskTree(scope, { excludeClosed: true });
    expect(shape(page.items).sort()).toEqual(['Open under done@0', 'Parent@0']);
  });

  it('treats an archived parent as missing', () => {
    const parent = createTask(scope, { title: 'Parent' });
    sub(parent, 'Child');
    archiveTask(scope, parent.id);
    // archiving a task archives its subtasks too, so make one live again under the archived parent
    const orphan = createTask(scope, { title: 'Orphan' });
    db.update(tasksTable)
      .set({ parentTaskId: parent.id })
      .where(eq(tasksTable.id, orphan.id))
      .run();

    expect(shape(listTaskTree(scope).items)).toEqual(['Orphan@0']);
  });

  it('pages by roots, each with its whole subtree, and the cursor resumes after the last root', () => {
    const parents = [1, 2, 3].map((n) =>
      createTask(scope, { title: `Parent ${n}`, priority: [HIGH, MEDIUM, LOW][n - 1] }),
    );
    for (const parent of parents) {
      for (const n of [1, 2, 3]) sub(parent, `${parent.title} / ${n}`);
    }

    const first = listTaskTree(scope, {}, BY_PRIORITY, { limit: 2 });
    expect(first.items.filter((item) => item.depth === 0).map((item) => item.title)).toEqual([
      'Parent 1',
      'Parent 2',
    ]);
    // two roots, eight rows
    expect(first.items).toHaveLength(8);
    const second = listTaskTree(scope, {}, BY_PRIORITY, { limit: 2, cursor: first.nextCursor! });
    expect(shape(second.items)).toEqual([
      'Parent 3@0',
      expect.stringMatching(/^Parent 3 \/ \d@1$/),
      expect.stringMatching(/^Parent 3 \/ \d@1$/),
      expect.stringMatching(/^Parent 3 \/ \d@1$/),
    ]);
    expect(second.nextCursor).toBeNull();
  });

  it('reads every matching task exactly once across pages, in tree order', () => {
    const roots = Array.from({ length: 7 }, (_, i) =>
      createTask(scope, { title: `Root ${i}`, priority: [HIGH, MEDIUM, LOW][i % 3] }),
    );
    roots.forEach((root, i) => {
      for (let n = 0; n < i % 4; n++) {
        const child = sub(root, `${root.title}.${n}`, [LOW, HIGH][n % 2]);
        if (n === 1) sub(child, `${child.title}.x`);
      }
    });
    const whole = listTaskTree(scope, {}, BY_PRIORITY, { limit: 200 }).items;
    const paged = collectPages((page) =>
      listTaskTree(scope, {}, BY_PRIORITY, { ...page, limit: 3 }),
    );
    expect(paged.map((item) => item.id)).toEqual(whole.map((item) => item.id));
    expect(new Set(whole.map((item) => item.id)).size).toBe(listTasks(scope).items.length);
  });

  it(`brings a subtree of ${INLINE_SUBTREE_LIMIT} inline, and sends a bigger one's root alone`, () => {
    const fits = createTask(scope, { title: 'Fits', priority: HIGH });
    const big = createTask(scope, { title: 'Big', priority: LOW });
    for (let n = 0; n < INLINE_SUBTREE_LIMIT; n++) sub(fits, `fits ${n}`);
    const first = sub(big, 'big 0');
    // the limit counts every depth
    for (let n = 1; n < INLINE_SUBTREE_LIMIT; n++) sub(first, `big ${n}`);
    sub(big, 'one too many');

    const items = listTaskTree(scope, {}, BY_PRIORITY).items;
    expect(items).toHaveLength(1 + INLINE_SUBTREE_LIMIT + 1);
    expect(items[0]).toMatchObject({ title: 'Fits', subtreeSize: null });
    expect(items.at(-1)).toMatchObject({ title: 'Big', depth: 0, subtreeSize: 51 });
  });
});

describe('tasks — listSubtree', () => {
  it('gives the rows listTaskTree would place under the root, its subtasks at depth 1', () => {
    const root = createTask(scope, { title: 'Root' });
    sub(root, 'Low', LOW);
    const high = sub(root, 'High', HIGH);
    sub(high, 'Deep');
    sub(root, 'Done', LOW, TaskStatus.COMPLETED);

    const filter = { excludeClosed: true };
    const subtree = listSubtree(scope, root.id, filter, BY_PRIORITY);
    expect(shape(subtree)).toEqual(['High@1', 'Deep@2', 'Low@1']);
    expect(listTaskTree(scope, filter, BY_PRIORITY).items.slice(1)).toEqual(subtree);
  });

  it('throws NotFoundError for a missing root', () => {
    expect(() => listSubtree(scope, generateId('task'))).toThrow(NotFoundError);
  });
});
