import { z } from 'zod';
import type { EventId, NoteId, ProjectId, TaskId, TimeBlockId } from '../ids';
import type { ExternalRef } from './integrations';
import type { OriginalStart } from './events';
import type {
  Archivable,
  Completeable,
  DateString,
  EventSummary,
  Model,
  NoteSummary,
  ProjectSummary,
  TaskSummary,
} from './shared';

export enum TaskPriority {
  // migrated to ints so sorting works
  // no priority: a synced task whose provider has none set (Linear's "No priority") or none
  // DevBrain can read (a provider with no priority field). Only sync sets it, never a guess at
  // one; the provider's own label, if any, is shown with it. It sorts below LOW.
  NONE = 0,
  LOW = 1, //  'low'
  MEDIUM = 2, // 'medium'
  HIGH = 3, // 'high'
}

/** The priorities a user sets on a task. NONE comes only from a provider, through sync. */
export type SettablePriority = Exclude<TaskPriority, TaskPriority.NONE>;

export const settablePrioritySchema = z.literal([
  TaskPriority.LOW,
  TaskPriority.MEDIUM,
  TaskPriority.HIGH,
]);

export enum TaskStatus {
  // migrated to ints so sorting works
  NOT_STARTED = 1, //'not_started'
  IN_PROGRESS = 2, // 'in_progress'
  COMPLETED = 3, // 'completed'
  // like COMPLETED it closes the task, but it never sets completedAt
  CANCELLED = 4,
}

/**
 * The groups of the task list's Focus grouping: what the Focus period holds. The period runs from
 * today to the last day the `tasks.focusPeriod` setting reaches. A task is in at most one group,
 * by its own dates and status alone: a subtask is placed like any other task, whatever its parent
 * is in.
 *
 * - `overdue`: open, and it slipped from the period before: its due date is before today and no
 *   earlier than that period's first day, started or not.
 * - `inProgress`: open, in the period (due within it, or with time scheduled within it that has
 *   not ended), and its status is In progress.
 * - `todo`: open, in the period, and not started.
 * - `completed`: completed, and the period's: it was due from the period's first day (today, or
 *   the first day of its week) to its last, had time scheduled within those days, or was
 *   completed on or after that first day.
 *
 * Any other task (open and due after the period, before the previous one or never; cancelled) is
 * in no group, and not on the Focus page.
 */
export const FOCUS_BUCKETS = ['inProgress', 'todo', 'overdue', 'completed'] as const;
export type FocusBucket = (typeof FOCUS_BUCKETS)[number];

export interface Task extends Model<TaskId>, Archivable, Completeable {
  // so it is not coupled to Drizzle
  title: string;
  description: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  // days, like an all-day event's dates: the same day in any time zone
  startDate: DateString | null;
  dueDate: DateString | null;
  parentTaskId: TaskId | null;
  projectId: ProjectId | null;
  linkedEventId: EventId | null;
  // with linkedEventId, the instance it is for (an EventRef): the instance's original start, in the
  // series or one-off linkedEventId. Set exactly when linkedEventId is
  linkedEventOriginalStart: OriginalStart | null;
  linkedNoteId: NoteId | null;
  pullRequestUrl: string | null;
  // set on every read: the link to the provider item it mirrors, or null for a local task
  external?: ExternalRef | null;
}

// What a row in a task's subtask list shows beside the task's own fields, from listSubtasks.
export interface SubtaskListItem extends Task {
  // always set on a listed task: null for a local one
  external: ExternalRef | null;
  // counts of the task's direct, unarchived subtasks, leaving out cancelled ones as project stats
  // do; null when none are left
  subtaskProgress: SubtaskProgress | null;
  project: ProjectSummary | null;
  // the event or note the task is linked to
  link: TaskLinkSummary | null;
  // the time scheduled for the task that is running or coming soonest; null with none left
  scheduled: ScheduledSummary | null;
}

// The time on the calendar a task row names: its stretch running or coming soonest when the list
// was read, and how many more come after it.
export interface ScheduledSummary {
  // the block's id: what the calendar's sheet opens
  id: TimeBlockId;
  startAt: Date;
  endAt: Date;
  more: number;
}

// A row in the task list, from listTasks: a subtask also names its parent.
export interface TaskListItem extends SubtaskListItem {
  // the parent of a subtask; null for a top-level task
  parentTask: TaskSummary | null;
}

// A row of the task list's tree, from listTaskTree and listSubtree: a task list row placed under
// its parent. The rows come in tree order: each root (a task whose parent is missing or filtered
// out), then its subtasks, each one's own subtasks under it, siblings in the list's sort order.
export interface TaskTreeItem extends TaskListItem {
  // 0 for a root, 1 for its subtask, 2 for a subtask of that, …
  depth: number;
  // on a root whose subtree is too big to come with it: how many matching subtasks it has, which
  // listSubtree loads when it is expanded; null on every other row, whose subtasks follow it
  subtreeSize: number | null;
}

export interface SubtaskProgress {
  completed: number;
  total: number;
}

export type TaskLinkSummary = ({ type: 'event' } & EventSummary) | ({ type: 'note' } & NoteSummary);

/**
 * What deleting a task removed: the task and every task below it at any depth (`taskIds`, the task
 * asked for first), and the notes that were the task note of one of them, kept with their link
 * cleared (`unlinkedNoteIds`).
 */
export interface TaskDeleteResult {
  taskIds: TaskId[];
  unlinkedNoteIds: NoteId[];
}
