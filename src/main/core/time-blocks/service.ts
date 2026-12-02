import { TaskId, TimeBlockId } from '@common/ids';
import { TimeBlock } from '@common/types';
import { tasks } from '@main/db/schema/tasks';
import { timeBlocks } from '@main/db/schema/time-blocks';
import { and, asc, eq, gt, isNull, lt, SQL } from 'drizzle-orm';
import { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { ChangeListener, ChangeListeners } from '../shared/changes';
import { InvalidInputError, NotFoundError } from '../shared/errors';
import { assertNotTrashed } from '../shared/trash';

export interface CreateTimeBlockOptions {
  taskId: TaskId;
  startAt: Date;
  // after startAt
  endAt: Date;
}

// the block's new start, end or both; the one left out stays
export interface UpdateTimeBlockOptions {
  startAt?: Date;
  endAt?: Date;
}

// What a write changed, for in-process subscribers: the IPC layer tells the renderer, whose
// calendar and task views read the blocks. Sent after the write commits, with the block as written.
export type TimeBlockChange =
  | { type: 'created'; block: TimeBlock }
  | { type: 'updated'; block: TimeBlock }
  | { type: 'deleted'; blockId: TimeBlockId; taskId: TaskId };

/**
 * Time scheduled for tasks: blocks on the calendar's grid, each a start and an end set aside to
 * work on one task. Scheduling is apart from the task's due date, which nothing here reads or
 * writes. A task has any number of blocks, on any days, and they may overlap each other and events.
 *
 * - A block is DevBrain's own, whoever owns its task: a synced task's fields belong to its
 *   provider, but its blocks are made, moved and removed here like any other's, and nothing is
 *   sent to the provider.
 * - A block follows its task. One of a task in the trash is kept but left out of every read, so
 *   it comes back when the task is restored (or its provider sends it again); one of a deleted
 *   task goes with it, by the foreign key. A completed or cancelled task keeps its blocks.
 * - Every read returns a block with what it draws of its task (`task`), as the task is now.
 */
export class TimeBlockService {
  private readonly changes = new ChangeListeners<TimeBlockChange>('Time block');

  constructor(private readonly db: BetterSQLite3Database) {}

  // returns a function that unsubscribes the listener
  onChange(listener: ChangeListener<TimeBlockChange>): () => void {
    return this.changes.add(listener);
  }

  // Throws NotFoundError for an unknown block, or one whose task is in the trash
  getById(id: TimeBlockId): TimeBlock {
    const block = this.read(eq(timeBlocks.id, id))[0];
    if (!block) throw new NotFoundError(id);
    return block;
  }

  /**
   * Every block that overlaps [start, end), by start: what the calendar draws for its visible
   * range. A block that only touches the range (it ends at `start`, or starts at `end`) is not in
   * it. Unpaginated, since a view's range is bounded.
   */
  listBetween(start: Date, end: Date): TimeBlock[] {
    return this.read(and(lt(timeBlocks.startAt, end), gt(timeBlocks.endAt, start)));
  }

  // the task's blocks, past and coming, by start; none for an unknown task or one in the trash
  listForTask(taskId: TaskId): TimeBlock[] {
    return this.read(eq(timeBlocks.taskId, taskId));
  }

  /**
   * Schedules time for a task. Throws NotFoundError for an unknown task, AlreadyArchivedError for
   * one in the trash, and InvalidInputError unless the end is after the start. A synced task and
   * a completed or cancelled one are accepted.
   */
  create(options: CreateTimeBlockOptions): TimeBlock {
    checkTimes(options.startAt, options.endAt);
    // synchronous from this check to the insert, so the task cannot be trashed in between
    assertNotTrashed(this.db, options.taskId);
    const { id } = this.db
      .insert(timeBlocks)
      .values({ taskId: options.taskId, startAt: options.startAt, endAt: options.endAt })
      .returning({ id: timeBlocks.id })
      .get();
    const block = this.getById(id);
    this.changes.emit({ type: 'created', block });
    return block;
  }

  /**
   * Moves a block, or changes its length. The times are checked as the block will have them, so a
   * new start alone must still be before the end it keeps. Throws as getById does, and
   * InvalidInputError unless the end is after the start; a refused update writes nothing.
   */
  update(id: TimeBlockId, updates: UpdateTimeBlockOptions): TimeBlock {
    const existing = this.getById(id);
    const startAt = updates.startAt ?? existing.startAt;
    const endAt = updates.endAt ?? existing.endAt;
    checkTimes(startAt, endAt);
    this.db.update(timeBlocks).set({ startAt, endAt }).where(eq(timeBlocks.id, id)).run();
    const block = this.getById(id);
    this.changes.emit({ type: 'updated', block });
    return block;
  }

  // Removes a block; its task is untouched. Throws as getById does.
  delete(id: TimeBlockId): void {
    const { taskId } = this.getById(id);
    this.db.delete(timeBlocks).where(eq(timeBlocks.id, id)).run();
    this.changes.emit({ type: 'deleted', blockId: id, taskId });
  }

  // the blocks `where` matches whose task is not in the trash, each with its task, by start
  private read(where: SQL | undefined): TimeBlock[] {
    return this.db
      .select({
        id: timeBlocks.id,
        taskId: timeBlocks.taskId,
        startAt: timeBlocks.startAt,
        endAt: timeBlocks.endAt,
        task: { id: tasks.id, title: tasks.title, status: tasks.status },
        createdAt: timeBlocks.createdAt,
        updatedAt: timeBlocks.updatedAt,
      })
      .from(timeBlocks)
      .innerJoin(tasks, eq(tasks.id, timeBlocks.taskId))
      .where(and(where, isNull(tasks.archivedAt)))
      .orderBy(asc(timeBlocks.startAt), asc(timeBlocks.id))
      .all();
  }
}

// a block lasts some time: its end is after its start
function checkTimes(startAt: Date, endAt: Date): void {
  if (endAt.getTime() <= startAt.getTime()) {
    throw new InvalidInputError('endAt must be after startAt');
  }
}
