import { TaskId, TimeBlockId, generateId } from '@common/ids';
import { check, index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { date, timesamps } from './utils';
import { tasks } from './tasks';

// Time scheduled for a task on the calendar's grid: a start and an end. Not an event: it has no
// calendar, colour or recurrence, and is neither searched nor favorited. A task has any number.
export const timeBlocks = sqliteTable(
  'time_blocks',
  {
    id: text()
      .primaryKey()
      .$type<TimeBlockId>()
      .$default(() => generateId('timeBlock')),
    taskId: text()
      .notNull()
      .$type<TaskId>()
      // a block belongs to its task: deleting the task deletes its blocks. A task in the trash
      // keeps them, and reads leave them out until it is restored
      .references(() => tasks.id, { onDelete: 'cascade' }),
    startAt: date().notNull(),
    endAt: date().notNull(),
    updatedAt: timesamps.updatedAt,
    createdAt: timesamps.createdAt,
  },
  (table) => [
    // listTimeBlocksBetween filters and orders by startAt, then id
    index('idx_time_blocks_start_at_id').on(table.startAt, table.id),
    // a task's blocks in time order (listTimeBlocksForTask), and the foreign key's cascade
    index('idx_time_blocks_task_id_start_at').on(table.taskId, table.startAt),
    check('time_block_end_after_start', sql`${table.endAt} > ${table.startAt}`),
  ],
);
