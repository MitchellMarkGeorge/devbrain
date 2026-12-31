import { ExternalSourceId } from '@common/ids';
import type { Db } from '../shared/db';
import { externalLinks } from '@main/db/schema/integrations';
import { tasks as tasksTable } from '@main/db/schema/tasks';
import { and, eq, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm';
import { Auth } from '../integrations/auth';
import { TaskSource } from '../integrations/providers/provider';
import { LinkState, SourceType, TaskStatus } from '@common/types';
import { ExternalProject, ExternalTask } from '../integrations/types';
import { CLOSED_ISSUE_WINDOW_MS } from './constants';
import { withSource, type ProviderAccess, type ProviderCallOptions } from '../integrations';
import { PendingReconcile } from './syncer';
import {
  ReattachRefusal,
  ReattachResult,
  ReconcileItems,
  ReconcilePlan,
  SyncSkipReason,
} from './types';
import { keepsTask } from './presence';
import { applyReattach, applyReconcile, type SyncWrite } from './write/apply';
import { chunks } from '../shared/collections';
import { untilAborted } from '../shared/abort';

// What a tasks source's pages cannot see, and putting it right: the reconcile pass, and the reattach
// of detached tasks. Both ask the provider's TaskSource about specific tasks (resolveTasks,
// resolveProjects) and leave the writing to write/apply.ts.

// a detached root task and its detached descendants, by external id, to reattach together
export interface ReattachGroup {
  rootExternalId: string;
  descendantExternalIds: string[];
}

/**
 * The reads of one reconcile pass, which finds what the incremental pull cannot: tasks
 * reassigned away, deleted or restored from the trash, and projects edited, deleted or left out
 * of scope. A run calls it through TaskSyncer.reconcile (reconcileSource, run.ts), and applies the
 * writes it returns in its transaction.
 *
 * 1. Ask the provider for the ids of the open tasks assigned to the viewer now.
 * 2. Diff them against the watched links (planReconcile), and resolve the candidates and
 *    returning tasks, if any.
 * 3. Resolve the source's mirrored projects, on every pass. Incremental pulls see a project only
 *    inside a changed task, so this is what brings in a project edited or deleted while its
 *    tasks stayed the same. Most passes resolve no tasks, so this is their one request after the
 *    snapshot, and a source that mirrors no projects makes none.
 * 4. Return the writes: apply what was resolved, settle closed tasks past the window and run the
 *    project lifecycle, in one call (applyReconcile).
 *
 * Returns null, having written nothing, when the signal aborts between provider calls.
 */
export async function reconcileTasks(
  ws: SyncWrite,
  sourceId: ExternalSourceId,
  tasks: TaskSource,
  auth: Auth,
  signal?: AbortSignal,
): Promise<PendingReconcile | null> {
  // 1.
  const assigned = await tasks.listOpenAssignedTaskIds(auth, { signal });
  if (signal?.aborted) return null;

  // 2.
  const plan = planReconcile(ws.db, sourceId, assigned);
  const ids = [...plan.candidates, ...plan.returning];
  const resolved =
    ids.length > 0
      ? await tasks.resolveTasks(auth, ids, { signal })
      : { found: [], projects: [], gone: [], skipped: 0 };
  if (signal?.aborted) return null;

  // 3.
  const projects =
    plan.projectIds.length > 0
      ? await tasks.resolveProjects(auth, plan.projectIds, { signal })
      : { found: [], gone: [], skipped: 0 };
  if (signal?.aborted) return null;

  // the found tasks' projects, then the requested ones, each once
  const byId = new Map<string, ExternalProject>();
  [...resolved.projects, ...projects.found].forEach((project) =>
    byId.set(project.externalId, project),
  );
  const items: ReconcileItems = {
    tasks: resolved.found,
    projects: [...byId.values()],
    gone: resolved.gone,
    goneProjects: projects.gone,
  };

  // 4.
  return {
    skipped: resolved.skipped + projects.skipped,
    apply: (ws) => {
      const settleBefore = new Date(ws.now().getTime() - CLOSED_ISSUE_WINDOW_MS);
      return applyReconcile(ws, sourceId, items, { settleBefore });
    },
  };
}

/**
 * What a reconcile pass has to look up, given the ids of the open items assigned to the viewer
 * now. Reads only.
 *
 * - candidates: watched links (synced, not settled, task still open locally) missing from the
 *   snapshot, so reassigned, deleted or trashed since the last run, or closed in a way the
 *   incremental query has not seen yet
 * - returning: snapshot ids with no synced link: a `removed` link (e.g. restored from the trash,
 *   which leaves updatedAt alone) or none yet. A detached link is the user's own and is skipped
 * - projectIds: this source's synced projects, so one edited or deleted in the provider is
 *   noticed
 */
function planReconcile(db: Db, sourceId: ExternalSourceId, assignedIds: string[]): ReconcilePlan {
  const assigned = new Set(assignedIds);
  // served by idx_external_links_source_id_state, then the tasks primary key
  const watched = db
    .select({ externalId: externalLinks.externalId })
    .from(externalLinks)
    .innerJoin(tasksTable, eq(tasksTable.id, externalLinks.taskId))
    .where(
      and(
        eq(externalLinks.sourceId, sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
        isNull(externalLinks.settledAt),
        notInArray(tasksTable.status, CLOSED_STATUSES),
      ),
    )
    .all();
  const candidates = watched
    .map((link) => link.externalId)
    .filter((externalId) => !assigned.has(externalId));

  // the snapshot's links, by uq_external_links_source_external_id
  const known = new Map<string, LinkState>();
  for (const batch of chunks([...assigned], CHUNK_SIZE)) {
    const links = db
      .select({ externalId: externalLinks.externalId, state: externalLinks.state })
      .from(externalLinks)
      .where(and(eq(externalLinks.sourceId, sourceId), inArray(externalLinks.externalId, batch)))
      .all();
    links.forEach((link) => known.set(link.externalId, link.state));
  }
  const returning = [...assigned].filter((externalId) => {
    const state = known.get(externalId);
    return state === undefined || state === LinkState.REMOVED;
  });

  // served by idx_external_links_source_id_state
  const projectLinks = db
    .select({ externalId: externalLinks.externalId })
    .from(externalLinks)
    .where(
      and(
        eq(externalLinks.sourceId, sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
        isNotNull(externalLinks.projectId),
      ),
    )
    .all();

  return { candidates, returning, projectIds: projectLinks.map((link) => link.externalId) };
}

/**
 * Refreshes detached tasks from the provider and hands them back to sync: the part of reattachTask
 * (integrations/detach.ts) that talks to the provider. Not a run: no cursor moves, no outcome is
 * recorded on the source, and a run in flight is not waited for, as each write is its own
 * transaction. One root and its detached descendants; see reattachGroups.
 */
export async function reattachTasks(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  rootExternalId: string,
  descendantExternalIds: string[],
  options: ProviderCallOptions = {},
): Promise<ReattachResult> {
  const results = await reattachGroups(
    ws,
    sourceId,
    [{ rootExternalId, descendantExternalIds }],
    options,
  );
  return results.get(rootExternalId)!;
}

/**
 * reattachTasks for several roots of one source at once, from a single provider lookup:
 * reattachKept (integrations/detach.ts) hands back every task a disconnect kept this way.
 *
 * 1. Refuse every group, as a run would be skipped, when the source or its integration is off,
 *    the integration needs re-authentication, the provider asked to wait, or it has no tasks.
 * 2. Resolve every root and descendant in one resolveTasks call (the provider splits it into
 *    lookups of LOOKUP_BATCH_SIZE), through withSource. Any provider failure throws
 *    here, before anything is written. Rejected credentials (IntegrationAuthError) move the
 *    integration to needs_reauth first, as in a run.
 * 3. Per group, in the order given: refuse it when its root came back gone, unreadable, not
 *    assigned to the viewer, or hidden while open; otherwise hand its root and the descendants
 *    sync keeps (`keepsTask`) to sync through applyReattach, each group in its own
 *    transaction. Descendants gone, reassigned, hidden while open or unreadable stay detached. A root no longer detached by then (changed
 *    while the provider answered) is refused alone.
 *
 * An abort before the provider has answered rejects with the signal's reason, having written
 * nothing. From then on nothing awaits, so every group is written.
 *
 * Returns each group's result by its root's external id.
 */
export async function reattachGroups(
  ws: ProviderAccess,
  sourceId: ExternalSourceId,
  groups: ReattachGroup[],
  { signal }: ProviderCallOptions = {},
): Promise<Map<string, ReattachResult>> {
  const results = new Map<string, ReattachResult>();
  const refuseAll = (reason: SyncSkipReason) => {
    for (const group of groups) results.set(group.rootExternalId, { ok: false, reason });
    return results;
  };
  if (groups.length === 0) return results;

  // 1-2.
  const ids = groups.flatMap((group) => [group.rootExternalId, ...group.descendantExternalIds]);
  const lookup = await withSource(
    ws,
    sourceId,
    SourceType.TASKS,
    // raced with the signal, so a provider that ignores it doesn't hold up a close
    ({ source, auth }) => untilAborted(source.resolveTasks(auth, ids, { signal }), signal),
    { signal },
  );
  signal?.throwIfAborted();
  if (!lookup.ok) return refuseAll(lookup.reason);
  const resolved = lookup.value;
  const found = new Map(resolved.found.map((task) => [task.externalId, task]));
  const gone = new Set(resolved.gone);
  const projects = new Map(resolved.projects.map((project) => [project.externalId, project]));

  // 3.
  let reattached = 0;
  let leftDetachedCount = 0;
  for (const { rootExternalId, descendantExternalIds } of groups) {
    const refusal = rootRefusal(rootExternalId, found, gone);
    if (refusal) {
      results.set(rootExternalId, { ok: false, reason: refusal });
      continue;
    }

    const groupIds = [rootExternalId, ...descendantExternalIds];
    // what sync would keep (`keepsTask`): a descendant reassigned or hidden while open stays
    // detached, as it would be taken out
    const assigned = groupIds.flatMap((id) => {
      const task = found.get(id);
      return task && keepsTask(task) ? [task] : [];
    });
    const keptIds = new Set(assigned.map((task) => task.externalId));
    const leftDetached = groupIds.filter((id) => !keptIds.has(id));
    // the projects of this group's tasks, so each write files them as a page would
    const groupProjects = [
      ...new Set(assigned.flatMap((task) => task.projectExternalId ?? [])),
    ].flatMap((id) => projects.get(id) ?? []);
    const summary = applyReattach(
      ws,
      sourceId,
      rootExternalId,
      { tasks: assigned, projects: groupProjects },
      leftDetached,
    );
    if (!summary) {
      results.set(rootExternalId, { ok: false, reason: ReattachRefusal.CHANGED });
      continue;
    }
    reattached += summary.reattached.length;
    leftDetachedCount += leftDetached.length;
    results.set(rootExternalId, { ok: true, summary });
  }
  ws.logger.info(
    `Reattached ${reattached} task(s) on ${sourceId} from ${groups.length} root(s), ` +
      `${leftDetachedCount} left detached`,
  );
  return results;
}

// Why a root can't be reattached from the provider's answer, or null when it can: deleted or
// trashed, came back unreadable, no longer assigned to the viewer, or hidden while open (archived
// in Linear: its project was deleted)
function rootRefusal(
  rootExternalId: string,
  found: ReadonlyMap<string, ExternalTask>,
  gone: ReadonlySet<string>,
): ReattachRefusal | null {
  if (gone.has(rootExternalId)) return ReattachRefusal.GONE;
  const root = found.get(rootExternalId);
  if (!root) return ReattachRefusal.UNREADABLE;
  if (!root.assignedToViewer) return ReattachRefusal.UNASSIGNED;
  if (!keepsTask(root)) return ReattachRefusal.HIDDEN;
  return null;
}

// a closed task is not watched: its issue is out of the open-assignment snapshot by design
const CLOSED_STATUSES = [TaskStatus.COMPLETED, TaskStatus.CANCELLED];

// keeps an id list under SQLite's bound-parameter limit
const CHUNK_SIZE = 500;
