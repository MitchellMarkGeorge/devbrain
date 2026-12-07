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
  Page,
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
 * today to the last day the `tasks.focusPeriod` setting reaches, and a task is in it when it is
 * due within it, or has time scheduled within it that has not ended. An open task is in
 * at most one group, by its own dates and status:
 *
 * - `overdue`: it slipped from the period before: its due date is before today and no earlier
 *   than that period's first day, started or not.
 * - `inProgress`: it is in the period, and its status is In progress.
 * - `todo`: it is in the period, and not started.
 *
 * An open task that is none of these (due after the period, due before the previous one, or with
 * no due date) is in no group, and not on the Focus page.
 *
 * A completed task is in `completed` when it is the period's: it was due from the period's first
 * day (today, or the first day of its week) to its last, had time scheduled within those days, or
 * was completed on or after that first day. Otherwise, like every cancelled task, it is in none.
 *
 * A task under open tasks takes the highest place among itself and them, in the order
 * `inProgress`, `overdue`, `todo`, then none. A subtask is therefore never behind the work it
 * belongs to: the subtasks of a task in progress are in progress with it, under it, whatever
 * their own dates.
 */
export const FOCUS_BUCKETS = ['inProgress', 'todo', 'overdue', 'completed'] as const;
export type FocusBucket = (typeof FOCUS_BUCKETS)[number];

/**
 * What the task list's `focus` filter keeps: one group, or `inFocus`, the Focus page's whole set
 * (every group's), which each of its views arranges.
 */
export const FOCUS_SCOPES = [...FOCUS_BUCKETS, 'inFocus'] as const;
export type FocusScope = (typeof FOCUS_SCOPES)[number];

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

/**
 * The groups the Focus page draws, in order: the period's tasks, what slipped from the last, then
 * what is done.
 */
export const FOCUS_PAGE_BUCKETS = FOCUS_BUCKETS;

/** One group of the Focus grouping: the first page of its tree, as `listTaskTree` reads it. */
export interface FocusGroup extends Page<TaskTreeItem> {
  bucket: (typeof FOCUS_PAGE_BUCKETS)[number];
}

/**
 * The Focus grouping in one read (listFocus): each of its groups' first page, in order.
 */
export interface FocusList {
  groups: FocusGroup[];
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
