import { z } from 'zod';
import { hexColorSchema } from '@common/color';
import { dateStringSchema } from '@common/dates';
import {
  type Page,
  type Project,
  type ProjectDeleteResult,
  type ProjectListItem,
  type ProjectStats,
  ProjectStatus,
  settablePrioritySchema,
} from '@common/types';
import { wsProcedure } from '../procedures';
import { t } from '../trpc';
import { zId, zPageFields } from '../zod';
import { MAX_PAGE_LIMIT } from '@main/core/shared/pagination';
import { taskFilterSchema } from './tasks';

// The workspace's active projects; list returns each with its task counts (`stats`). A synced project is read-only: its writes fail with
// external_read_only.

const byId = z.object({ id: zId('project') });

const title = z.string().trim().min(1);
const status = z.enum(ProjectStatus);

export const projectsRouter = t.router({
  list: wsProcedure
    .input(
      z.object({
        filter: z
          .object({
            dueOn: dateStringSchema.optional(),
            dueBefore: dateStringSchema.optional(),
            dueAfter: dateStringSchema.optional(),
            noDueDate: z.boolean().optional(),
            status: status.optional(),
            excludeCompleted: z.boolean().optional(),
            origin: z.enum(['local', 'external']).optional(),
            // these projects only: a filter's chosen ones, to name them
            ids: z.array(zId('project')).max(MAX_PAGE_LIMIT).optional(),
            // the projects with a task matching this filter: the task view's project groups
            withTasks: taskFilterSchema.optional(),
          })
          .optional(),
        sort: z
          .object({
            sortBy: z.enum(['dueDate', 'createdAt', 'updatedAt', 'status']),
            direction: z.enum(['asc', 'desc']).optional(),
          })
          .optional(),
        ...zPageFields,
      }),
    )
    .query(
      ({ ctx, input: { filter, sort, ...page } }): Page<ProjectListItem> =>
        ctx.workspace.projects.listProjects(filter, sort, page),
    ),

  // a project, in the trash too (its `archivedAt` set): Trash opens it, and its page shows it
  // read-only until it is restored
  get: wsProcedure
    .input(byId)
    .query(
      ({ ctx, input }): Project =>
        ctx.workspace.projects.getById(input.id, { includeArchived: true }),
    ),

  create: wsProcedure
    .input(
      z.object({
        title,
        description: z.string().optional(),
        startDate: dateStringSchema.optional(),
        // left out or null: no due date
        dueDate: dateStringSchema.nullable().optional(),
        color: hexColorSchema.optional(),
        status: status.optional(),
        // the project's first tasks, created with it, all or none
        tasks: z
          .array(
            z.object({
              title,
              description: z.string().optional(),
              priority: settablePrioritySchema.optional(),
              dueDate: dateStringSchema.nullable().optional(),
            }),
          )
          .max(100)
          .optional(),
      }),
    )
    .mutation(({ ctx, input }): Project => ctx.workspace.projects.createProject(input)),

  // everything but the status, which goes through updateStatus so completedAt follows it. A field
  // left out is kept; null clears the description, dates and colour
  update: wsProcedure
    .input(
      byId.extend({
        title: title.optional(),
        description: z.string().nullable().optional(),
        startDate: dateStringSchema.nullable().optional(),
        dueDate: dateStringSchema.nullable().optional(),
        color: hexColorSchema.nullable().optional(),
      }),
    )
    .mutation(
      ({ ctx, input: { id, ...updates } }): Project =>
        ctx.workspace.projects.updateProject(id, updates),
    ),

  updateStatus: wsProcedure
    .input(byId.extend({ status }))
    .mutation(
      ({ ctx, input }): Project => ctx.workspace.projects.updateStatus(input.id, input.status),
    ),

  // Deletes an archived (trashed) project for good; an active one fails with not_archived (a synced
  // project is never archived). Its tasks and notes are the user's own work and are kept, only
  // without a project (`unfiledTaskIds`, `unfiledNoteIds`), and stay in the trash with it.
  // Deleting them too is a separate delete of each.
  delete: wsProcedure
    .input(byId)
    .mutation(
      ({ ctx, input }): ProjectDeleteResult => ctx.workspace.projects.deleteProject(input.id),
    ),

  // counts of the project's active tasks by status
  stats: wsProcedure
    .input(byId)
    .query(({ ctx, input }): ProjectStats => ctx.workspace.projects.getProjectStats(input.id)),

  // the project with its tasks grouped by status as Markdown, for the clipboard
  toMarkdown: wsProcedure
    .input(byId)
    .query(({ ctx, input }): string => ctx.workspace.projects.toMarkdown(input.id)),

  // the state wanted, not a toggle: a repeat changes nothing. A synced project can be favorited.
  setFavorite: wsProcedure
    .input(byId.extend({ favorite: z.boolean() }))
    .mutation(
      ({ ctx, input }): Project =>
        input.favorite
          ? ctx.workspace.favorites.favoriteProject(input.id)
          : ctx.workspace.favorites.unfavoriteProject(input.id),
    ),
});
