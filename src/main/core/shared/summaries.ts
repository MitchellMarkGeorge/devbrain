import { NoteId, ProjectId, TaskId } from '@common/ids';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, inArray, isNull } from 'drizzle-orm';
import type { Db } from './db';
import { type NoteSummary, type ProjectSummary, type TaskSummary } from '@common/types';

// The lookups behind the summaries (@common/types/shared): the few fields a list row shows of
// another entity it points at, as a pill. Each lookup takes the ids of a
// whole page and makes one query, never one per row. Archived rows are left out, as every list
// leaves them out; events are never archived.

/** the distinct non-null ids in `values` */
export function uniqueIds<T>(values: (T | null)[]): T[] {
  return [...new Set(values.filter((value): value is T => value !== null))];
}

export function projectSummaries(db: Db, ids: ProjectId[]): Map<ProjectId, ProjectSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: projects.id, title: projects.title, color: projects.color })
    .from(projects)
    .where(and(inArray(projects.id, ids), isNull(projects.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

export function noteSummaries(db: Db, ids: NoteId[]): Map<NoteId, NoteSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: notes.id, title: notes.title })
    .from(notes)
    .where(and(inArray(notes.id, ids), isNull(notes.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

export function taskSummaries(db: Db, ids: TaskId[]): Map<TaskId, TaskSummary> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({ id: tasks.id, title: tasks.title, status: tasks.status })
    .from(tasks)
    .where(and(inArray(tasks.id, ids), isNull(tasks.archivedAt)))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}
