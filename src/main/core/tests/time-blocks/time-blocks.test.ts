import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { generateId, type TaskId } from '@common/ids';
import { LinkState, TaskStatus } from '@common/types';
import { externalLinks } from '@main/db/schema/integrations';
import { timeBlocks } from '@main/db/schema/time-blocks';
import { ArchiveService } from '../../archive/service';
import { AlreadyArchivedError, InvalidInputError, NotFoundError } from '../../shared/errors';
import {
  createSubtask,
  createTask,
  deleteTask,
  duplicateTask,
  getTask,
  updateTask,
  updateTaskStatus,
} from '../../tasks';
import type { Change } from '../../scope';
import {
  createTimeBlock,
  deleteTimeBlock,
  getTimeBlock,
  listTimeBlocksBetween,
  listTimeBlocksForTask,
  updateTimeBlock,
} from '../../time-blocks';
import { createDb, testScope } from '../utils';
import { parseDateString } from '@common/dates';

const at = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 10, day, hour, minute));

let db: BetterSQLite3Database;
let archive: ArchiveService;
let scope: ReturnType<typeof testScope>;
let taskId: TaskId;

beforeEach(() => {
  db = createDb();
  archive = new ArchiveService(db);
  scope = testScope(db);
  taskId = createTask(scope, { title: 'Refresh token rotation' }).id;
});

// every row stored, whatever its task's state
const storedIds = () =>
  db
    .select({ id: timeBlocks.id })
    .from(timeBlocks)
    .all()
    .map((row) => row.id);

describe('Time blocks — create', () => {
  it('schedules time for a task and returns the block with its task', () => {
    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });

    expect(block).toMatchObject({
      taskId,
      startAt: at(23, 10),
      endAt: at(23, 12),
      task: { id: taskId, title: 'Refresh token rotation', status: TaskStatus.NOT_STARTED },
    });
    expect(block.id.startsWith('tbk_')).toBe(true);
    expect(getTimeBlock(db, block.id)).toEqual(block);
  });

  it('gives a task several blocks, on any days, overlapping or not', () => {
    createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });
    createTimeBlock(scope, { taskId, startAt: at(24, 10), endAt: at(24, 11, 30) });
    createTimeBlock(scope, { taskId, startAt: at(23, 11), endAt: at(23, 13) });

    expect(listTimeBlocksForTask(db, taskId).map((block) => block.startAt)).toEqual([
      at(23, 10),
      at(23, 11),
      at(24, 10),
    ]);
  });

  it('leaves the task as it was: its due date is its own', () => {
    const due = parseDateString('2026-11-25');
    const dated = createTask(scope, { title: 'Audit OAuth scopes', dueDate: due });

    createTimeBlock(scope, { taskId: dated.id, startAt: at(20, 15), endAt: at(20, 16) });

    expect(getTask(db, dated.id)).toMatchObject({ dueDate: due, updatedAt: dated.updatedAt });
  });

  it('refuses an end that is not after the start, writing nothing', () => {
    expect(() =>
      createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 10) }),
    ).toThrow(InvalidInputError);
    expect(() => createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 9) })).toThrow(
      InvalidInputError,
    );
    expect(storedIds()).toEqual([]);
  });

  it('refuses an unknown task, and one in the trash', () => {
    const times = { startAt: at(23, 10), endAt: at(23, 11) };
    expect(() => createTimeBlock(scope, { taskId: generateId('task'), ...times })).toThrow(
      NotFoundError,
    );

    archive.archiveTask(taskId);
    expect(() => createTimeBlock(scope, { taskId, ...times })).toThrow(AlreadyArchivedError);
    expect(storedIds()).toEqual([]);
  });

  it("schedules a synced task: the block is not its provider's", () => {
    db.insert(externalLinks)
      .values({
        provider: 'linear',
        taskId,
        externalId: 'issue-1',
        externalKey: 'ENG-1',
        externalUrl: 'https://linear.app/issue-1',
        externalUpdatedAt: at(1, 0),
        state: LinkState.SYNCED,
        lastSyncedAt: at(1, 0),
      } as typeof externalLinks.$inferInsert)
      .run();
    // the task itself takes no write
    expect(() => updateTask(scope, taskId, { title: 'Mine' })).toThrow();

    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 11) });
    updateTimeBlock(scope, block.id, { endAt: at(23, 12) });
    deleteTimeBlock(scope, block.id);

    expect(storedIds()).toEqual([]);
  });

  it('schedules a completed task, and shows a later status on the block', () => {
    updateTaskStatus(scope, taskId, TaskStatus.COMPLETED);
    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 11) });
    expect(block.task.status).toBe(TaskStatus.COMPLETED);

    updateTaskStatus(scope, taskId, TaskStatus.IN_PROGRESS);
    updateTask(scope, taskId, { title: 'Rotate refresh tokens' });

    expect(getTimeBlock(db, block.id).task).toEqual({
      id: taskId,
      title: 'Rotate refresh tokens',
      status: TaskStatus.IN_PROGRESS,
    });
  });
});

describe('Time blocks — listBetween', () => {
  it('returns the blocks overlapping the range, of every task, by start', () => {
    const other = createTask(scope, { title: 'Write PKCE migration guide' }).id;
    const before = createTimeBlock(scope, { taskId, startAt: at(22, 8), endAt: at(22, 9) });
    const late = createTimeBlock(scope, { taskId, startAt: at(23, 14), endAt: at(23, 15) });
    const early = createTimeBlock(scope, { taskId: other, startAt: at(23, 9), endAt: at(23, 10) });
    const after = createTimeBlock(scope, { taskId, startAt: at(24, 8), endAt: at(24, 9) });

    const listed = listTimeBlocksBetween(db, at(23, 0), at(24, 0)).map((block) => block.id);

    expect(listed).toEqual([early.id, late.id]);
    expect(listed).not.toContain(before.id);
    expect(listed).not.toContain(after.id);
  });

  it('includes a block that runs across an edge, and not one that only touches it', () => {
    const overStart = createTimeBlock(scope, { taskId, startAt: at(22, 23), endAt: at(23, 1) });
    const overEnd = createTimeBlock(scope, { taskId, startAt: at(23, 23), endAt: at(24, 1) });
    createTimeBlock(scope, { taskId, startAt: at(22, 22), endAt: at(23, 0) });
    createTimeBlock(scope, { taskId, startAt: at(24, 0), endAt: at(24, 1) });

    expect(listTimeBlocksBetween(db, at(23, 0), at(24, 0)).map((block) => block.id)).toEqual([
      overStart.id,
      overEnd.id,
    ]);
  });
});

describe('Time blocks — update and delete', () => {
  it('moves a block, or changes one of its times', () => {
    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });

    expect(
      updateTimeBlock(scope, block.id, { startAt: at(24, 9), endAt: at(24, 11) }),
    ).toMatchObject({
      startAt: at(24, 9),
      endAt: at(24, 11),
    });
    expect(updateTimeBlock(scope, block.id, { endAt: at(24, 10) })).toMatchObject({
      startAt: at(24, 9),
      endAt: at(24, 10),
    });
    expect(updateTimeBlock(scope, block.id, { startAt: at(24, 9, 30) })).toMatchObject({
      startAt: at(24, 9, 30),
      endAt: at(24, 10),
    });
  });

  it('refuses a time that would end the block before it starts, keeping it as it was', () => {
    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });

    // a new start alone, after the end it keeps
    expect(() => updateTimeBlock(scope, block.id, { startAt: at(23, 13) })).toThrow(
      InvalidInputError,
    );
    expect(() => updateTimeBlock(scope, block.id, { endAt: at(23, 10) })).toThrow(
      InvalidInputError,
    );
    expect(getTimeBlock(db, block.id)).toEqual(block);
  });

  it('removes one block, leaving the task and its other blocks', () => {
    const first = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });
    const second = createTimeBlock(scope, { taskId, startAt: at(24, 10), endAt: at(24, 12) });

    deleteTimeBlock(scope, first.id);

    expect(listTimeBlocksForTask(db, taskId).map((block) => block.id)).toEqual([second.id]);
    expect(getTask(db, taskId).id).toBe(taskId);
    expect(() => getTimeBlock(db, first.id)).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an unknown block', () => {
    const id = generateId('timeBlock');
    expect(() => getTimeBlock(db, id)).toThrow(NotFoundError);
    expect(() => updateTimeBlock(scope, id, { endAt: at(23, 12) })).toThrow(NotFoundError);
    expect(() => deleteTimeBlock(scope, id)).toThrow(NotFoundError);
  });
});

describe('Time blocks — a block follows its task', () => {
  it('hides the blocks of a task in the trash, and shows them again when it is restored', () => {
    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });

    archive.archiveTask(taskId);

    expect(listTimeBlocksBetween(db, at(23, 0), at(24, 0))).toEqual([]);
    expect(listTimeBlocksForTask(db, taskId)).toEqual([]);
    expect(() => getTimeBlock(db, block.id)).toThrow(NotFoundError);
    expect(() => updateTimeBlock(scope, block.id, { endAt: at(23, 13) })).toThrow(NotFoundError);
    expect(() => deleteTimeBlock(scope, block.id)).toThrow(NotFoundError);
    // kept, for the restore
    expect(storedIds()).toEqual([block.id]);

    archive.restoreTask(taskId);

    expect(listTimeBlocksBetween(db, at(23, 0), at(24, 0)).map((b) => b.id)).toEqual([block.id]);
  });

  it("hides a subtask's blocks when its parent goes to the trash", () => {
    const subtask = createSubtask(scope, taskId, { title: 'Write the tests' });
    createTimeBlock(scope, { taskId: subtask.id, startAt: at(23, 10), endAt: at(23, 12) });

    archive.archiveTask(taskId);
    expect(listTimeBlocksBetween(db, at(23, 0), at(24, 0))).toEqual([]);

    archive.restoreTask(taskId);
    expect(listTimeBlocksBetween(db, at(23, 0), at(24, 0))).toHaveLength(1);
  });

  it("deletes a task's blocks with it, and its subtasks' with theirs", () => {
    const subtask = createSubtask(scope, taskId, { title: 'Write the tests' });
    const kept = createTask(scope, { title: 'Audit OAuth scopes' });
    createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });
    createTimeBlock(scope, { taskId: subtask.id, startAt: at(24, 10), endAt: at(24, 12) });
    const other = createTimeBlock(scope, {
      taskId: kept.id,
      startAt: at(23, 14),
      endAt: at(23, 15),
    });

    archive.archiveTask(taskId);
    deleteTask(scope, taskId);

    expect(storedIds()).toEqual([other.id]);
  });

  it('keeps the blocks of a completed or cancelled task', () => {
    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });

    updateTaskStatus(scope, taskId, TaskStatus.CANCELLED);

    expect(listTimeBlocksForTask(db, taskId)).toMatchObject([
      { id: block.id, task: { status: TaskStatus.CANCELLED } },
    ]);
  });

  it('gives a duplicate of the task no blocks', () => {
    createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });

    const copy = duplicateTask(scope, taskId);

    expect(listTimeBlocksForTask(db, copy.id)).toEqual([]);
  });
});

describe('Time blocks — the table', () => {
  it('refuses a row that ends before it starts, and one for no task', () => {
    const insert = (values: typeof timeBlocks.$inferInsert) =>
      db.insert(timeBlocks).values(values).run();

    expect(() => insert({ taskId, startAt: at(23, 12), endAt: at(23, 10) })).toThrow(/CHECK/);
    expect(() =>
      insert({ taskId: generateId('task'), startAt: at(23, 10), endAt: at(23, 12) }),
    ).toThrow(/FOREIGN KEY/);
  });
});

describe('Time blocks — changes', () => {
  it('sends each write once it is made, with the block as written', () => {
    const changes: Change[] = [];
    scope.changes.add((change) => changes.push(change));

    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });
    const moved = updateTimeBlock(scope, block.id, { startAt: at(23, 11), endAt: at(23, 13) });
    deleteTimeBlock(scope, block.id);

    expect(changes).toEqual([
      { area: 'timeBlock', type: 'created', block },
      { area: 'timeBlock', type: 'updated', block: moved },
      { area: 'timeBlock', type: 'deleted', blockId: block.id, taskId },
    ]);
  });

  it('sends nothing for a refused write', () => {
    const listener = vi.fn();
    const block = createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });
    scope.changes.add(listener);

    expect(() => updateTimeBlock(scope, block.id, { endAt: at(23, 9) })).toThrow(InvalidInputError);
    expect(() =>
      createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 10) }),
    ).toThrow();

    expect(listener).not.toHaveBeenCalled();
  });

  it('stops sending to a listener that unsubscribed', () => {
    const listener = vi.fn();
    const unsubscribe = scope.changes.add(listener);
    unsubscribe();

    createTimeBlock(scope, { taskId, startAt: at(23, 10), endAt: at(23, 12) });

    expect(listener).not.toHaveBeenCalled();
    expect(db.select().from(timeBlocks).where(eq(timeBlocks.taskId, taskId)).all()).toHaveLength(1);
  });
});
