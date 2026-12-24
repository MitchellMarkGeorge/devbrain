import { NoteId, ProjectId, TaskId } from '@common/ids';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { type ArchivePreview, type TrashSelection, LinkState, Task } from '@common/types';
import { externalLinks } from '@main/db/schema/integrations';
import { notes } from '@main/db/schema/notes';
import type { Db } from '../shared/db';
import { subtreeOf, subtreeOfAll } from '../tasks/subtree';
import { ArchiveChangedIds } from './types';

// What moving an item to the trash takes with it, and what restoring it brings back: the plan a
// preview shows and an archive applies, as functions for the service's transactions.

// What an archive will stamp: the tasks and notes, by title, including the tasks chosen. The same
// shape as the preview, which is the plan without the rows chosen.
type ArchivePlan = ArchivePreview;

/**
 * Plans archiving these tasks and projects, reading only: each task's subtree, each project's
 * tasks, and the notes linked to any of those tasks or to a project. Rows already in the trash are
 * left out (they keep when they were trashed). The one place that decides what an archive takes
 * along: archiveTask, archiveTasks and archiveProject apply the plan (applyArchivePlan), and
 * previewArchive lists it before the user confirms.
 */
export function planArchive(
  tx: Db,
  { taskIds, projectIds }: Pick<TrashSelection, 'taskIds' | 'projectIds'>,
): ArchivePlan {
  const taskConditions = [
    taskIds.length > 0 ? inArray(tasks.id, subtreeOfAll(taskIds)) : undefined,
    projectIds.length > 0 ? inArray(tasks.projectId, projectIds) : undefined,
  ].filter((condition) => condition !== undefined);
  if (taskConditions.length === 0) return { tasks: [], notes: [] };
  const cascadedTasks = tx
    .select({ id: tasks.id, title: tasks.title, status: tasks.status })
    .from(tasks)
    .where(and(or(...taskConditions), isNull(tasks.archivedAt)))
    .orderBy(tasks.title)
    .all();

  const taskIdsStamped = cascadedTasks.map((task) => task.id);
  const noteConditions = [
    taskIdsStamped.length > 0 ? inArray(notes.linkedTaskId, taskIdsStamped) : undefined,
    projectIds.length > 0 ? inArray(notes.projectId, projectIds) : undefined,
  ].filter((condition) => condition !== undefined);
  const cascadedNotes =
    noteConditions.length === 0
      ? []
      : tx
          .select({ id: notes.id, title: notes.title })
          .from(notes)
          .where(and(or(...noteConditions), isNull(notes.archivedAt)))
          .orderBy(notes.title)
          .all();
  return { tasks: cascadedTasks, notes: cascadedNotes };
}

/**
 * Carries out a `planArchive` in the same transaction: stamps its tasks and notes with `now`.
 * Returns the tasks as archived, and the ids stamped, for the `archived` change.
 */
export function applyArchivePlan(
  tx: Db,
  plan: ArchivePlan,
  now = new Date(),
): { tasks: Task[]; ids: Omit<ArchiveChangedIds, 'projectIds'> } {
  const taskIds = plan.tasks.map((task) => task.id);
  const noteIds = plan.notes.map((note) => note.id);
  const stamped =
    taskIds.length === 0
      ? []
      : tx
          .update(tasks)
          .set({ archivedAt: now })
          .where(inArray(tasks.id, taskIds))
          .returning()
          .all();
  if (noteIds.length > 0) {
    tx.update(notes).set({ archivedAt: now }).where(inArray(notes.id, noteIds)).run();
  }
  return { tasks: stamped, ids: { taskIds, noteIds } };
}

/**
 * Brings back what went to the trash with a task, which archiveTask stamped with the task's own
 * `archivedAt` (`trashedAt`): the task, the part of its subtree with that time, and the task notes
 * of those tasks with it too. A subtask or note trashed on its own before has another time, and
 * stays: one the user trashed, or a sub-issue sync moved to the trash in an earlier run. Returns
 * the ids restored.
 */
export function restoreTaskTrashedWith(
  tx: Db,
  taskId: TaskId,
  trashedAt: Date,
): { taskIds: TaskId[]; noteIds: NoteId[] } {
  const taskIds = tx
    .update(tasks)
    .set({ archivedAt: null })
    .where(and(inArray(tasks.id, subtreeOf(taskId)), eq(tasks.archivedAt, trashedAt)))
    .returning({ id: tasks.id })
    .all()
    .map(({ id }) => id);
  const noteIds =
    taskIds.length === 0
      ? []
      : tx
          .update(notes)
          .set({ archivedAt: null })
          .where(and(inArray(notes.linkedTaskId, taskIds), eq(notes.archivedAt, trashedAt)))
          .returning({ id: notes.id })
          .all()
          .map(({ id }) => id);
  return { taskIds, noteIds };
}

/**
 * Brings back what went to the trash with a project, which archiveProject stamped with the
 * project's own `archivedAt` (`trashedAt`): its tasks, its notes, and the task notes of those
 * tasks. A task or note of the project trashed on its own before (or a task sync moved to the
 * trash) has another time, and stays. Returns the ids restored.
 */
export function restoreProjectTrashedWith(
  tx: Db,
  projectId: ProjectId,
  trashedAt: Date,
): { taskIds: TaskId[]; noteIds: NoteId[] } {
  const taskIds = tx
    .update(tasks)
    .set({ archivedAt: null })
    .where(and(eq(tasks.projectId, projectId), eq(tasks.archivedAt, trashedAt)))
    .returning({ id: tasks.id })
    .all()
    .map(({ id }) => id);
  const noteIds = tx
    .update(notes)
    .set({ archivedAt: null })
    .where(
      and(
        eq(notes.archivedAt, trashedAt),
        taskIds.length > 0
          ? or(eq(notes.projectId, projectId), inArray(notes.linkedTaskId, taskIds))
          : eq(notes.projectId, projectId),
      ),
    )
    .returning({ id: notes.id })
    .all()
    .map(({ id }) => id);
  return { taskIds, noteIds };
}

/**
 * Restoring a row sync moved to the trash (its link `removed`: the item was deleted in the
 * provider, or left the synced scope) takes it back as the user's own copy: its link becomes
 * `detached`, as Detach leaves it. Sync then leaves it alone, so an item that comes back in the
 * provider no longer overwrites what the user changed since; Reattach hands it back. Synced and
 * detached links are left as they are. The renderer asks before a restore that does this.
 */
export function detachRemovedLinks(tx: Db, taskIds: TaskId[], projectIds: ProjectId[]): void {
  const rows = [
    taskIds.length > 0 ? inArray(externalLinks.taskId, taskIds) : undefined,
    projectIds.length > 0 ? inArray(externalLinks.projectId, projectIds) : undefined,
  ].filter((condition) => condition !== undefined);
  if (rows.length === 0) return;
  tx.update(externalLinks)
    .set({ state: LinkState.DETACHED, removedAt: null })
    .where(and(eq(externalLinks.state, LinkState.REMOVED), or(...rows)))
    .run();
}
