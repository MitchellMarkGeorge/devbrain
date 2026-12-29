import type { TimeBlockId } from '@common/ids';
import type { TimeBlock } from '@common/types';
import { timeBlocks } from '@main/db/schema/time-blocks';
import { eq } from 'drizzle-orm';
import type { WorkspaceScope } from '../scope';
import { InvalidInputError } from '../shared/errors';
import { assertNotTrashed } from '../shared/trash';
import { getTimeBlock } from './queries';
import type { CreateTimeBlockOptions, UpdateTimeBlockOptions } from './types';

// Time scheduled for tasks: blocks on the calendar's grid, each a start and an end set aside to
// work on one task. Scheduling is apart from the task's due date, which nothing here reads or
// writes. A task has any number of blocks, on any days, and they may overlap each other and events.
//
// - A block is DevBrain's own, whoever owns its task: a synced task's fields belong to its
//   provider, but its blocks are made, moved and removed here like any other's, and nothing is
//   sent to the provider.
// - A block follows its task. One of a task in the trash is kept but left out of every read, so
//   it comes back when the task is restored (or its provider sends it again); one of a deleted
//   task goes with it, by the foreign key. A completed or cancelled task keeps its blocks.

// what a time block command works with
export type TimeBlockWrite = Pick<WorkspaceScope, 'db' | 'changes'>;

/**
 * Schedules time for a task. Throws NotFoundError for an unknown task, AlreadyArchivedError for
 * one in the trash, and InvalidInputError unless the end is after the start. A synced task and
 * a completed or cancelled one are accepted.
 */
export function createTimeBlock(ws: TimeBlockWrite, options: CreateTimeBlockOptions): TimeBlock {
  checkTimes(options.startAt, options.endAt);
  // synchronous from this check to the insert, so the task cannot be trashed in between
  assertNotTrashed(ws.db, options.taskId);
  const { id } = ws.db
    .insert(timeBlocks)
    .values({ taskId: options.taskId, startAt: options.startAt, endAt: options.endAt })
    .returning({ id: timeBlocks.id })
    .get();
  const block = getTimeBlock(ws.db, id);
  ws.changes.emit({ area: 'timeBlock', type: 'created', block });
  return block;
}

/**
 * Moves a block, or changes its length. The times are checked as the block will have them, so a
 * new start alone must still be before the end it keeps. Throws as getTimeBlock does, and
 * InvalidInputError unless the end is after the start; a refused update writes nothing.
 */
export function updateTimeBlock(
  ws: TimeBlockWrite,
  id: TimeBlockId,
  updates: UpdateTimeBlockOptions,
): TimeBlock {
  const existing = getTimeBlock(ws.db, id);
  const startAt = updates.startAt ?? existing.startAt;
  const endAt = updates.endAt ?? existing.endAt;
  checkTimes(startAt, endAt);
  ws.db.update(timeBlocks).set({ startAt, endAt }).where(eq(timeBlocks.id, id)).run();
  const block = getTimeBlock(ws.db, id);
  ws.changes.emit({ area: 'timeBlock', type: 'updated', block });
  return block;
}

// Removes a block; its task is untouched. Throws as getTimeBlock does.
export function deleteTimeBlock(ws: TimeBlockWrite, id: TimeBlockId): void {
  const { taskId } = getTimeBlock(ws.db, id);
  ws.db.delete(timeBlocks).where(eq(timeBlocks.id, id)).run();
  ws.changes.emit({ area: 'timeBlock', type: 'deleted', blockId: id, taskId });
}

// a block lasts some time: its end is after its start
function checkTimes(startAt: Date, endAt: Date): void {
  if (endAt.getTime() <= startAt.getTime()) {
    throw new InvalidInputError('endAt must be after startAt');
  }
}
