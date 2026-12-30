import type { EventId, NoteId, ProjectId } from '@common/ids';
import type {
  DateString,
  FocusBucket,
  Note,
  OneOrMany,
  Project,
  SettablePriority,
  Task,
  TaskDeleteResult,
  TaskPriority,
  TaskStatus,
  OriginalStart,
} from '@common/types';

export interface CreateTaskOptions {
  title: string;
  description?: string;
  // optional for quick capture, will be given defaults
  priority?: SettablePriority;
  status?: TaskStatus;

  // days as YYYY-MM-DD (@common/dates). Left out or null: no due date
  dueDate?: DateString | null;
  startDate?: DateString;
  projectId?: ProjectId;
  // either, not both. The instance the task is for (an EventRef): an event, and the instance's
  // original start, which may be left out for an event that is an instance itself (a one-off, or a
  // override); a series needs it. Stored normalized
  linkedEventId?: EventId | null;
  linkedEventOriginalStart?: OriginalStart;
  linkedNoteId?: NoteId | null;
  pullRequestUrl?: string;
}

export interface CreateSubTaskOptions {
  title: string;
  description?: string;
  priority?: SettablePriority;
  status?: TaskStatus;
  // Each of these left out: the parent's, where the subtask settings say a subtask takes it
  // (tasks.subtaskInheritanceRules), else none. Null: none. Given: the subtask's own.
  dueDate?: DateString | null;
  projectId?: ProjectId | null;
  // the link, as on a task: an event (with its instance's original start) or a note, not both.
  // Either one given or null says the subtask's link, and the parent's is not taken
  linkedEventId?: EventId | null;
  linkedEventOriginalStart?: OriginalStart;
  linkedNoteId?: NoteId | null;
  startDate?: DateString;
  pullRequestUrl?: string;
}

// A task and its subtasks, at any depth, for createTaskTrees. Each subtask takes from its parent
// what it is made without, as createSubtask does.
export interface CreateTaskTreeOptions extends CreateTaskOptions {
  subtasks?: CreateSubtaskTreeOptions[];
}

export interface CreateSubtaskTreeOptions extends CreateSubTaskOptions {
  subtasks?: CreateSubtaskTreeOptions[];
}

// export type TaskSort = 'priority' | 'dueDate' | 'status' | 'createdAt' | 'updatedAt';

export interface TaskFilterOptions {
  // a list: the tasks in any of these statuses
  status?: OneOrMany<TaskStatus>;
  // allowing null for some options to be able to test the absence of said links
  // for example, getting all tasks that are without a project
  // a list: the tasks in any of these projects, null among them being the tasks in none
  projectId?: OneOrMany<ProjectId | null>;
  noteId?: NoteId | null;
  eventId?: EventId | null;
  // with eventId: the tasks of that instance; left out, every task on eventId (for an override,
  // the tasks of that occurrence)
  eventOriginalStart?: OriginalStart;
  // a list: the tasks with any of these priorities
  priority?: OneOrMany<TaskPriority>;
  // days as YYYY-MM-DD: due on that day, before it, after it
  dueOn?: DateString;
  dueBefore?: DateString;
  dueAfter?: DateString;
  // true: only tasks with no due date (the tasks page's "No due date" filter and group)
  noDueDate?: boolean;
  // only tasks with no time scheduled that ends after this instant: the calendar's "To schedule"
  notScheduledFrom?: Date;
  // true: only tasks with time scheduled that has not ended (the ones a list draws the scheduled
  // pill on); false: only the ones without (the tasks page's Scheduled filter)
  scheduled?: boolean;

  // only the tasks of the Focus grouping (FocusBucket, @common/types) on the day `today`
  // (YYYY-MM-DD): those in `bucket`, or without one, those in any group (the Focus page's whole
  // set). `from` is the first day of the Focus period (`today`, or the first day of its week) and
  // `until` its last (`today` or later)
  focus?: { bucket?: FocusBucket; today: DateString; from: DateString; until: DateString };

  // the tasks page's Upcoming view on the day `today` (YYYY-MM-DD): open tasks due after it. Its own
  // field, so the page's Due filter (`dueBefore`, `dueAfter`, `dueOn`) narrows it rather than
  // replacing its bound
  upcoming?: { today: DateString };

  // true: the tasks with a task note (a note not in the trash linked to the task); false: those with
  // none
  hasTaskNote?: boolean;

  excludeSubtasks?: boolean;
  // backs the showCompletedTasks setting: hides completed and cancelled tasks together
  excludeClosed?: boolean;
  // only completed and cancelled tasks: the due grouping's Earlier, what was due before today and
  // is closed
  onlyClosed?: boolean;
  // external: synced from an integration; local: everything else, detached tasks included
  origin?: 'local' | 'external';
}

export interface TaskSortOptions {
  sortBy: 'priority' | 'dueDate' | 'status' | 'createdAt' | 'updatedAt';
  direction?: 'asc' | 'desc';
}

// links, sub/parent task relationships, time stamps, project membership  and status are updated seperatly and have thier own logic
// A field left out is kept; null clears one the model allows to be empty.
export interface UpdateTaskOptions {
  title?: string;
  description?: string | null;
  priority?: SettablePriority;
  startDate?: DateString | null;
  dueDate?: DateString | null;
  pullRequestUrl?: string | null;
}

// What updateTasks sets on every task it is given: the fields the selection bar edits. A field left
// out is kept; a null due date or project clears it. Status sets completedAt as updateTaskStatus does.
export interface BulkTaskPatch {
  status?: TaskStatus;
  priority?: SettablePriority;
  dueDate?: DateString | null;
  projectId?: ProjectId | null;
}

export interface UpdateTaskLinkOptions {
  // either, not both; the event link as on create
  linkedEventId?: EventId | null;
  linkedEventOriginalStart?: OriginalStart;
  linkedNoteId?: NoteId | null;
}

// What convertTaskToProject made and changed, for its `converted` change.
export interface TaskConversion {
  // the task as archived
  task: Task;
  project: Project;
  // the task's subtasks, now top-level tasks of the project
  movedTasks: Task[];
  // the task's task note, now the project's and linked to no task; null when it had none
  note: Note | null;
}

// What a task command changed, sent on the workspace's changes once its rows are written, with each
// row as written: the IPC layer tells the renderer. `converted` names the project a task became and
// every row that conversion changed.
export type TaskChange =
  | { type: 'created'; task: Task }
  | { type: 'updated'; task: Task }
  | ({ type: 'converted' } & TaskConversion)
  | ({ type: 'deleted' } & TaskDeleteResult);
