import type { TaskListItem, TaskTreeItem } from '@common/types';

/**
 * The fields of core's `TaskListItem` a task row, a board card and a task list read. Pass a
 * `TaskListItem`, or a `SubtaskListItem` (a task's own subtasks, which name no parent), as it is,
 * or a `TaskTreeItem` (core's `tasks.tree`), whose `depth` a nested `TaskList` draws. `scheduled`
 * and `startDate` may be left out by a caller that has no list row (a drafted task).
 */
export type TaskRowData = Pick<
  TaskListItem,
  | 'id'
  | 'title'
  | 'status'
  | 'priority'
  | 'dueDate'
  | 'subtaskProgress'
  | 'project'
  | 'link'
  | 'external'
> &
  Partial<Pick<TaskListItem, 'parentTask' | 'scheduled' | 'startDate'>> &
  Partial<Pick<TaskTreeItem, 'depth'>>;
