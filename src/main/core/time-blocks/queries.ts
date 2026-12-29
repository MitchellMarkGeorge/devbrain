import type { TaskId, TimeBlockId } from '@common/ids';
import type { TimeBlock } from '@common/types';
import { tasks } from '@main/db/schema/tasks';
import { timeBlocks } from '@main/db/schema/time-blocks';
import { and, asc, eq, gt, isNull, lt, type SQL } from 'drizzle-orm';
import type { Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';

// Reads of the time scheduled for tasks. Each returns a block with what it draws of its task
// (`task`), as the task is now, and leaves out the blocks of a task in the trash.

// Throws NotFoundError for an unknown block, or one whose task is in the trash
export function getTimeBlock(db: Db, id: TimeBlockId): TimeBlock {
  const block = readTimeBlocks(db, eq(timeBlocks.id, id))[0];
  if (!block) throw new NotFoundError(id);
  return block;
}

/**
 * Every block that overlaps [start, end), by start: what the calendar draws for its visible
 * range. A block that only touches the range (it ends at `start`, or starts at `end`) is not in
 * it. Unpaginated, since a view's range is bounded.
 */
export function listTimeBlocksBetween(db: Db, start: Date, end: Date): TimeBlock[] {
  return readTimeBlocks(db, and(lt(timeBlocks.startAt, end), gt(timeBlocks.endAt, start)));
}

// the task's blocks, past and coming, by start; none for an unknown task or one in the trash
export function listTimeBlocksForTask(db: Db, taskId: TaskId): TimeBlock[] {
  return readTimeBlocks(db, eq(timeBlocks.taskId, taskId));
}

// the blocks `where` matches whose task is not in the trash, each with its task, by start
function readTimeBlocks(db: Db, where: SQL | undefined): TimeBlock[] {
  return db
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
