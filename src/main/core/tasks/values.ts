import { generateId, type TaskId } from '@common/ids';
import {
  type AppSettings,
  ProjectStatus,
  type Task,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import { linkColumns } from '../events/refs';
import type { Db } from '../shared/db';
import { InvalidInputError } from '../shared/errors';
import type {
  CreateSubTaskOptions,
  CreateSubtaskTreeOptions,
  CreateTaskOptions,
  CreateTaskTreeOptions,
} from './types';
import { copyTitle } from './utils';

// The rows a task command inserts, from the options it was given. They write nothing and take no
// scope: the settings and the time (`now`, the completedAt of one made Completed) come in as
// arguments, and `db` (which may be the caller's transaction) is only read, to store an event link in
// normal form.

// the columns a new task is inserted with; the database fills in its id (unless given) and stamps
export type NewTaskValues = Pick<
  Task,
  | 'title'
  | 'description'
  | 'status'
  | 'priority'
  | 'startDate'
  | 'dueDate'
  | 'parentTaskId'
  | 'projectId'
  | 'linkedEventId'
  | 'linkedEventOriginalStart'
  | 'linkedNoteId'
  | 'pullRequestUrl'
  | 'completedAt'
>;

// a new task whose id is made before it is inserted, so its subtasks can name it
export type NewTaskRow = NewTaskValues & { id: TaskId };

// what a subtask takes from its parent
type SubtaskParent = Pick<
  Task,
  'id' | 'dueDate' | 'projectId' | 'linkedNoteId' | 'linkedEventId' | 'linkedEventOriginalStart'
>;

type TaskLinkColumns = Pick<Task, 'linkedNoteId' | 'linkedEventId' | 'linkedEventOriginalStart'>;

// What a subtask made without its own takes from its parent: the parent's project, its linked event
// or note, its due date.
type SubtaskInheritanceRules = AppSettings['tasks']['subtaskInheritanceRules'];

// the status a project made from a task starts in
export const PROJECT_STATUS_OF_TASK: Record<TaskStatus, ProjectStatus> = {
  [TaskStatus.NOT_STARTED]: ProjectStatus.NOT_STARTED,
  [TaskStatus.IN_PROGRESS]: ProjectStatus.ACTIVE,
  [TaskStatus.COMPLETED]: ProjectStatus.COMPLETED,
  [TaskStatus.CANCELLED]: ProjectStatus.ON_HOLD,
};

// The row createTask inserts: a local top-level task, its event link normalized (linkColumns).
// Throws InvalidInputError for both links, and what normalize refuses.
export function newTaskValues(db: Db, options: CreateTaskOptions, now: Date): NewTaskValues {
  if (options.linkedEventId && options.linkedNoteId) {
    throw new InvalidInputError('Tasks cannot be linked to both an event and a note');
  }
  return {
    title: options.title,
    description: options.description ?? null,
    status: options.status ?? TaskStatus.NOT_STARTED,
    priority: options.priority ?? TaskPriority.LOW,
    dueDate: options.dueDate ?? null,
    startDate: options.startDate ?? null,
    // subtasts are created seperately
    parentTaskId: null,
    projectId: options.projectId ?? null,
    // only one of theses should be defined if at all
    linkedNoteId: options.linkedNoteId ?? null,
    ...linkColumns(db, options.linkedEventId, options.linkedEventOriginalStart),
    pullRequestUrl: options.pullRequestUrl ?? null,
    completedAt: options.status === TaskStatus.COMPLETED ? now : null,
  };
}

// The parent's link, or no link.
export function linkOf(parent: TaskLinkColumns | null): TaskLinkColumns {
  return {
    linkedNoteId: parent?.linkedNoteId ?? null,
    linkedEventId: parent?.linkedEventId ?? null,
    linkedEventOriginalStart: parent?.linkedEventOriginalStart ?? null,
  };
}

// The row createSubtask inserts under `parent`. Its project, link and due date are its own where
// given (null: none); left out, each is the parent's where `inherits` says a subtask takes it, else
// none. A link of its own is normalized (linkColumns). Throws InvalidInputError for both links, and
// what normalize refuses.
export function newSubtaskValues(
  db: Db,
  parent: SubtaskParent,
  options: CreateSubTaskOptions,
  inherits: SubtaskInheritanceRules,
  now: Date,
): NewTaskValues {
  if (options.linkedEventId && options.linkedNoteId) {
    throw new InvalidInputError('Tasks cannot be linked to both an event and a note');
  }
  // either link given (or null) says the subtask's link: the other is then none
  const ownLink = options.linkedEventId !== undefined || options.linkedNoteId !== undefined;
  const link: TaskLinkColumns = ownLink
    ? {
        linkedNoteId: options.linkedNoteId ?? null,
        ...linkColumns(db, options.linkedEventId, options.linkedEventOriginalStart),
      }
    : linkOf(inherits.link ? parent : null);
  return {
    title: options.title,
    description: options.description ?? null,
    status: options.status ?? TaskStatus.NOT_STARTED,
    priority: options.priority ?? TaskPriority.LOW,
    dueDate:
      options.dueDate !== undefined ? options.dueDate : inherits.dueDate ? parent.dueDate : null,
    startDate: options.startDate ?? null,
    parentTaskId: parent.id,
    projectId:
      options.projectId !== undefined
        ? options.projectId
        : inherits.project
          ? parent.projectId
          : null,
    ...link,
    pullRequestUrl: options.pullRequestUrl ?? null,
    completedAt: options.status === TaskStatus.COMPLETED ? now : null,
  };
}

// The rows createTaskTrees inserts, each task before its subtasks, depth first: each is checked and
// filled as newTaskValues and newSubtaskValues do.
export function newTreeRows(
  db: Db,
  trees: CreateTaskTreeOptions[],
  inherits: SubtaskInheritanceRules,
  now: Date,
): NewTaskRow[] {
  const rows: NewTaskRow[] = [];
  const add = (values: NewTaskValues): NewTaskRow => {
    const row = { ...values, id: generateId('task') };
    rows.push(row);
    return row;
  };
  const addSubtasks = (parent: SubtaskParent, subtasks: CreateSubtaskTreeOptions[] = []) => {
    for (const subtask of subtasks) {
      addSubtasks(add(newSubtaskValues(db, parent, subtask, inherits, now)), subtask.subtasks);
    }
  };
  for (const tree of trees) addSubtasks(add(newTaskValues(db, tree, now)), tree.subtasks);
  return rows;
}

// The rows duplicateTask inserts: a copy of `root` under `parentTaskId`, titled as a copy, then of
// the tasks of `subtree` below it, each task before its subtasks and siblings in `subtree`'s order.
export function copiedRows(root: Task, subtree: Task[], parentTaskId: TaskId | null): NewTaskRow[] {
  const childrenOf = new Map<TaskId, Task[]>();
  for (const row of subtree) {
    if (row.id === root.id || !row.parentTaskId) continue;
    childrenOf.set(row.parentTaskId, [...(childrenOf.get(row.parentTaskId) ?? []), row]);
  }
  // parents before their subtasks, so each parent row exists when its subtasks go in; a row
  // under an archived task is not reached, as it is not shown under the task
  const rows: NewTaskRow[] = [];
  const copy = (row: Task, newParentId: TaskId | null, title: string) => {
    const newId = generateId('task');
    rows.push({
      id: newId,
      title,
      description: row.description,
      status: row.status,
      priority: row.priority,
      startDate: row.startDate,
      dueDate: row.dueDate,
      parentTaskId: newParentId,
      projectId: row.projectId,
      linkedEventId: row.linkedEventId,
      linkedEventOriginalStart: row.linkedEventOriginalStart,
      linkedNoteId: row.linkedNoteId,
      pullRequestUrl: row.pullRequestUrl,
      completedAt: row.completedAt,
    });
    for (const child of childrenOf.get(row.id) ?? []) copy(child, newId, child.title);
  };
  copy(root, parentTaskId, copyTitle(root.title));
  return rows;
}
