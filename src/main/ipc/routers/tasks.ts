import { z } from 'zod';
import { originalStartSchema } from '@common/original-starts';
import { safeUrlSchema } from '@common/safe-url';
import { dateStringSchema } from '@common/dates';
import {
  FOCUS_BUCKETS,
  settablePrioritySchema,
  type TaskDeleteResult,
  type TaskListItem,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import { setTaskFavorite } from '@main/core/favorites';
import { detachTask, reattachTask } from '@main/core/integrations';
import {
  convertTaskToProject,
  countTasks,
  createSubtask,
  createTask,
  deleteTask,
  demoteTask,
  duplicateTask,
  getTask,
  listSubtasks,
  listSubtree,
  listTasks,
  listTasksDueBetween,
  listTaskTree,
  promoteSubtask,
  taskToMarkdown,
  updateTask,
  updateTaskLinks,
  updateTaskProject,
  updateTasks,
  updateTaskStatus,
} from '@main/core/tasks';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zId, zOneOrMany, zPageFields } from '../zod';

// Tasks, subtasks and their links. Archiving one is the archive router's; detach and reattach hand
// a synced task to the user and back (core/integrations/detach.ts).

const byId = z.object({ id: zId('task') });

const title = z.string().trim().min(1);
// a filter can ask for NONE (synced tasks with no priority); a write sets only what a user can
const priorityFilter = z.enum(TaskPriority);
const priority = settablePrioritySchema;
const status = z.enum(TaskStatus);

// core's TaskFilterOptions (also the projects list's `withTasks`)
export const taskFilterSchema = z.object({
  status: zOneOrMany(status).optional(),
  // null: the tasks without one; a list: the tasks in any of them
  projectId: zOneOrMany(zId('project').nullable()).optional(),
  noteId: zId('note').nullable().optional(),
  eventId: zId('event').nullable().optional(),
  // with eventId, the tasks of that instance (its original start)
  eventOriginalStart: originalStartSchema.optional(),
  priority: zOneOrMany(priorityFilter).optional(),
  dueOn: dateStringSchema.optional(),
  dueBefore: dateStringSchema.optional(),
  dueAfter: dateStringSchema.optional(),
  noDueDate: z.boolean().optional(),
  notScheduledFrom: z.date().optional(),
  scheduled: z.boolean().optional(),
  focus: z
    .object({
      bucket: z.enum(FOCUS_BUCKETS).optional(),
      today: dateStringSchema,
      from: dateStringSchema,
      until: dateStringSchema,
    })
    .optional(),
  // open tasks due after `today`: the tasks page's Upcoming view
  upcoming: z.object({ today: dateStringSchema }).optional(),
  hasTaskNote: z.boolean().optional(),
  excludeSubtasks: z.boolean().optional(),
  excludeClosed: z.boolean().optional(),
  onlyClosed: z.boolean().optional(),
  origin: z.enum(['local', 'external']).optional(),
});

// core's TaskSortOptions
const sort = z.object({
  sortBy: z.enum(['priority', 'dueDate', 'status', 'createdAt', 'updatedAt']),
  direction: z.enum(['asc', 'desc']).optional(),
});

// core's CreateSubTaskOptions
const subtaskFields = {
  title,
  description: z.string().optional(),
  priority: priority.optional(),
  status: status.optional(),
  dueDate: dateStringSchema.optional(),
  startDate: dateStringSchema.optional(),
};

// core's UpdateTaskLinkOptions: a task links to an event or a note, not both. An event link is an
// EventRef: an event and `linkedEventOriginalStart`, its instance's original start, which a one-off or a
// override may leave out
const links = {
  linkedEventId: zId('event').nullable().optional(),
  linkedEventOriginalStart: originalStartSchema.optional(),
  linkedNoteId: zId('note').nullable().optional(),
};

export const tasksRouter = t.router({
  // a page of tasks; pass the previous page's nextCursor for the next
  list: wsProcedure
    .input(z.object({ filter: taskFilterSchema.optional(), sort: sort.optional(), ...zPageFields }))
    .query(({ ctx, input: { filter, sort, ...page } }) => listTasks(ctx.ws.db, filter, sort, page)),

  // every task due from `start` up to the day before `end`, by due date, unpaged: the calendar's
  // visible range
  listDueBetween: wsProcedure
    .input(z.object({ start: dateStringSchema, end: dateStringSchema }))
    .query(({ ctx, input }) => listTasksDueBetween(ctx.ws.db, input.start, input.end)),

  // how many tasks match the filter, as `list` would list them over all its pages (Home's counts)
  count: wsProcedure
    .input(z.object({ filter: taskFilterSchema.optional() }))
    .query(({ ctx, input }) => countTasks(ctx.ws.db, input.filter)),

  // a page of the task list as a tree (the tasks pages' list and grouped views): `limit` roots, each
  // with its matching subtasks in tree order; a root with too many comes alone, with subtreeSize
  tree: wsProcedure
    .input(z.object({ filter: taskFilterSchema.optional(), sort: sort.optional(), ...zPageFields }))
    .query(({ ctx, input: { filter, sort, ...page } }) =>
      listTaskTree(ctx.ws.db, filter, sort, page),
    ),

  // the matching subtasks of a root `tree` sent alone, under the same filter and sort
  subtree: wsProcedure
    .input(
      z.object({ id: zId('task'), filter: taskFilterSchema.optional(), sort: sort.optional() }),
    )
    .query(({ ctx, input: { id, filter, sort } }) => listSubtree(ctx.ws.db, id, filter, sort)),

  // a task as the task list shows it (its project, parent and link), in the trash too (its
  // `archivedAt` set): Trash opens it, and its page shows it read-only until it is restored
  get: wsProcedure
    .input(byId)
    .query(
      ({ ctx, input }): TaskListItem => getTask(ctx.ws.db, input.id, { includeArchived: true }),
    ),

  // a page of the task's direct subtasks
  subtasks: wsProcedure
    .input(z.object({ id: zId('task'), ...zPageFields }))
    .query(({ ctx, input: { id, ...page } }) => listSubtasks(ctx.ws.db, id, page)),

  // the due date is optional: left out or null, the task has none
  create: wsProcedure
    .input(
      z.object({
        ...subtaskFields,
        dueDate: dateStringSchema.nullable().optional(),
        projectId: zId('project').optional(),
        ...links,
      }),
    )
    .mutation(({ ctx, input }) => createTask(ctx.ws, input)),

  // its due date, project and link are its own where given (null: none); each left out is the
  // parent's where the `tasks.subtaskInheritanceRules` setting says a subtask takes it, else none
  createSubtask: wsProcedure
    .input(
      z.object({
        parentTaskId: zId('task'),
        ...subtaskFields,
        dueDate: dateStringSchema.nullable().optional(),
        projectId: zId('project').nullable().optional(),
        ...links,
      }),
    )
    .mutation(({ ctx, input: { parentTaskId, ...options } }) =>
      createSubtask(ctx.ws, parentTaskId, options),
    ),

  // the fields core's UpdateTaskOptions holds; status, project, links and the hierarchy each have
  // their own route. A field left out is kept; null clears the description, dates and PR link
  update: wsProcedure
    .input(
      z.object({
        id: zId('task'),
        title: title.optional(),
        description: z.string().nullable().optional(),
        priority: priority.optional(),
        startDate: dateStringSchema.nullable().optional(),
        dueDate: dateStringSchema.nullable().optional(),
        pullRequestUrl: safeUrlSchema.nullable().optional(),
      }),
    )
    .mutation(({ ctx, input: { id, ...updates } }) => updateTask(ctx.ws, id, updates)),

  // Sets the same fields on every selected task, all or nothing: one refused task (synced or
  // missing) fails the whole call and changes none. A null due date or project
  // clears it.
  updateMany: wsProcedure
    .input(
      z.object({
        ids: z.array(zId('task')).min(1),
        patch: z
          .object({
            status: status.optional(),
            priority: priority.optional(),
            dueDate: dateStringSchema.nullable().optional(),
            projectId: zId('project').nullable().optional(),
          })
          .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
            message: 'Set at least one field',
          }),
      }),
    )
    .mutation(({ ctx, input }) => updateTasks(ctx.ws, input.ids, input.patch)),

  // `completedAt` puts a completed task back as it was (an Undo of reopening it): core refuses one
  // with another status, or in the future
  updateStatus: wsProcedure
    .input(z.object({ id: zId('task'), status, completedAt: z.date().optional() }))
    .mutation(({ ctx, input }) =>
      updateTaskStatus(ctx.ws, input.id, input.status, {
        completedAt: input.completedAt,
      }),
    ),

  // null takes the task out of its project
  updateProject: wsProcedure
    .input(z.object({ id: zId('task'), projectId: zId('project').nullable() }))
    .mutation(({ ctx, input }) => updateTaskProject(ctx.ws, input.id, input.projectId)),

  // replaces both links: one left out is cleared. Only this task's: its subtasks keep their own
  updateLinks: wsProcedure
    .input(z.object({ id: zId('task'), ...links }))
    .mutation(({ ctx, input: { id, ...options } }) => updateTaskLinks(ctx.ws, id, options)),

  // makes a subtask a top-level task
  promote: wsProcedure.input(byId).mutation(({ ctx, input }) => promoteSubtask(ctx.ws, input.id)),

  // makes the task a subtask of `parentTaskId`. It keeps its project and link, and takes the new
  // parent's where it has none and the `tasks.subtaskInheritanceRules` setting says a subtask takes it
  demote: wsProcedure
    .input(z.object({ id: zId('task'), parentTaskId: zId('task') }))
    .mutation(({ ctx, input }) => demoteTask(ctx.ws, input.id, input.parentTaskId)),

  // Makes the task a project: its subtasks become the project's tasks and its task note the
  // project's, then the task goes to the trash. A synced task fails with external_read_only.
  // Returns the new project.
  convertToProject: wsProcedure
    .input(byId)
    .mutation(({ ctx, input }) => convertTaskToProject(ctx.ws, input.id)),

  // copies the task and its subtasks as local tasks ("Copy of …"); returns the copy
  duplicate: wsProcedure.input(byId).mutation(({ ctx, input }) => duplicateTask(ctx.ws, input.id)),

  // the task with its properties and subtasks as Markdown, for the clipboard
  toMarkdown: wsProcedure
    .input(byId)
    .query(({ ctx, input }) => taskToMarkdown(ctx.ws.db, input.id)),

  // the state wanted, not a toggle, so a double click or a stale view can't flip it back
  setFavorite: wsProcedure
    .input(z.object({ id: zId('task'), favorite: z.boolean() }))
    .mutation(({ ctx, input }) => setTaskFavorite(ctx.ws, input.id, input.favorite)),

  // Deletes an archived (trashed) task for good, with its subtasks at any depth; an active one
  // fails with not_archived. The response's `taskIds` lists every task removed, for the renderer to
  // drop. Its task notes are kept, unlinked (`unlinkedNoteIds`). A detached task is the user's own
  // copy: deleting it records nothing, so if Linear sends the issue again it syncs back as a new
  // task. Asking the user to confirm (general.confirmBeforeDeleting) is the renderer's.
  delete: wsProcedure
    .input(byId)
    .mutation(({ ctx, input }): TaskDeleteResult => deleteTask(ctx.ws, input.id)),

  // makes a synced task and its synced subtree local, editable copies
  detach: wsProcedure.input(byId).mutation(({ ctx, input }) => detachTask(ctx.ws, input.id)),

  // hands a detached task back to its provider and refreshes it from there; core moves the
  // integration to needs_reauth when the provider rejects its credentials
  reattach: wsProcedure.input(byId).mutation(({ ctx, input }) => reattachTask(ctx.ws, input.id)),
});
