import { z } from 'zod';
import type { TimeBlock } from '@common/types';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zId } from '../zod';

// Time scheduled for tasks: blocks on the calendar's grid, each with its task's title and status.
// A block of a task in the trash is in no read, and a write to one fails with not_found. A synced
// task's blocks are written like any other's: they are DevBrain's, not its provider's.

const byId = z.object({ id: zId('timeBlock') });

export const timeBlocksRouter = t.router({
  // one block, with its task: the sheet of a scheduled time
  get: wsProcedure
    .input(byId)
    .query(({ ctx, input }): TimeBlock => ctx.workspace.timeBlocks.getById(input.id)),

  // every block overlapping [start, end), by start, unpaged: the calendar's visible range
  listBetween: wsProcedure
    .input(z.object({ start: z.date(), end: z.date() }))
    .query(({ ctx, input }): TimeBlock[] =>
      ctx.workspace.timeBlocks.listBetween(input.start, input.end),
    ),

  // the task's blocks, past and coming, by start
  listForTask: wsProcedure
    .input(z.object({ taskId: zId('task') }))
    .query(({ ctx, input }): TimeBlock[] => ctx.workspace.timeBlocks.listForTask(input.taskId)),

  // the end must be after the start
  create: wsProcedure
    .input(z.object({ taskId: zId('task'), startAt: z.date(), endAt: z.date() }))
    .mutation(({ ctx, input }): TimeBlock => ctx.workspace.timeBlocks.create(input)),

  // moves the block or changes its length; a time left out stays
  update: wsProcedure
    .input(byId.extend({ startAt: z.date().optional(), endAt: z.date().optional() }))
    .mutation(
      ({ ctx, input: { id, ...updates } }): TimeBlock =>
        ctx.workspace.timeBlocks.update(id, updates),
    ),

  // removes the block; its task is untouched
  delete: wsProcedure
    .input(byId)
    .mutation(({ ctx, input }): void => ctx.workspace.timeBlocks.delete(input.id)),
});
