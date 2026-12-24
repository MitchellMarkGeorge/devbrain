import { Task, TaskPriority, TaskStatus } from '@common/types';
import { CreateSubTaskOptions, CreateTaskOptions } from './types';
import { InvalidInputError } from '../shared/errors';
import { type SubtaskInheritanceRules } from './defaults';
import { linkColumns } from '../events/links';
import type { Db } from '../shared/db';

// The column values of a new task or subtask, from what its caller gives and what it inherits.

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

// what a subtask takes from its parent
export type SubtaskParent = Pick<
  Task,
  'id' | 'dueDate' | 'projectId' | 'linkedNoteId' | 'linkedEventId' | 'linkedEventOriginalStart'
>;

type TaskLinkColumns = Pick<Task, 'linkedNoteId' | 'linkedEventId' | 'linkedEventOriginalStart'>;

// The row createTask inserts: a local top-level task, its event link normalized (linkColumns) in
// `db`, which may be the caller's transaction. Throws InvalidInputError for both links, and what
// normalize refuses.
export function newTaskValues(db: Db, options: CreateTaskOptions): NewTaskValues {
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
    completedAt: options.status === TaskStatus.COMPLETED ? new Date() : null,
  };
}

// The parent's link, or no link.
export function linkOf(parent: SubtaskParent | null): TaskLinkColumns {
  return {
    linkedNoteId: parent?.linkedNoteId ?? null,
    linkedEventId: parent?.linkedEventId ?? null,
    linkedEventOriginalStart: parent?.linkedEventOriginalStart ?? null,
  };
}

// The row createSubtask inserts under `parent`. Its project, link and due date are its own where
// given (null: none); left out, each is the parent's where `inherits` says a subtask takes it, else
// none. A link of its own is normalized (linkColumns) in `db`, which may be the caller's
// transaction. Throws InvalidInputError for both links, and what normalize refuses.
export function newSubtaskValues(
  db: Db,
  parent: SubtaskParent,
  options: CreateSubTaskOptions,
  inherits: SubtaskInheritanceRules,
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
    completedAt: options.status === TaskStatus.COMPLETED ? new Date() : null,
  };
}
