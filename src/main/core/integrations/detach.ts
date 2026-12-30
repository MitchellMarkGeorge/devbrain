import type { ExternalSourceId, IntegrationId, TaskId } from '@common/ids';
import {
  type KeptCopies,
  LinkState,
  type ReattachKeptResult,
  SyncEntityType,
  type Task,
} from '@common/types';
import { externalLinks, externalSources, integrations } from '@main/db/schema/integrations';
import { tasks } from '@main/db/schema/tasks';
import { and, asc, count, eq, inArray, isNotNull, isNull, type SQL, sql } from 'drizzle-orm';
import { indexMentions } from '../mentions';
import type { WorkspaceScope } from '../scope';
import type { Db } from '../shared/db';
import { DetachError, NotFoundError } from '../shared/errors';
import { assertRowNotTrashed } from '../shared/trash';
import { reattachGroups, type ReattachGroup, reattachTasks } from '../sync/reconcile';
import { ReattachRefusal, type ReattachSummary, SyncSkipReason } from '../sync/types';
import { subtreeOf } from '../tasks';
import type { ProviderAccess } from './gate';
import { withExternalRef } from './refs';
import { KEPT_BY_DISCONNECT } from './schema';

// Detach and reattach of external tasks. Detach turns a synced task and its subtree into local
// copies that remember where they came from; reattach hands them back to the provider and refreshes
// them from it.
//
// This file owns the rules about the task tree and the messages the user sees. Talking to the
// provider and writing the refreshed rows is sync's part (reattachGroups, core/sync/reconcile.ts).
//
// Whose task it is decides what its description mentions: a detached one is the user's own, so its
// links count, and a reattached one is the provider's again, so it mentions nothing. Both commands
// index the tasks they moved as they now are (indexMoved).

// what a command here that asks no provider works with
export type TaskLinkWrite = Pick<WorkspaceScope, 'db' | 'changes'>;

// a task's link, as detaching and reattaching read it
interface TaskLink {
  state: LinkState;
  sourceId: ExternalSourceId | null;
  externalId: string;
  externalKey: string | null;
}

// what each refusal from the reconciler tells the user, after "Task ENG-123 can't be reattached"
const REFUSALS: Record<SyncSkipReason | ReattachRefusal, string> = {
  [SyncSkipReason.SOURCE_DISABLED]: 'while its source is turned off',
  [SyncSkipReason.INTEGRATION_DISABLED]: 'while its integration is disabled',
  [SyncSkipReason.NEEDS_REAUTH]: 'until its integration is reconnected',
  [SyncSkipReason.RATE_LIMITED]: 'yet: the provider asked DevBrain to wait. Try again shortly',
  [SyncSkipReason.ALREADY_RUNNING]: 'yet. Try again shortly',
  [SyncSkipReason.INITIAL_SYNC_PENDING]: 'yet. Try again shortly',
  [SyncSkipReason.UNSUPPORTED]: 'because its provider has no tasks',
  [ReattachRefusal.GONE]: 'because it was deleted',
  [ReattachRefusal.HIDDEN]: 'because it was archived',
  [ReattachRefusal.UNASSIGNED]: 'because it is no longer assigned to you',
  [ReattachRefusal.UNREADABLE]: 'because its provider returned it unreadable',
  [ReattachRefusal.CHANGED]: 'because it changed while reattaching',
};

// refusals that a later try would meet again: the issue is deleted, archived, or someone else's
const FINAL_REFUSALS = new Set<SyncSkipReason | ReattachRefusal>([
  ReattachRefusal.GONE,
  ReattachRefusal.HIDDEN,
  ReattachRefusal.UNASSIGNED,
]);

/**
 * Makes a synced task, and every synced task below it at any depth, local again, in one
 * transaction. The rows are untouched, so the user keeps the provider's last values and can edit
 * them from here; sync skips detached links from then on.
 *
 * Throws NotFoundError for an unknown task, AlreadyArchivedError for one in the trash, and
 * DetachError for one with no link or one that is not synced.
 */
export function detachTask(ws: TaskLinkWrite, id: TaskId): Task {
  const taskIds = ws.db.transaction((tx) => {
    const link = activeTaskLink(tx, id);
    if (link.state !== LinkState.SYNCED) {
      throw new DetachError(id, `Task ${link.externalKey ?? id} is already detached`);
    }

    // a synced task has only synced children, so the whole subtree moves; removed ones are
    // archived and stay removed, so sync can still restore them
    const moved = tx
      .update(externalLinks)
      .set({ state: LinkState.DETACHED })
      .where(
        and(
          inArray(externalLinks.taskId, subtreeOf(id)),
          eq(externalLinks.state, LinkState.SYNCED),
        ),
      )
      .returning({ taskId: externalLinks.taskId })
      .all()
      .map((row) => row.taskId!);
    indexMoved({ ...ws, db: tx }, moved);
    return moved;
  });

  ws.changes.emit({
    area: 'taskLink',
    type: 'detached',
    taskId: id,
    taskIds,
    changed: [SyncEntityType.TASK],
  });
  return getTask(ws.db, id);
}

/**
 * Hands a detached task back to the provider and refreshes it, with its detached subtree.
 *
 * 1. The task must be detached, active, and have no local subtasks anywhere below it: a synced
 *    task never has local children, and sync archives a removed task on its own, which would
 *    leave such children live under an archived row.
 * 2. Its source must still exist; a disconnect nulls it.
 * 3. reattachTasks does the rest: it checks the source and integration, resolves
 *    the task and its detached descendants, and refreshes those still assigned. Provider-owned
 *    fields are overwritten; links, the task note and `favoritedAt` are kept. Descendants that
 *    are gone or reassigned stay detached and become top-level. When it refuses, the task stays
 *    detached.
 *
 * Throws NotFoundError for an unknown task, AlreadyArchivedError for one in the trash,
 * DetachError for every refusal, and IntegrationAuthError, having moved the integration to
 * needs_reauth, when the provider rejects the credentials. The task stays detached on any
 * failure. Closing the workspace meanwhile stops it, with a WorkspaceClosedError.
 */
export async function reattachTask(ws: ProviderAccess, id: TaskId): Promise<Task> {
  const { sourceId, key, group } = prepareReattach(ws.db, id);

  // 3. the provider's copy, written by sync
  const result = await ws.jobs.run('reattach', async (signal) => {
    const reattached = await reattachTasks(
      ws,
      sourceId,
      group.rootExternalId,
      group.descendantExternalIds,
      { signal },
    );
    if (!reattached.ok) return reattached;
    // still in the job: closing the workspace waits for that, and not for what follows it
    finishReattach(ws, id, reattached.summary);
    return { ok: true as const, task: getTask(ws.db, id) };
  });
  // a refusal is an answer, not a job that failed, so it is thrown out here
  if (!result.ok) {
    throw new DetachError(id, `Task ${key} can't be reattached ${REFUSALS[result.reason]}`);
  }
  return result.task;
}

/**
 * Steps 1 and 2 of reattachTask, which reads no provider: what to hand the reconciler for the
 * task, or the refusal. Throws NotFoundError for an archived or unknown task and DetachError for
 * every refusal, worded for the user.
 */
function prepareReattach(
  db: Db,
  id: TaskId,
): { sourceId: ExternalSourceId; key: string; group: ReattachGroup } {
  // 1. the task, and what sits below it
  const link = activeTaskLink(db, id);
  const key = link.externalKey ?? id;
  if (link.state !== LinkState.DETACHED) {
    throw new DetachError(id, `Task ${key} is not detached`);
  }
  const subtree = activeSubtree(db, id);
  const local = subtree.filter(
    (row) =>
      row.linkId === null || (row.state === LinkState.DETACHED && row.sourceId !== link.sourceId),
  );
  if (local.length > 0) {
    throw new DetachError(
      id,
      `Task ${key} has local subtasks. Promote them or move them to another task first`,
    );
  }

  // 2. a source to reattach to
  if (link.sourceId === null) {
    throw new DetachError(
      id,
      `Task ${key} can't be reattached because its integration was disconnected`,
    );
  }
  const descendants = subtree.filter(
    (row) =>
      row.taskId !== id && row.state === LinkState.DETACHED && row.sourceId === link.sourceId,
  );
  return {
    sourceId: link.sourceId,
    key,
    group: {
      rootExternalId: link.externalId,
      descendantExternalIds: descendants.map((row) => row.externalId!),
    },
  };
}

// what follows a root's reattach: its tasks are the provider's again, and the listeners hear of it
function finishReattach(
  ws: TaskLinkWrite,
  id: TaskId,
  { reattached, promoted, changed }: ReattachSummary,
): void {
  const taskIds = [...reattached, ...promoted];
  indexMoved(ws, taskIds);
  ws.changes.emit({
    area: 'taskLink',
    type: 'reattached',
    taskId: id,
    taskIds,
    changed: [...new Set([SyncEntityType.TASK, ...changed])],
  });
}

// indexes again what these tasks mention, their links having changed state (indexMentions leaves a
// synced task's text out). Search needs nothing: a detach changes no indexed field, and sync indexed
// what a reattach wrote
function indexMoved(ws: TaskLinkWrite, taskIds: TaskId[]): void {
  const moved = ws.db
    .select({ id: tasks.id, description: tasks.description })
    .from(tasks)
    .where(inArray(tasks.id, taskIds))
    .all();
  for (const task of moved) indexMentions(ws, task.id, task.description);
}

/**
 * How many of the integration's tasks are kept copies: detached by a disconnect of the same
 * account (KEPT_BY_DISCONNECT), matched back to this integration's tasks source by a sync since
 * it was connected again, and active. Tasks the user detached are not counted. A kept copy the
 * sync has not seen yet still has no source, so the count grows as the first sync runs.
 */
export function keptCopies(db: Db, integrationId: IntegrationId): KeptCopies {
  assertIntegration(db, integrationId);
  const row = db
    .select({ tasks: count() })
    .from(externalLinks)
    .innerJoin(tasks, eq(tasks.id, externalLinks.taskId))
    .where(keptCopiesOf(db, integrationId))
    .get();
  return { tasks: row?.tasks ?? 0 };
}

/**
 * Reattaches every kept copy of the integration (see keptCopies), overwriting what the user
 * changed in them since the disconnect: each one whose parent is not a kept copy too, which
 * takes its kept subtasks with it, as reattachTask would.
 *
 * 1. Check each root as reattachTask does (prepareReattach); one it refuses (holding local
 *    subtasks) goes to `failed` with the reason.
 * 2. Hand the rest to reattachGroups, one call per source (an integration has one
 *    tasks source): a single provider lookup for all of them, then a write per root.
 * 3. A root the reconciler refuses stays a local copy and goes to `failed`; each one reattached
 *    sends `reattached`. One refused for good, its issue gone or assigned to someone else, is no
 *    longer offered: its group's marker is cleared, as Keep Local would, and `kept_local` sent.
 *    One refused for a reason that passes (its source switched off, a rate limit) stays offered.
 *
 * A provider failure throws before anything is written, so nothing is half done. Rejected
 * credentials throw IntegrationAuthError, having moved the integration to needs_reauth. Closing the
 * workspace meanwhile stops it, with a WorkspaceClosedError.
 */
export async function reattachKept(
  ws: ProviderAccess,
  integrationId: IntegrationId,
): Promise<ReattachKeptResult> {
  const before = keptCopies(ws.db, integrationId).tasks;
  const rows = ws.db
    .select({ taskId: tasks.id, parentTaskId: tasks.parentTaskId })
    .from(externalLinks)
    .innerJoin(tasks, eq(tasks.id, externalLinks.taskId))
    .where(keptCopiesOf(ws.db, integrationId))
    .orderBy(asc(tasks.createdAt), asc(tasks.id))
    .all();
  const keptIds = new Set(rows.map((row) => row.taskId));
  const roots = rows.filter((row) => row.parentTaskId === null || !keptIds.has(row.parentTaskId));

  // 1.
  const failed: ReattachKeptResult['failed'] = [];
  const bySource = new Map<
    ExternalSourceId,
    { taskId: TaskId; key: string; group: ReattachGroup }[]
  >();
  for (const { taskId } of roots) {
    try {
      const { sourceId, key, group } = prepareReattach(ws.db, taskId);
      bySource.set(sourceId, [...(bySource.get(sourceId) ?? []), { taskId, key, group }]);
    } catch (error) {
      if (!(error instanceof DetachError || error instanceof NotFoundError)) throw error;
      failed.push({ taskId, message: error.message });
    }
  }

  return ws.jobs.run('reattach kept copies', async (signal) => {
    const refusedForGood = new Map<ExternalSourceId, string[]>();
    for (const [sourceId, sourceRoots] of bySource) {
      // 2.
      const results = await reattachGroups(
        ws,
        sourceId,
        sourceRoots.map((root) => root.group),
        { signal },
      );
      // 3.
      const settled: string[] = [];
      for (const { taskId, key, group } of sourceRoots) {
        const result = results.get(group.rootExternalId)!;
        if (result.ok) finishReattach(ws, taskId, result.summary);
        else {
          failed.push({
            taskId,
            message: `Task ${key} can't be reattached ${REFUSALS[result.reason]}`,
          });
          if (FINAL_REFUSALS.has(result.reason)) {
            settled.push(group.rootExternalId, ...group.descendantExternalIds);
          }
        }
      }
      if (settled.length > 0) refusedForGood.set(sourceId, settled);
    }
    const reattached = before - keptCopies(ws.db, integrationId).tasks;
    for (const [sourceId, externalIds] of refusedForGood) {
      stopOffering(
        ws,
        integrationId,
        and(eq(externalLinks.sourceId, sourceId), inArray(externalLinks.externalId, externalIds)),
      );
    }
    return { reattached, failed };
  });
}

/**
 * Keeps the integration's kept copies local: they stay detached, as the tasks the user detached
 * do, and are no longer offered for reattaching. Each can still be reattached on its own.
 */
export function keepKeptLocal(ws: TaskLinkWrite, integrationId: IntegrationId): void {
  assertIntegration(ws.db, integrationId);
  stopOffering(ws, integrationId);
}

// Clears the kept marker on the integration's kept links, only those `which` matches when given, so
// they are no longer offered; sends `kept_local` for the tasks whose marker it cleared
function stopOffering(ws: TaskLinkWrite, integrationId: IntegrationId, which?: SQL): void {
  const taskIds = ws.db
    .update(externalLinks)
    .set({
      metadata: sql`json_remove(${externalLinks.metadata}, ${`$.${KEPT_BY_DISCONNECT}`})`,
    })
    .where(and(keptCopiesOf(ws.db, integrationId), which))
    .returning({ taskId: externalLinks.taskId })
    .all()
    .map((row) => row.taskId!);
  if (taskIds.length === 0) return;
  ws.changes.emit({ area: 'taskLink', type: 'kept_local', integrationId, taskIds });
}

/**
 * the link of an active task; an unknown task is not found, one in the trash refused with
 * AlreadyArchivedError (it opens read-only), a local one refused with DetachError
 */
function activeTaskLink(db: Db, id: TaskId): TaskLink {
  const row = db
    .select({
      link: {
        state: externalLinks.state,
        sourceId: externalLinks.sourceId,
        externalId: externalLinks.externalId,
        externalKey: externalLinks.externalKey,
      },
      archivedAt: tasks.archivedAt,
    })
    .from(tasks)
    .leftJoin(externalLinks, eq(externalLinks.taskId, tasks.id))
    .where(eq(tasks.id, id))
    .get();
  if (!row) throw new NotFoundError(id);
  assertRowNotTrashed({ id, archivedAt: row.archivedAt });
  if (!row.link) throw new DetachError(id, `Task ${id} is a local task with no integration`);
  return row.link;
}

/**
 * The integration's kept task links: detached by a disconnect and matched back to one of its
 * sources. Archived tasks are left out where the query joins tasks.
 */
function keptCopiesOf(db: Db, integrationId: IntegrationId) {
  return and(
    inArray(
      externalLinks.sourceId,
      db
        .select({ id: externalSources.id })
        .from(externalSources)
        .where(eq(externalSources.integrationId, integrationId)),
    ),
    eq(externalLinks.state, LinkState.DETACHED),
    isNotNull(externalLinks.taskId),
    sql`json_extract(${externalLinks.metadata}, ${`$.${KEPT_BY_DISCONNECT}`}) = 1`,
    // keepKeptLocal updates links, so the active check is a subquery rather than a join
    inArray(
      externalLinks.taskId,
      db.select({ id: tasks.id }).from(tasks).where(isNull(tasks.archivedAt)),
    ),
  );
}

function assertIntegration(db: Db, id: IntegrationId): void {
  const row = db
    .select({ id: integrations.id })
    .from(integrations)
    .where(eq(integrations.id, id))
    .get();
  if (!row) throw new NotFoundError(id);
}

/**
 * The task and its active descendants at any depth, with their links. Archived rows are left
 * out, as archiving takes the whole subtree below them too.
 */
function activeSubtree(db: Db, id: TaskId) {
  return db
    .select({
      taskId: tasks.id,
      linkId: externalLinks.id,
      state: externalLinks.state,
      sourceId: externalLinks.sourceId,
      externalId: externalLinks.externalId,
    })
    .from(tasks)
    .leftJoin(externalLinks, eq(externalLinks.taskId, tasks.id))
    .where(and(inArray(tasks.id, subtreeOf(id)), isNull(tasks.archivedAt)))
    .all();
}

function getTask(db: Db, id: TaskId): Task {
  const row = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!row) throw new NotFoundError(id);
  return withExternalRef(db, row);
}
