import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { generateId, type TaskId } from '@common/ids';
import { LinkState, TaskStatus } from '@common/types';
import { externalLinks } from '@main/db/schema/integrations';
import { timeBlocks } from '@main/db/schema/time-blocks';
import { ArchiveService } from '../../archive/service';
import { AlreadyArchivedError, InvalidInputError, NotFoundError } from '../../shared/errors';
import { TaskService } from '../../tasks/service';
import { TimeBlockChange, TimeBlockService } from '../../time-blocks/service';
import { createDb } from '../utils';
import { parseDateString } from '@common/dates';

const at = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 10, day, hour, minute));

let db: BetterSQLite3Database;
let tasks: TaskService;
let archive: ArchiveService;
let blocks: TimeBlockService;
let taskId: TaskId;

beforeEach(() => {
  db = createDb();
  tasks = new TaskService(db);
  archive = new ArchiveService(db);
  blocks = new TimeBlockService(db);
  taskId = tasks.createTask({ title: 'Refresh token rotation' }).id;
});

// every row stored, whatever its task's state
const storedIds = () =>
  db
    .select({ id: timeBlocks.id })
    .from(timeBlocks)
    .all()
    .map((row) => row.id);

describe('TimeBlockService — create', () => {
  it('schedules time for a task and returns the block with its task', () => {
    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });

    expect(block).toMatchObject({
      taskId,
      startAt: at(23, 10),
      endAt: at(23, 12),
      task: { id: taskId, title: 'Refresh token rotation', status: TaskStatus.NOT_STARTED },
    });
    expect(block.id.startsWith('tbk_')).toBe(true);
    expect(blocks.getById(block.id)).toEqual(block);
  });

  it('gives a task several blocks, on any days, overlapping or not', () => {
    blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });
    blocks.create({ taskId, startAt: at(24, 10), endAt: at(24, 11, 30) });
    blocks.create({ taskId, startAt: at(23, 11), endAt: at(23, 13) });

    expect(blocks.listForTask(taskId).map((block) => block.startAt)).toEqual([
      at(23, 10),
      at(23, 11),
      at(24, 10),
    ]);
  });

  it('leaves the task as it was: its due date is its own', () => {
    const due = parseDateString('2026-11-25');
    const dated = tasks.createTask({ title: 'Audit OAuth scopes', dueDate: due });

    blocks.create({ taskId: dated.id, startAt: at(20, 15), endAt: at(20, 16) });

    expect(tasks.getById(dated.id)).toMatchObject({ dueDate: due, updatedAt: dated.updatedAt });
  });

  it('refuses an end that is not after the start, writing nothing', () => {
    expect(() => blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 10) })).toThrow(
      InvalidInputError,
    );
    expect(() => blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 9) })).toThrow(
      InvalidInputError,
    );
    expect(storedIds()).toEqual([]);
  });

  it('refuses an unknown task, and one in the trash', () => {
    const times = { startAt: at(23, 10), endAt: at(23, 11) };
    expect(() => blocks.create({ taskId: generateId('task'), ...times })).toThrow(NotFoundError);

    archive.archiveTask(taskId);
    expect(() => blocks.create({ taskId, ...times })).toThrow(AlreadyArchivedError);
    expect(storedIds()).toEqual([]);
  });

  it('schedules a synced task: the block is not its provider’s', () => {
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
    expect(() => tasks.updateTask(taskId, { title: 'Mine' })).toThrow();

    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 11) });
    blocks.update(block.id, { endAt: at(23, 12) });
    blocks.delete(block.id);

    expect(storedIds()).toEqual([]);
  });

  it('schedules a completed task, and shows a later status on the block', () => {
    tasks.updateStatus(taskId, TaskStatus.COMPLETED);
    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 11) });
    expect(block.task.status).toBe(TaskStatus.COMPLETED);

    tasks.updateStatus(taskId, TaskStatus.IN_PROGRESS);
    tasks.updateTask(taskId, { title: 'Rotate refresh tokens' });

    expect(blocks.getById(block.id).task).toEqual({
      id: taskId,
      title: 'Rotate refresh tokens',
      status: TaskStatus.IN_PROGRESS,
    });
  });
});

describe('TimeBlockService — listBetween', () => {
  it('returns the blocks overlapping the range, of every task, by start', () => {
    const other = tasks.createTask({ title: 'Write PKCE migration guide' }).id;
    const before = blocks.create({ taskId, startAt: at(22, 8), endAt: at(22, 9) });
    const late = blocks.create({ taskId, startAt: at(23, 14), endAt: at(23, 15) });
    const early = blocks.create({ taskId: other, startAt: at(23, 9), endAt: at(23, 10) });
    const after = blocks.create({ taskId, startAt: at(24, 8), endAt: at(24, 9) });

    const listed = blocks.listBetween(at(23, 0), at(24, 0)).map((block) => block.id);

    expect(listed).toEqual([early.id, late.id]);
    expect(listed).not.toContain(before.id);
    expect(listed).not.toContain(after.id);
  });

  it('includes a block that runs across an edge, and not one that only touches it', () => {
    const overStart = blocks.create({ taskId, startAt: at(22, 23), endAt: at(23, 1) });
    const overEnd = blocks.create({ taskId, startAt: at(23, 23), endAt: at(24, 1) });
    blocks.create({ taskId, startAt: at(22, 22), endAt: at(23, 0) });
    blocks.create({ taskId, startAt: at(24, 0), endAt: at(24, 1) });

    expect(blocks.listBetween(at(23, 0), at(24, 0)).map((block) => block.id)).toEqual([
      overStart.id,
      overEnd.id,
    ]);
  });
});

describe('TimeBlockService — update and delete', () => {
  it('moves a block, or changes one of its times', () => {
    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });

    expect(blocks.update(block.id, { startAt: at(24, 9), endAt: at(24, 11) })).toMatchObject({
      startAt: at(24, 9),
      endAt: at(24, 11),
    });
    expect(blocks.update(block.id, { endAt: at(24, 10) })).toMatchObject({
      startAt: at(24, 9),
      endAt: at(24, 10),
    });
    expect(blocks.update(block.id, { startAt: at(24, 9, 30) })).toMatchObject({
      startAt: at(24, 9, 30),
      endAt: at(24, 10),
    });
  });

  it('refuses a time that would end the block before it starts, keeping it as it was', () => {
    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });

    // a new start alone, after the end it keeps
    expect(() => blocks.update(block.id, { startAt: at(23, 13) })).toThrow(InvalidInputError);
    expect(() => blocks.update(block.id, { endAt: at(23, 10) })).toThrow(InvalidInputError);
    expect(blocks.getById(block.id)).toEqual(block);
  });

  it('removes one block, leaving the task and its other blocks', () => {
    const first = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });
    const second = blocks.create({ taskId, startAt: at(24, 10), endAt: at(24, 12) });

    blocks.delete(first.id);

    expect(blocks.listForTask(taskId).map((block) => block.id)).toEqual([second.id]);
    expect(tasks.getById(taskId).id).toBe(taskId);
    expect(() => blocks.getById(first.id)).toThrow(NotFoundError);
  });

  it('throws NotFoundError for an unknown block', () => {
    const id = generateId('timeBlock');
    expect(() => blocks.getById(id)).toThrow(NotFoundError);
    expect(() => blocks.update(id, { endAt: at(23, 12) })).toThrow(NotFoundError);
    expect(() => blocks.delete(id)).toThrow(NotFoundError);
  });
});

describe('TimeBlockService — a block follows its task', () => {
  it('hides the blocks of a task in the trash, and shows them again when it is restored', () => {
    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });

    archive.archiveTask(taskId);

    expect(blocks.listBetween(at(23, 0), at(24, 0))).toEqual([]);
    expect(blocks.listForTask(taskId)).toEqual([]);
    expect(() => blocks.getById(block.id)).toThrow(NotFoundError);
    expect(() => blocks.update(block.id, { endAt: at(23, 13) })).toThrow(NotFoundError);
    expect(() => blocks.delete(block.id)).toThrow(NotFoundError);
    // kept, for the restore
    expect(storedIds()).toEqual([block.id]);

    archive.restoreTask(taskId);

    expect(blocks.listBetween(at(23, 0), at(24, 0)).map((b) => b.id)).toEqual([block.id]);
  });

  it('hides a subtask’s blocks when its parent goes to the trash', () => {
    const subtask = tasks.createSubtask(taskId, { title: 'Write the tests' });
    blocks.create({ taskId: subtask.id, startAt: at(23, 10), endAt: at(23, 12) });

    archive.archiveTask(taskId);
    expect(blocks.listBetween(at(23, 0), at(24, 0))).toEqual([]);

    archive.restoreTask(taskId);
    expect(blocks.listBetween(at(23, 0), at(24, 0))).toHaveLength(1);
  });

  it('deletes a task’s blocks with it, and its subtasks’ with theirs', () => {
    const subtask = tasks.createSubtask(taskId, { title: 'Write the tests' });
    const kept = tasks.createTask({ title: 'Audit OAuth scopes' });
    blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });
    blocks.create({ taskId: subtask.id, startAt: at(24, 10), endAt: at(24, 12) });
    const other = blocks.create({ taskId: kept.id, startAt: at(23, 14), endAt: at(23, 15) });

    archive.archiveTask(taskId);
    tasks.deleteTask(taskId);

    expect(storedIds()).toEqual([other.id]);
  });

  it('keeps the blocks of a completed or cancelled task', () => {
    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });

    tasks.updateStatus(taskId, TaskStatus.CANCELLED);

    expect(blocks.listForTask(taskId)).toMatchObject([
      { id: block.id, task: { status: TaskStatus.CANCELLED } },
    ]);
  });

  it('gives a duplicate of the task no blocks', () => {
    blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });

    const copy = tasks.duplicateTask(taskId);

    expect(blocks.listForTask(copy.id)).toEqual([]);
  });
});

describe('TimeBlockService — the table', () => {
  it('refuses a row that ends before it starts, and one for no task', () => {
    const insert = (values: typeof timeBlocks.$inferInsert) =>
      db.insert(timeBlocks).values(values).run();

    expect(() => insert({ taskId, startAt: at(23, 12), endAt: at(23, 10) })).toThrow(/CHECK/);
    expect(() =>
      insert({ taskId: generateId('task'), startAt: at(23, 10), endAt: at(23, 12) }),
    ).toThrow(/FOREIGN KEY/);
  });
});

describe('TimeBlockService — onChange', () => {
  it('sends each write once it is made, with the block as written', () => {
    const changes: TimeBlockChange[] = [];
    blocks.onChange((change) => changes.push(change));

    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });
    const moved = blocks.update(block.id, { startAt: at(23, 11), endAt: at(23, 13) });
    blocks.delete(block.id);

    expect(changes).toEqual([
      { type: 'created', block },
      { type: 'updated', block: moved },
      { type: 'deleted', blockId: block.id, taskId },
    ]);
  });

  it('sends nothing for a refused write', () => {
    const listener = vi.fn();
    const block = blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });
    blocks.onChange(listener);

    expect(() => blocks.update(block.id, { endAt: at(23, 9) })).toThrow(InvalidInputError);
    expect(() => blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 10) })).toThrow();

    expect(listener).not.toHaveBeenCalled();
  });

  it('stops sending to a listener that unsubscribed', () => {
    const listener = vi.fn();
    const unsubscribe = blocks.onChange(listener);
    unsubscribe();

    blocks.create({ taskId, startAt: at(23, 10), endAt: at(23, 12) });

    expect(listener).not.toHaveBeenCalled();
    expect(db.select().from(timeBlocks).where(eq(timeBlocks.taskId, taskId)).all()).toHaveLength(1);
  });
});
