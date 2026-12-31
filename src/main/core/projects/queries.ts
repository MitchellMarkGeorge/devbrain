import type { ProjectId } from '@common/ids';
import {
  LinkState,
  type Page,
  type Project,
  type ProjectListItem,
  type ProjectStats,
  ProjectStatus,
} from '@common/types';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, desc, eq, exists, gt, inArray, isNull, lt, ne, not } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { hasLinkInState, withExternalRef, withExternalRefs } from '../integrations/refs';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';
import { keyset, type PageOptions } from '../shared/pagination';
import { taskFilter, withListDetails } from '../tasks';
import { projectAsMarkdown } from '../transfer/markdown-copy';
import { toExportedTasks } from '../transfer/task-format';
import { emptyStats, projectStatsOf, withProjectListDetails } from './details';
import type { ProjectFilterOptions, ProjectSortOptions } from './types';

// what a read of projects with their tasks works with: the time says which tasks are overdue
export type ProjectRead = Pick<WorkspaceScope, 'db' | 'now'>;

/**
 * The project with its provider ref. Throws NotFoundError for an unknown project, or one in the
 * trash unless `includeArchived` (Trash opens it read-only).
 */
export function getProject(
  db: Db,
  id: ProjectId,
  { includeArchived = false }: { includeArchived?: boolean } = {},
): Project {
  const row = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), includeArchived ? undefined : isNull(projects.archivedAt)))
    .get();
  if (!row) throw new NotFoundError(id);
  return withExternalRef(db, row);
}

// the active projects among `ids`, newest first
export function getProjectsByIds(db: Db, ids: ProjectId[]): Project[] {
  const rows = db
    .select()
    .from(projects)
    .where(and(inArray(projects.id, ids), isNull(projects.archivedAt)))
    .orderBy(desc(projects.createdAt))
    .all();
  return withExternalRefs(db, rows);
}

export function listProjects(
  ws: ProjectRead,
  filter: ProjectFilterOptions = {},
  sort: ProjectSortOptions = { sortBy: 'createdAt' },
  page: PageOptions = {},
): Page<ProjectListItem> {
  const { db } = ws;
  const now = ws.now();
  const clauses = [isNull(projects.archivedAt)];

  // apply easy filters
  if (filter.status) clauses.push(eq(projects.status, filter.status));
  if (filter.excludeCompleted) clauses.push(ne(projects.status, ProjectStatus.COMPLETED));
  if (filter.dueBefore != null) clauses.push(lt(projects.dueDate, filter.dueBefore));
  if (filter.dueAfter != null) clauses.push(gt(projects.dueDate, filter.dueAfter));
  if (filter.noDueDate) clauses.push(isNull(projects.dueDate));
  if (filter.withTasks !== undefined) {
    clauses.push(
      exists(
        db
          .select({ id: tasks.id })
          .from(tasks)
          .where(and(eq(tasks.projectId, projects.id), taskFilter(tasks, filter.withTasks, now))),
      ),
    );
  }
  // due dates are days as YYYY-MM-DD, which compare as text in date order
  if (filter.dueOn != null) clauses.push(eq(projects.dueDate, filter.dueOn));

  if (filter.origin !== undefined) {
    // only a synced link makes a project external; a detached one is the user's own again
    const isSynced = hasLinkInState('project', projects.id, LinkState.SYNCED);
    clauses.push(filter.origin === 'external' ? isSynced : not(isSynced));
  }

  let sortColumn: SQLiteColumn;
  switch (sort.sortBy) {
    case 'dueDate':
      sortColumn = projects.dueDate;
      break;
    case 'status':
      sortColumn = projects.status;
      break;
    case 'createdAt':
      sortColumn = projects.createdAt;
      break;
    case 'updatedAt':
      sortColumn = projects.updatedAt;
      break;
  }

  const pager = keyset<Project>(
    {
      sortKey: sort.sortBy,
      sortColumn,
      idColumn: projects.id,
      direction: sort.direction === 'asc' ? 'asc' : 'desc',
      sortValue: (row) => row[sortColumn.name as keyof Project],
      id: (row) => row.id,
      // undated rows sort last
      isSortValueNullable: sort.sortBy === 'dueDate',
    },
    page,
  );

  const rows = db
    .select()
    .from(projects)
    .where(and(...clauses, pager.after))
    .orderBy(...pager.orderBy)
    .limit(pager.fetchLimit)
    .all();

  // filled after the page is cut, so the lookups cover only the rows returned
  const result = pager.toPage(rows);
  return { ...result, items: withProjectListDetails(db, result.items, now) };
}

// The counts of the project's active tasks. Throws NotFoundError for an unknown or archived project.
export function getProjectStats(ws: ProjectRead, id: ProjectId): ProjectStats {
  getProject(ws.db, id);
  return projectStatsOf(ws.db, [id], ws.now()).get(id) ?? emptyStats();
}

/**
 * An active project as Markdown (Copy as Markdown): its title, properties and description, then
 * its active tasks as checklists grouped by status, oldest first, each subtask under its parent.
 * Throws NotFoundError for an unknown or archived project.
 */
export function projectToMarkdown(ws: ProjectRead, id: ProjectId): string {
  const project = getProject(ws.db, id);
  const rows = ws.db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, id), isNull(tasks.archivedAt)))
    .orderBy(tasks.createdAt, tasks.id)
    .all();
  return projectAsMarkdown(project, toExportedTasks(withListDetails(ws.db, rows, ws.now())));
}
