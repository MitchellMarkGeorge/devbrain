import { ExternalLinkId, ProjectId, TaskId, generateId } from '@common/ids';
import { externalLinks } from '@main/db/schema/integrations';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, exists, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { LinkState, SyncEntityType, Task, TaskStatus } from '@common/types';
import { ExternalTask } from '../../integrations/types';
import { taskLinkMetadataSchema } from '../../integrations/schema';
import { hasLinkInState } from '../../integrations/refs';

import { Link, LinkSet, PageWrite, resynced, isNewer, entityId, CHUNK_SIZE } from './page-write';
import { chunks } from '../../shared/collections';
import { indexTasks, removeFromIndex } from '../../search';
import { syncedProjectIds } from './projects';

// What SyncWriter writes for a page's tasks: upserts by link state, removals, settling closed
// issues, and giving children their parents.

type TaskFields = ReturnType<typeof taskFields>;

/**
 * Upserts the page's tasks by the link-state table, after `upsertProjects`.
 *
 * 1. Look up the links of the page's tasks and of their parents, and the local ids of their
 *    projects, in one query each.
 * 2. Walk the tasks parents first, resolving each one's parent and project, then: no link →
 *    insert; detached → skip; synced and unchanged → touch only; otherwise → update and restore.
 *    A new task's id is made here, so a child later in the walk can point at it.
 * 3. Insert the new tasks, then their links, a statement each (per chunk), before the updates:
 *    an updated task may now point at a parent that is new in this page.
 * 4. Update the changed and restored tasks and their links, one row at a time.
 * 5. Re-parent children from earlier pages whose parent was inserted or restored here.
 * 6. Index everything inserted or updated in one batch.
 */
export function upsertTasks(write: PageWrite, items: ExternalTask[]): void {
  // 1. parents' links too, so a child can find a parent mirrored in an earlier page
  const links = write.findLinks([
    ...items.map((item) => item.externalId),
    ...items.flatMap((item) => item.parentExternalId ?? []),
  ]);
  const projectIds = syncedProjectIds(
    write,
    items.flatMap((item) => item.projectExternalId ?? []),
  );
  // external ids of the parents that became synced in this call, whose children in earlier
  // pages may be waiting
  const arrived = new Set<string>();
  const newTasks: (TaskFields & { id: TaskId; createdAt: Date })[] = [];
  const newLinks: Link[] = [];
  const changes: { taskId: TaskId; linkId: ExternalLinkId; fields: TaskFields; link: LinkSet }[] =
    [];

  // 2. parents first, so a parent in this page is already resolved when its children come up
  for (const item of parentsFirst(items)) {
    const link = links.get(item.externalId);
    // a parent that is not mirrored (or not synced) leaves the child top-level; its key and
    // title stay in the link metadata for display, and its id lets it adopt the child later
    const parent = item.parentExternalId ? links.get(item.parentExternalId) : undefined;
    const fields = taskFields(item, {
      parentTaskId: parent?.state === LinkState.SYNCED ? parent.taskId : null,
      projectId: item.projectExternalId ? (projectIds.get(item.projectExternalId) ?? null) : null,
    });
    const linkFields = {
      ...write.linkFields(item, item.key),
      metadata: taskLinkMetadataSchema.parse({
        statusLabel: item.statusLabel,
        priorityLabel: item.priorityLabel,
        parentExternalId: item.parentExternalId,
        parentKey: item.parentKey,
        parentTitle: item.parentTitle,
      }),
    };

    // 2a. never seen: a new task and link; it may be the parent children are waiting for
    if (!link) {
      const taskId = generateId('task');
      const newLink: Link = {
        ...linkFields,
        ...write.newLink(),
        id: generateId('externalLink'),
        taskId,
        projectId: null,
        eventId: null,
        removedAt: null,
        settledAt: null,
      };
      newTasks.push({ ...fields, id: taskId, createdAt: item.createdAt });
      newLinks.push(newLink);
      // later children in this page resolve their parent from the map
      links.set(item.externalId, newLink);
      arrived.add(item.externalId);
      continue;
    }

    const taskId = entityId(link, 'taskId');
    // 2b. detached: the user's own now, so sync leaves it alone
    if (link.state === LinkState.DETACHED) continue;
    // 2c. unchanged: the row is not written, so updatedAt stays put; lastSyncedAt moves in finish
    if (link.state === LinkState.SYNCED && !isNewer(item, link)) {
      write.touched.push(link.id);
      continue;
    }

    // 2d. remote changed, or a removed task came back: written in 4. A restored task can adopt
    // children too, and later children here see it as synced
    const linkSet = { ...linkFields, ...resynced() };
    changes.push({ taskId, linkId: link.id, fields, link: linkSet });
    if (link.state === LinkState.REMOVED) arrived.add(item.externalId);
    links.set(item.externalId, { ...link, ...linkSet });
  }

  // 3. a multi-row insert checks its foreign keys at the end, so a child may come in the same
  // statement as its parent
  const inserted: Task[] = [];
  for (const chunk of chunks(newTasks, CHUNK_SIZE)) {
    inserted.push(...write.tx.insert(tasks).values(chunk).returning().all());
  }
  for (const chunk of chunks(newLinks, CHUNK_SIZE))
    write.tx.insert(externalLinks).values(chunk).run();
  write.inserted += newTasks.length;

  // 4. provider-owned fields are written and the row unarchived (a synced row is never
  // archived); the link is marked synced again
  const updated: Task[] = [];
  for (const { taskId, linkId, fields, link } of changes) {
    const task = write.tx
      .update(tasks)
      .set({ ...fields, archivedAt: null })
      .where(eq(tasks.id, taskId))
      .returning()
      .get();
    write.tx.update(externalLinks).set(link).where(eq(externalLinks.id, linkId)).run();
    updated.push(task);
  }
  write.updated += changes.length;

  // 5. re-parenting only moves parentTaskId, so the adopted children need no re-index
  write.updated += adoptChildren(write, arrived);
  // 6. re-index what was written, and tell the renderer to refetch tasks
  const written = [...inserted, ...updated];
  indexTasks(write.tx, written);
  if (written.length > 0) write.changed.add(SyncEntityType.TASK);
}

/**
 * Takes the tasks behind these ids out of scope.
 *
 * 1. Find their synced task links; other ids (detached, already removed, never mirrored) are
 *    ignored.
 * 2. Archive the tasks and mark their links `removed`.
 * 3. Make their sub-issues that stay (still synced) top-level: a synced task sits under a synced
 *    parent or none, as upsertTasks writes it. A provider can remove a parent and keep its
 *    sub-issues (Linear's parent reassigned away, GitHub's parent deleted). Each child's link
 *    keeps the parent's id, so adoptChildren puts it back if the parent returns.
 * 4. Drop the tasks from search.
 */
export function removeTasks(write: PageWrite, externalIds: string[]): void {
  if (externalIds.length === 0) return;

  // 1. only synced links: a detached task is the user's own and never moves to removed
  const links = write.tx
    .select({ id: externalLinks.id, taskId: externalLinks.taskId })
    .from(externalLinks)
    .where(
      and(
        eq(externalLinks.sourceId, write.sourceId),
        inArray(externalLinks.externalId, externalIds),
        eq(externalLinks.state, LinkState.SYNCED),
        isNotNull(externalLinks.taskId),
      ),
    )
    .all();
  if (links.length === 0) return;

  // 2. archived, not deleted, so an issue that comes back keeps its notes and links. Linked notes
  // are left as they are: they are the user's, and the task may well return
  const taskIds = links.map((link) => link.taskId!);
  write.tx.update(tasks).set({ archivedAt: write.now }).where(inArray(tasks.id, taskIds)).run();
  write.tx
    .update(externalLinks)
    .set({ state: LinkState.REMOVED, removedAt: write.now })
    .where(
      inArray(
        externalLinks.id,
        links.map((link) => link.id),
      ),
    )
    .run();
  // 3. sub-issues removed in this call are archived above, so only those that stay move
  write.updated += write.tx
    .update(tasks)
    .set({ parentTaskId: null })
    .where(
      and(
        inArray(tasks.parentTaskId, taskIds),
        isNull(tasks.archivedAt),
        hasLinkInState('task', tasks.id, LinkState.SYNCED),
      ),
    )
    .run().changes;
  // 4. removed rows are no longer searchable; a restore re-indexes them
  removeFromIndex(write.tx, taskIds);
  write.removed += taskIds.length;
  write.changed.add(SyncEntityType.TASK);
}

/**
 * Marks synced task links closed before `before` as settled, so reconcile stops watching them.
 * A completed task closed at its completedAt. A cancelled one keeps no close time, so its
 * provider's updatedAt stands in: the issue changed when it was cancelled, so an issue unchanged
 * since `before` was cancelled before it too. A reopened issue comes back through the
 * incremental pull, whose update clears settledAt.
 */
export function settle(write: PageWrite, before: Date): void {
  // per link, one seek on the tasks primary key
  const closedBefore = write.tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.id, externalLinks.taskId),
        or(
          and(eq(tasks.status, TaskStatus.COMPLETED), lt(tasks.completedAt, before)),
          and(eq(tasks.status, TaskStatus.CANCELLED), lt(externalLinks.externalUpdatedAt, before)),
        ),
      ),
    );
  // links only: the task rows and their updatedAt are not written
  write.tx
    .update(externalLinks)
    .set({ settledAt: write.now })
    .where(
      and(
        eq(externalLinks.sourceId, write.sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
        isNull(externalLinks.settledAt),
        exists(closedBefore),
      ),
    )
    .run();
}

/**
 * Re-parents the synced children, applied in earlier pages, that recorded one of these parents
 * in their link metadata and were left top-level because it was not mirrored then. One
 * statement for all of them, joining each child to its parent's link, so the source's synced
 * links are read once a page, not once a new task. Returns how many moved.
 *
 * The parent is read from the metadata JSON, which no index covers. That read costs about 1.6
 * ms at 5,000 links and 6.5 ms at 20,000; past that, an indexed parent column would be worth
 * its migration.
 *
 * The statement, with `child` and `parent` both aliases of external_links:
 *
 *   UPDATE tasks SET parent_task_id = parent.task_id
 *   FROM external_links child
 *   JOIN external_links parent
 *     ON parent.source_id = child.source_id
 *    AND parent.external_id = json_extract(child.metadata, '$.parentExternalId')
 *   WHERE child.source_id = :source
 *     AND json_extract(child.metadata, '$.parentExternalId') IN (:arrived…)
 *     AND child.state = 'synced'
 *     AND child.task_id = tasks.id
 *     AND tasks.parent_task_id IS NULL
 *
 * Read it from the FROM: `child` is a waiting child's link, `parent` the link of the parent it
 * names, and the tasks row updated is the child's own. Each child is joined to its own parent,
 * so one statement serves every parent that arrived: `parentIds` only picks which children to
 * look at, and each one's parent task comes from the parent's link. sqlite reads this source's
 * synced links once, then finds each match's parent link and task row by a key (see
 * tests/db/sync-adoption-plans.test.ts).
 */
export function adoptChildren(write: PageWrite, parentIds: Set<string>): number {
  if (parentIds.size === 0) return 0;
  const child = alias(externalLinks, 'child');
  const parent = alias(externalLinks, 'parent');
  // the parent id the child's link recorded when it was written, null for a top-level task
  const parentOf = sql`json_extract(${child.metadata}, '$.parentExternalId')`;
  let adopted = 0;
  // one statement a page; more only for a call with over CHUNK_SIZE arrived parents
  for (const batch of chunks([...parentIds], CHUNK_SIZE)) {
    adopted += write.tx
      .update(tasks)
      .set({ parentTaskId: sql`${parent.taskId}` })
      .from(child)
      // the parent's link, by the external id the child recorded: unique per source
      .innerJoin(parent, and(eq(parent.sourceId, child.sourceId), eq(parent.externalId, parentOf)))
      .where(
        and(
          eq(child.sourceId, write.sourceId),
          // children of the parents that arrived in this call, and of no others
          inArray(parentOf, batch),
          // a detached child is the user's own, and a removed one is archived: neither moves
          eq(child.state, LinkState.SYNCED),
          // ties the updated row to its own link. Without it every tasks row pairs with every
          // matching child, and all top-level tasks, local ones included, get the parent
          eq(child.taskId, tasks.id),
          // only those still top-level; children already under the parent are not written again
          isNull(tasks.parentTaskId),
        ),
      )
      .run().changes;
  }
  return adopted;
}

// provider-owned task fields only; never linkedNoteId, linkedEventId or favoritedAt
function taskFields(
  item: ExternalTask,
  { parentTaskId, projectId }: { parentTaskId: TaskId | null; projectId: ProjectId | null },
) {
  const completed = item.status === TaskStatus.COMPLETED;
  return {
    title: item.title,
    description: item.description,
    status: item.status,
    priority: item.priority,
    startDate: item.startDate,
    dueDate: item.dueDate,
    parentTaskId,
    projectId,
    // the completed_at_consistency check: set exactly when completed, so a provider that omits
    // the time cannot fail the page
    completedAt: completed ? (item.completedAt ?? item.updatedAt) : null,
  };
}

/** the page reordered so every parent in it comes before its children, at any depth */
function parentsFirst(items: ExternalTask[]): ExternalTask[] {
  const byId = new Map(items.map((item) => [item.externalId, item]));
  const ordered: ExternalTask[] = [];
  const visited = new Set<string>();
  const visit = (item: ExternalTask) => {
    // marked before the parent is visited, so a cycle cannot recurse forever
    if (visited.has(item.externalId)) return;
    visited.add(item.externalId);
    const parent = item.parentExternalId ? byId.get(item.parentExternalId) : undefined;
    if (parent) visit(parent);
    ordered.push(item);
  };
  items.forEach(visit);
  return ordered;
}
