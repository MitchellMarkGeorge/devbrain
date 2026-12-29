import type { TaskId, TimeBlockId } from '@common/ids';
import type { TimeBlock } from '@common/types';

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

// What a write changed, sent on the workspace's changes: the IPC layer tells the renderer, whose
// calendar and task views read the blocks. Sent once the row is written, with the block as written.
export type TimeBlockChange =
  | { type: 'created'; block: TimeBlock }
  | { type: 'updated'; block: TimeBlock }
  | { type: 'deleted'; blockId: TimeBlockId; taskId: TaskId };
