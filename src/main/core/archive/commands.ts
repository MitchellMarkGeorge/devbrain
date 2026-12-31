import type { NoteId, ProjectId, TaskId } from '@common/ids';
import {
  type ArchivableEntityType,
  type ArchivableId,
  type EmptyTrashResult,
  LinkState,
  type Note,
  type Project,
  type RestoreResult,
  type Task,
  type TrashSelection,
} from '@common/types';
import { externalLinks } from '@main/db/schema/integrations';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNotNull, isNull, not, or, SQL, sql } from 'drizzle-orm';
import {
  assertEditable,
  hasLinkInState,
  withExternalRef,
  withExternalRefs,
} from '../integrations/refs';
import { removeMentionItems } from '../mentions';
import { type NoteFileRemoval, removeDeletedNoteFiles } from '../notes';
import type { WorkspaceScope } from '../scope';
import {
  indexNoteFiles,
  indexProjects,
  indexTasks,
  removeFromIndex,
  type SearchIndexing,
} from '../search';
import type { Db } from '../shared/db';
import { AlreadyArchivedError, NotArchivedError, NotFoundError } from '../shared/errors';
import { subtreeOf, subtreeOfAll } from '../tasks';
import { ARCHIVABLE_TABLES, type ArchivePlan, planArchive } from './queries';
import type { ArchiveChangedIds } from './types';

// Moving tasks, projects and notes to the trash, restoring them, and deleting from it for good
// (docs/deleting.md). Each writes the rows of all three kinds itself, as what one takes along
// crosses them, and keeps search and mentions in step in the same transaction: all of it commits,
// or none does. Only the note files wait for the commit, to be read (a restore) or removed (a
// delete). Each throws NotFoundError for an unknown id.

// what a move to the trash works with
export type ArchiveWrite = Pick<WorkspaceScope, 'db' | 'changes' | 'now'>;

// what a restore works with: it reads the notes it brings back into search from their files
export type RestoreWrite = Pick<WorkspaceScope, 'db' | 'changes'> & SearchIndexing;

// what deleting from the trash works with: it removes the deleted notes' files
export type TrashDelete = Pick<WorkspaceScope, 'db' | 'changes'> & NoteFileRemoval;

export function archiveTask(ws: ArchiveWrite, id: TaskId): Task {
  return ws.db.transaction((tx) => {
    const existing = tx.select().from(tasks).where(eq(tasks.id, id)).get();
    if (!existing) throw new NotFoundError(id);
    if (existing.archivedAt !== null) throw new AlreadyArchivedError(id);
    // a synced task is detached before it can be archived; restore is left open for sync
    assertEditable(tx, id);

    // the task, its whole subtree (a local task's subtasks, or the deeper subtree a detached
    // task carried over from Linear), and the notes linked to any of them
    const archived = applyArchivePlan(
      tx,
      planArchive(tx, { taskIds: [id], projectIds: [] }),
      ws.now(),
    );
    rowsArchived({ ...ws, db: tx }, { projectIds: [], ...archived.ids });
    const [task] = archived.tasks.filter((t) => t.id === id);
    return withExternalRef(tx, task);
  });
}

/**
 * Archives every task in `ids`, each with its subtree and linked notes as archiveTask does, in one
 * transaction: all are archived, or none is. Every id is checked first, and one refusal fails the
 * batch: NotFoundError for an unknown id, AlreadyArchivedError for one already in the trash, and
 * ExternalReadOnlyError for a synced task, which leaves only through sync (detach it first).
 * A task whose ancestor is also in `ids` goes with that ancestor's subtree. One `archived` change
 * is sent, with every row stamped. Returns the tasks of `ids` as archived, in that order; a
 * repeated id counts once.
 */
export function archiveTasks(ws: ArchiveWrite, ids: TaskId[]): Task[] {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return [];
  return ws.db.transaction((tx) => {
    const existing = new Map(
      tx
        .select({ id: tasks.id, archivedAt: tasks.archivedAt })
        .from(tasks)
        .where(inArray(tasks.id, uniqueIds))
        .all()
        .map((row) => [row.id, row]),
    );
    for (const id of uniqueIds) {
      const row = existing.get(id);
      if (!row) throw new NotFoundError(id);
      if (row.archivedAt !== null) throw new AlreadyArchivedError(id);
      assertEditable(tx, id);
    }

    const archived = applyArchivePlan(
      tx,
      planArchive(tx, { taskIds: uniqueIds, projectIds: [] }),
      ws.now(),
    );
    rowsArchived({ ...ws, db: tx }, { projectIds: [], ...archived.ids });
    const byId = new Map(archived.tasks.map((task) => [task.id, task]));
    return withExternalRefs(
      tx,
      uniqueIds.map((id) => byId.get(id)!),
    );
  });
}

/**
 * Restores the task and what went to the trash with it (`restoreTaskTrashedWith`): the part of
 * its subtree, and the task notes, stamped with its own `archivedAt`. A subtask trashed on its own
 * before, by the user or by sync (Linear archiving a sub-issue), stays in the trash. A restored
 * row its provider removed (its link `removed`) comes back detached (`detachRemovedLinks`).
 */
export function restoreTask(ws: RestoreWrite, id: TaskId): Task {
  return ws.db.transaction((tx) => {
    const existing = tx.select().from(tasks).where(eq(tasks.id, id)).get();
    if (!existing) throw new NotFoundError(id);
    if (existing.archivedAt === null) throw new NotArchivedError(id);

    const { taskIds: updatedTaskIds, noteIds } = restoreTaskTrashedWith(
      tx,
      id,
      existing.archivedAt,
    );
    detachRemovedLinks(tx, updatedTaskIds, []);

    rowsRestored(ws, tx, { taskIds: updatedTaskIds, projectIds: [], noteIds });
    const task = tx.select().from(tasks).where(eq(tasks.id, id)).get()!;
    return withExternalRef(tx, task);
  });
}

export function archiveProject(ws: ArchiveWrite, id: ProjectId): Project {
  return ws.db.transaction((tx) => {
    const existing = tx.select().from(projects).where(eq(projects.id, id)).get();
    if (!existing) throw new NotFoundError(id);
    if (existing.archivedAt !== null) throw new AlreadyArchivedError(id);
    // a synced project leaves only through sync
    assertEditable(tx, id);

    const now = ws.now();
    const project = tx
      .update(projects)
      .set({ archivedAt: now, ...unedited(projects) })
      .where(eq(projects.id, id))
      .returning()
      .get();
    // its tasks (and subtasks), and its notes and those linked to its tasks (task notes)
    const archived = applyArchivePlan(tx, planArchive(tx, { taskIds: [], projectIds: [id] }), now);
    rowsArchived({ ...ws, db: tx }, { projectIds: [id], ...archived.ids });
    return withExternalRef(tx, project);
  });
}

/**
 * Restores the project and what went to the trash with it (`restoreProjectTrashedWith`): its tasks,
 * their task notes and its notes, as archiveProject stamped them. A task or note of the project
 * trashed on its own before stays in the trash. A restored row its provider removed comes back
 * detached (`detachRemovedLinks`).
 */
export function restoreProject(ws: RestoreWrite, id: ProjectId): Project {
  return ws.db.transaction((tx) => {
    const existing = tx.select().from(projects).where(eq(projects.id, id)).get();
    if (!existing) throw new NotFoundError(id);
    if (existing.archivedAt === null) throw new NotArchivedError(id);

    // restore the project
    const project = tx
      .update(projects)
      .set({
        archivedAt: null,
        ...unedited(projects),
      })
      .where(eq(projects.id, id))
      .returning()
      .get();

    // what went to the trash with it, and nothing trashed on its own before
    const { taskIds: updatedTaskIds, noteIds } = restoreProjectTrashedWith(
      tx,
      id,
      existing.archivedAt,
    );
    detachRemovedLinks(tx, updatedTaskIds, [id]);

    rowsRestored(ws, tx, { taskIds: updatedTaskIds, projectIds: [id], noteIds });
    return withExternalRef(tx, project);
  });
}

export function archiveNote(ws: ArchiveWrite, id: NoteId): Note {
  return ws.db.transaction((tx) => {
    const existing = tx.select().from(notes).where(eq(notes.id, id)).get();
    if (!existing) throw new NotFoundError(id);
    if (existing.archivedAt !== null) throw new AlreadyArchivedError(id);

    const note = tx
      .update(notes)
      .set({ archivedAt: ws.now(), ...unedited(notes) })
      .where(eq(notes.id, id))
      .returning()
      .get();
    rowsArchived({ ...ws, db: tx }, { taskIds: [], projectIds: [], noteIds: [id] });
    return note;
  });
}

export function restoreNote(ws: RestoreWrite, id: NoteId): Note {
  return ws.db.transaction((tx) => {
    const existing = tx.select().from(notes).where(eq(notes.id, id)).get();
    if (!existing) throw new NotFoundError(id);
    if (existing.archivedAt === null) throw new NotArchivedError(id);

    const note = tx
      .update(notes)
      .set({ archivedAt: null, ...unedited(notes) })
      .where(eq(notes.id, id))
      .returning()
      .get();
    rowsRestored(ws, tx, { taskIds: [], projectIds: [], noteIds: [id] });
    return note;
  });
}

/**
 * Restores the rows chosen in Trash, each as its own restore does, in one transaction: all are
 * restored, or none is. Every id is checked first, and one refusal fails the batch:
 * NotFoundError for an unknown id, NotArchivedError for one not in the trash.
 *
 * Projects go first, each bringing back what went to the trash with it (restoreProject); then the
 * tasks chosen, each likewise (restoreTask); then the notes chosen. A
 * row an earlier step already brought back (a task of a project also chosen) is restored once,
 * not refused. One `restored` change is sent, with every row restored. A repeated id counts once.
 */
export function restoreMany(ws: RestoreWrite, selection: TrashSelection): RestoreResult {
  const taskIds = [...new Set(selection.taskIds)];
  const projectIds = [...new Set(selection.projectIds)];
  const noteIds = [...new Set(selection.noteIds)];
  if (taskIds.length + projectIds.length + noteIds.length === 0) {
    return { taskIds: [], projectIds: [], noteIds: [] };
  }
  return ws.db.transaction((tx) => {
    assertInTrash(tx, 'tasks', taskIds);
    assertInTrash(tx, 'projects', projectIds);
    assertInTrash(tx, 'notes', noteIds);

    // each project with what went to the trash with it, read by the time it was trashed
    const projectTaskIds: TaskId[] = [];
    const projectNoteIds: NoteId[] = [];
    if (projectIds.length > 0) {
      const trashed = tx
        .select({ id: projects.id, archivedAt: projects.archivedAt })
        .from(projects)
        .where(inArray(projects.id, projectIds))
        .all();
      tx.update(projects)
        .set({ archivedAt: null, ...unedited(projects) })
        .where(inArray(projects.id, projectIds))
        .run();
      for (const project of trashed) {
        const restored = restoreProjectTrashedWith(tx, project.id, project.archivedAt!);
        projectTaskIds.push(...restored.taskIds);
        projectNoteIds.push(...restored.noteIds);
      }
    }
    // each task chosen with what went to the trash with it, unless an earlier step (its project,
    // or a parent chosen too) already brought it back
    const subtreeTaskIds: TaskId[] = [];
    const subtreeNoteIds: NoteId[] = [];
    for (const taskId of taskIds) {
      const { archivedAt } = tx
        .select({ archivedAt: tasks.archivedAt })
        .from(tasks)
        .where(eq(tasks.id, taskId))
        .get()!;
      if (archivedAt === null) continue;
      const restored = restoreTaskTrashedWith(tx, taskId, archivedAt);
      subtreeTaskIds.push(...restored.taskIds);
      subtreeNoteIds.push(...restored.noteIds);
    }
    const restoredTaskIds = [...projectTaskIds, ...subtreeTaskIds];
    detachRemovedLinks(tx, restoredTaskIds, projectIds);

    // the notes chosen; the projects' and tasks' came back with them above
    const chosenNoteIds =
      noteIds.length === 0
        ? []
        : tx
            .update(notes)
            .set({ archivedAt: null, ...unedited(notes) })
            .where(and(inArray(notes.id, noteIds), isNotNull(notes.archivedAt)))
            .returning({ id: notes.id })
            .all()
            .map(({ id }) => id);

    const restoredNoteIds = [...new Set([...projectNoteIds, ...subtreeNoteIds, ...chosenNoteIds])];
    const restored = { taskIds: restoredTaskIds, projectIds, noteIds: restoredNoteIds };
    rowsRestored(ws, tx, restored);
    return restored;
  });
}

/**
 * Empties the trash: deletes every archived task, project and note for good, in one
 * transaction, which drops them from search and mentions too, and sends one `emptied` change.
 * Then it removes the deleted notes' files.
 *
 * What goes and what stays follows the one-item deletes (docs/deleting.md): foreign keys take a
 * task's subtasks and links along, and clear the project or link of the tasks and notes left.
 * An archived task with an active or synced task anywhere below it is kept (`keptTaskIds`), as
 * deleteTask (core/tasks) refuses it, a guard: sync makes a removed task's sub-issues that stay
 * top-level (sync's removeTasks), so it leaves none live under it. A synced project is
 * never archived; one would be kept too.
 *
 * The files go after the commit, each behind its note's queued content saves. One that can't
 * be removed is logged and listed in `filesNotRemoved`; the rest still go, and nothing is
 * undone, as with deleteNote.
 */
export async function emptyTrash(ws: TrashDelete): Promise<EmptyTrashResult> {
  return deleteFromTrash(ws);
}

/**
 * Deletes the rows chosen in Trash for good, as emptyTrash deletes the whole trash, in one
 * transaction: the same rules, steps, `emptied` change and response, limited to `selection`.
 * Every id is checked first, and one refusal fails the batch and deletes nothing: NotFoundError
 * for an unknown id, NotArchivedError for one not in the trash. A task takes its subtree along
 * (a subtask also chosen goes with it), and one with an active or synced task below it stays
 * (`keptTaskIds`). A repeated id counts once.
 */
export async function deleteMany(
  ws: TrashDelete,
  selection: TrashSelection,
): Promise<EmptyTrashResult> {
  const only = {
    taskIds: [...new Set(selection.taskIds)],
    projectIds: [...new Set(selection.projectIds)],
    noteIds: [...new Set(selection.noteIds)],
  };
  return deleteFromTrash(ws, only);
}

// What follows a move to the trash: its rows leave search, and its `archived` is sent. What they
// mention, and what mentions them, stays, left out of lists until they are restored.
function rowsArchived(ws: Pick<ArchiveWrite, 'db' | 'changes'>, ids: ArchiveChangedIds): void {
  removeFromIndex(ws.db, [...ids.taskIds, ...ids.projectIds, ...ids.noteIds]);
  ws.changes.emit({ area: 'archive', type: 'archived', ...ids });
}

// What follows a restore, in its transaction (`tx`): its rows come back into search, and its
// `restored` is sent.
function rowsRestored(ws: RestoreWrite, tx: Db, ids: ArchiveChangedIds): void {
  const { taskIds, projectIds, noteIds } = ids;
  // read in the restore's transaction, so the rows are the restored ones
  if (taskIds.length > 0) {
    indexTasks(tx, tx.select().from(tasks).where(inArray(tasks.id, taskIds)).all());
  }
  if (projectIds.length > 0) {
    indexProjects(tx, tx.select().from(projects).where(inArray(projects.id, projectIds)).all());
  }
  // a restore has no note content in hand, so notes are read from their files after it commits;
  // close waits for it as a job, which outlives `tx`, so it takes the connection. It ignores the
  // job's signal: a restored note left out here would stay out of search until its next save
  if (noteIds.length > 0) indexNoteFiles(ws, noteIds);
  ws.changes.emit({ area: 'archive', type: 'restored', ...ids });
}

// emptyTrash and deleteMany: the whole trash, or only the rows of `only`
async function deleteFromTrash(ws: TrashDelete, only?: TrashSelection): Promise<EmptyTrashResult> {
  const { keptTaskIds, ...deleted } = ws.db.transaction((tx) => {
    if (only) {
      assertInTrash(tx, 'tasks', only.taskIds);
      assertInTrash(tx, 'projects', only.projectIds);
      assertInTrash(tx, 'notes', only.noteIds);
    }
    // tasks first, so the later steps' unlinked rows are only tasks that are left
    const removedTasks = deleteArchivedTasks(tx, only?.taskIds);
    const removedProjects = deleteArchivedProjects(tx, only?.projectIds);
    const removedNotes = deleteArchivedNotes(tx, only?.noteIds);
    const change = {
      taskIds: removedTasks.ids,
      projectIds: removedProjects.ids,
      noteIds: removedNotes.ids,
      unlinkedTaskIds: [
        ...new Set([...removedProjects.unlinkedTaskIds, ...removedNotes.unlinkedTaskIds]),
      ],
      unlinkedNoteIds: [
        ...new Set([...removedTasks.unlinkedNoteIds, ...removedProjects.unlinkedNoteIds]),
      ],
    };
    if (change.taskIds.length + change.projectIds.length + change.noteIds.length > 0) {
      const deletedIds = [...change.taskIds, ...change.projectIds, ...change.noteIds];
      // archived rows are out of search already; dropping them again is a no-op kept for safety
      removeFromIndex(tx, deletedIds);
      removeMentionItems({ ...ws, db: tx }, deletedIds);
      ws.changes.emit({ area: 'archive', type: 'emptied', ...change });
    }
    const { taskIds, projectIds, noteIds } = change;
    return { taskIds, projectIds, noteIds, keptTaskIds: removedTasks.keptIds };
  });
  const filesNotRemoved = await removeDeletedNoteFiles(ws, deleted.noteIds);
  return { ...deleted, keptTaskIds, filesNotRemoved };
}

// The trash's tasks (or those of `only`): each archived task with nothing below it that must
// stay, and its subtree with it. Returns every task removed, the archived tasks kept, and the
// active notes that lose their task (archived ones go with the notes).
function deleteArchivedTasks(
  tx: Db,
  only?: TaskId[],
): {
  ids: TaskId[];
  keptIds: TaskId[];
  unlinkedNoteIds: NoteId[];
} {
  if (only?.length === 0) return { ids: [], keptIds: [], unlinkedNoteIds: [] };
  // Every task that must stay (active or synced), and every ancestor of one, since deleting a
  // task takes its subtree along
  const synced = hasLinkInState('task', tasks.id, LinkState.SYNCED);
  const mustStay = sql`(with recursive kept(id) as (select ${tasks.id} from ${tasks} where ${tasks.archivedAt} is null or ${synced} union select ${tasks.parentTaskId} from ${tasks} join kept on ${tasks.id} = kept.id where ${tasks.parentTaskId} is not null) select id from kept)`;
  const archived = tx
    .select({ id: tasks.id, kept: sql<number>`${tasks.id} in ${mustStay}` })
    .from(tasks)
    .where(and(isNotNull(tasks.archivedAt), only && inArray(tasks.id, only)))
    .all();
  const chosen = archived.filter((row) => !row.kept).map((row) => row.id);
  const keptIds = archived.filter((row) => row.kept).map((row) => row.id);
  if (chosen.length === 0) return { ids: [], keptIds, unlinkedNoteIds: [] };
  // with each its subtree, which is all archived and none synced, or the task would be kept (on
  // emptying the whole trash, that is every task already chosen)
  const ids = tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(inArray(tasks.id, subtreeOfAll(chosen)))
    .all()
    .map((row) => row.id);

  // read before the delete clears their link
  const unlinkedNoteIds = tx
    .select({ id: notes.id })
    .from(notes)
    .where(and(inArray(notes.linkedTaskId, ids), isNull(notes.archivedAt)))
    .all()
    .map((row) => row.id);
  tx.delete(tasks).where(inArray(tasks.id, ids)).run();
  return { ids, keptIds, unlinkedNoteIds };
}

// The trash's projects (or those of `only`): every archived one (a synced project is never
// archived; one would be kept). Returns them, and the tasks left and active notes that lose their
// project.
function deleteArchivedProjects(
  tx: Db,
  only?: ProjectId[],
): {
  ids: ProjectId[];
  unlinkedTaskIds: TaskId[];
  unlinkedNoteIds: NoteId[];
} {
  if (only?.length === 0) return { ids: [], unlinkedTaskIds: [], unlinkedNoteIds: [] };
  const ids = tx
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        isNotNull(projects.archivedAt),
        not(hasLinkInState('project', projects.id, LinkState.SYNCED)),
        only && inArray(projects.id, only),
      ),
    )
    .all()
    .map((row) => row.id);
  if (ids.length === 0) return { ids, unlinkedTaskIds: [], unlinkedNoteIds: [] };

  // read before the delete clears their project
  const unlinkedTaskIds = tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(inArray(tasks.projectId, ids))
    .all()
    .map((row) => row.id);
  const unlinkedNoteIds = tx
    .select({ id: notes.id })
    .from(notes)
    .where(and(inArray(notes.projectId, ids), isNull(notes.archivedAt)))
    .all()
    .map((row) => row.id);
  tx.delete(projects).where(inArray(projects.id, ids)).run();
  return { ids, unlinkedTaskIds, unlinkedNoteIds };
}

// The trash's notes (or those of `only`): every archived one; the files are removed after the
// commit. Returns them, and the tasks left that lose a note: made from one, or the task one was
// the task note of.
function deleteArchivedNotes(
  tx: Db,
  only?: NoteId[],
): { ids: NoteId[]; unlinkedTaskIds: TaskId[] } {
  if (only?.length === 0) return { ids: [], unlinkedTaskIds: [] };
  const archived = tx
    .select({ id: notes.id, linkedTaskId: notes.linkedTaskId })
    .from(notes)
    .where(and(isNotNull(notes.archivedAt), only && inArray(notes.id, only)))
    .all();
  const ids = archived.map((row) => row.id);
  if (ids.length === 0) return { ids, unlinkedTaskIds: [] };

  // read before the delete clears their link
  const madeFromThem = tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(inArray(tasks.linkedNoteId, ids))
    .all()
    .map((row) => row.id);
  // a deleted task's notes lost their link with it, so these are tasks that are left
  const theirTasks = archived.flatMap((row) => row.linkedTaskId ?? []);
  tx.delete(notes).where(inArray(notes.id, ids)).run();
  return { ids, unlinkedTaskIds: [...new Set([...madeFromThem, ...theirTasks])] };
}

/**
 * Throws unless every id in `ids` is a row of `table` in the trash: NotFoundError for an unknown
 * id, NotArchivedError for one that isn't archived. One query for them all.
 */
function assertInTrash(tx: Db, type: ArchivableEntityType, ids: ArchivableId[]): void {
  if (ids.length === 0) return;
  const table = ARCHIVABLE_TABLES[type];
  const archivedAt = new Map(
    tx
      .select({ id: sql<string>`${table.id}`, archivedAt: table.archivedAt })
      .from(table)
      .where(sql`${table.id} in (select value from json_each(${JSON.stringify(ids)}))`)
      .all()
      .map((row) => [row.id, row.archivedAt]),
  );
  for (const id of ids) {
    if (!archivedAt.has(id)) throw new NotFoundError(id);
    if (archivedAt.get(id) === null) throw new NotArchivedError(id);
  }
}

// A move to the trash, or back, is not an edit: `updatedAt` is set to what it was, or its $onUpdate
// would stamp it with now, and a note restored (an Undo of its trashing) would read "Edited just
// now" and jump to the top of its list. Favoriting and viewing a row leave it the same way.
function unedited(table: typeof tasks | typeof projects | typeof notes): { updatedAt: SQL } {
  return { updatedAt: sql`${table.updatedAt}` };
}

/**
 * Carries out a `planArchive` in the same transaction: stamps its tasks and notes with `now`.
 * Returns the tasks as archived, and the ids stamped, for the `archived` change.
 */
function applyArchivePlan(
  tx: Db,
  plan: ArchivePlan,
  now: Date,
): { tasks: Task[]; ids: Omit<ArchiveChangedIds, 'projectIds'> } {
  const taskIds = plan.tasks.map((task) => task.id);
  const noteIds = plan.notes.map((note) => note.id);
  const stamped =
    taskIds.length === 0
      ? []
      : tx
          .update(tasks)
          .set({ archivedAt: now, ...unedited(tasks) })
          .where(inArray(tasks.id, taskIds))
          .returning()
          .all();
  if (noteIds.length > 0) {
    tx.update(notes)
      .set({ archivedAt: now, ...unedited(notes) })
      .where(inArray(notes.id, noteIds))
      .run();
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
function restoreTaskTrashedWith(
  tx: Db,
  taskId: TaskId,
  trashedAt: Date,
): { taskIds: TaskId[]; noteIds: NoteId[] } {
  const taskIds = tx
    .update(tasks)
    .set({ archivedAt: null, ...unedited(tasks) })
    .where(and(inArray(tasks.id, subtreeOf(taskId)), eq(tasks.archivedAt, trashedAt)))
    .returning({ id: tasks.id })
    .all()
    .map(({ id }) => id);
  const noteIds =
    taskIds.length === 0
      ? []
      : tx
          .update(notes)
          .set({ archivedAt: null, ...unedited(notes) })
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
function restoreProjectTrashedWith(
  tx: Db,
  projectId: ProjectId,
  trashedAt: Date,
): { taskIds: TaskId[]; noteIds: NoteId[] } {
  // with the subtasks that went with them, whatever project those are in (planArchive)
  const inProject = tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.archivedAt, trashedAt)))
    .all()
    .map(({ id }) => id);
  const taskIds =
    inProject.length === 0
      ? []
      : tx
          .update(tasks)
          .set({ archivedAt: null, ...unedited(tasks) })
          .where(and(inArray(tasks.id, subtreeOfAll(inProject)), eq(tasks.archivedAt, trashedAt)))
          .returning({ id: tasks.id })
          .all()
          .map(({ id }) => id);
  const noteIds = tx
    .update(notes)
    .set({ archivedAt: null, ...unedited(notes) })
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
function detachRemovedLinks(tx: Db, taskIds: TaskId[], projectIds: ProjectId[]): void {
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
