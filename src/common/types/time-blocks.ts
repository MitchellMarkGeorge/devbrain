import type { TaskId, TimeBlockId } from '../ids';
import type { TaskStatus } from './tasks';

// Time scheduled for a task: a start and an end on the calendar's grid, set aside to work on it.
// A task has any number, on any days, whatever its due date. A block has nothing of its own but
// its times: what it shows (title, status) is its task's, read with it.
export interface TimeBlock {
  id: TimeBlockId;
  taskId: TaskId;
  startAt: Date;
  // after startAt
  endAt: Date;
  // the task as it is now, for drawing the block
  task: TimeBlockTask;
  createdAt: Date;
  updatedAt: Date;
}

// what a block draws of its task
export interface TimeBlockTask {
  id: TaskId;
  title: string;
  status: TaskStatus;
}
