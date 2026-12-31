import type { ProjectId } from '@common/ids';
import { type Project, type ProjectDeleteResult, ProjectStatus } from '@common/types';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { eq, SQL, sql } from 'drizzle-orm';
import { assertEditable, assertNotSynced, withExternalRef } from '../integrations/refs';
import { indexMentions, removeMentionItems } from '../mentions';
import type { WorkspaceScope } from '../scope';
import { indexProject, removeFromIndex } from '../search';
import { NotArchivedError, NotFoundError } from '../shared/errors';
import { assertNotTrashed } from '../shared/trash';
import { createTaskTrees, type SubtaskWrite } from '../tasks';
import type { CreateProjectOptions, UpdateProjectOptions } from './types';

// The user's writes of projects; sync's are in core/sync/write, and a task becomes one in
// convertTaskToProject (core/tasks). Each checks what it is given, then writes the row, its search
// entry and what its description mentions in one transaction: all of it commits, or none does.
// Given a scope whose `db` is a transaction, it runs inside it.
//
// A project in the trash opens read-only, so writing one throws AlreadyArchivedError
// (docs/deleting.md, "Writes to items in the trash"). A synced project's fields are its provider's:
// a write of them throws ExternalReadOnlyError. Each throws NotFoundError for an unknown id.

// what a project command works with
export type ProjectWrite = Pick<WorkspaceScope, 'db' | 'changes' | 'now'>;

// the columns an update sets; completedAt may be worked out from the row's own
type ProjectUpdate = UpdateProjectOptions & { completedAt?: SQL | null };

/**
 * Creates a project, and its first tasks (`options.tasks`, in that order) with it in one
 * transaction: both are created, or neither. The project's `created` is sent once its row is
 * written, then each task's. It takes what creating the tasks takes.
 */
export function createProject(ws: SubtaskWrite, options: CreateProjectOptions): Project {
  return ws.db.transaction((tx) => {
    const inTx = { ...ws, db: tx };
    const row = tx
      .insert(projects)
      .values({
        title: options.title,
        description: options.description ?? null,
        startDate: options.startDate ?? null,
        dueDate: options.dueDate ?? null,
        color: options.color ?? null,
        status: options.status ?? ProjectStatus.NOT_STARTED,
        completedAt: options.status === ProjectStatus.COMPLETED ? ws.now() : null,
      })
      .returning()
      .get();
    // a new project is local, so it has no link
    const project = { ...row, external: null };
    indexWritten(inTx, project);
    ws.changes.emit({ area: 'project', type: 'created', project });
    const trees = (options.tasks ?? []).map((task) => ({ ...task, projectId: project.id }));
    if (trees.length > 0) createTaskTrees(inTx, trees);
    return project;
  });
}

export function updateProject(
  ws: ProjectWrite,
  id: ProjectId,
  updates: UpdateProjectOptions,
): Project {
  assertNotTrashed(ws.db, id);
  assertEditable(ws.db, id);
  return writeProject(ws, id, updates);
}

export function updateProjectStatus(
  ws: ProjectWrite,
  id: ProjectId,
  newStatus: ProjectStatus,
): Project {
  assertNotTrashed(ws.db, id);
  assertEditable(ws.db, id);
  return writeProject(ws, id, {
    // if a project is now complete, set a new completedAt timestamp (one already complete
    // keeps the time it was completed)
    // if not, set it to null (this also applies to projects that were once completed and have their status changed)
    completedAt:
      newStatus === ProjectStatus.COMPLETED
        ? sql`coalesce(${projects.completedAt}, ${ws.now().getTime()})`
        : null,
    status: newStatus,
  });
}

/**
 * Deletes an archived project for good (the UI calls archived items "in the trash"; deleting is
 * only offered there). An active one throws NotArchivedError. Its tasks and notes are the user's
 * and are kept: the foreign keys' `set null` takes the project off them, and they stay as they
 * were otherwise (archived with it, in the trash, where each can be restored on its own). Its
 * external link cascades; favorites and recents are columns of the row and go with it.
 *
 * A synced project belongs to its provider and is never archived, so it is refused
 * (ExternalReadOnlyError is checked too, as archive does). A detached or removed one is the
 * user's own and can be deleted, with nothing recorded for sync: if Linear sends the project
 * again, it comes back as a new project. A project that is not synced holds no synced tasks
 * (sync moves them out before detaching it), so no provider-owned field is written.
 *
 * Throws NotFoundError for an unknown id, and NotArchivedError for one not in the trash.
 */
export function deleteProject(ws: ProjectWrite, id: ProjectId): ProjectDeleteResult {
  return ws.db.transaction((tx) => {
    const existing = tx
      .select({ archivedAt: projects.archivedAt })
      .from(projects)
      .where(eq(projects.id, id))
      .get();
    if (!existing) throw new NotFoundError(id);
    if (existing.archivedAt === null) throw new NotArchivedError(id);
    // a synced project is never archived; checked anyway, as archive does
    assertNotSynced(tx, id);

    // read before the delete clears their project; served by the full project_id indexes
    const unfiledTaskIds = tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.projectId, id))
      .all()
      .map((row) => row.id);
    const unfiledNoteIds = tx
      .select({ id: notes.id })
      .from(notes)
      .where(eq(notes.projectId, id))
      .all()
      .map((row) => row.id);

    tx.delete(projects).where(eq(projects.id, id)).run();
    removeFromIndex(tx, [id]);
    removeMentionItems({ ...ws, db: tx }, [id]);

    const result: ProjectDeleteResult = { projectId: id, unfiledTaskIds, unfiledNoteIds };
    ws.changes.emit({ area: 'project', type: 'deleted', ...result });
    return result;
  });
}

// Updates one project's row, and returns it as every read does, with `external`, after sending its
// `updated`. Throws NotFoundError when there is no row to update.
function writeProject(ws: ProjectWrite, id: ProjectId, values: ProjectUpdate): Project {
  return ws.db.transaction((tx) => {
    const row = tx.update(projects).set(values).where(eq(projects.id, id)).returning().get();
    if (!row) throw new NotFoundError(id);
    const project = withExternalRef(tx, row);
    indexWritten({ ...ws, db: tx }, project);
    ws.changes.emit({ area: 'project', type: 'updated', project });
    return project;
  });
}

// Search and mentions follow a written project's text. A project in the trash stays out of search;
// restoring it brings it back. Text that did not change is indexed as it was, and announces no
// mention.
function indexWritten(ws: ProjectWrite, project: Project): void {
  if (project.archivedAt === null) indexProject(ws.db, project);
  indexMentions(ws, project.id, project.description);
}
