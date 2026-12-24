import { EventId, IntegrationId, ProjectId, TaskId } from '@common/ids';
import { calendars } from '@main/db/schema/calendars';
import { events } from '@main/db/schema/events';
import { externalLinks, externalSources } from '@main/db/schema/integrations';
import { notes } from '@main/db/schema/notes';
import { tasks } from '@main/db/schema/tasks';
import { projects } from '@main/db/schema/projects';
import { and, eq, exists, inArray, isNotNull, notExists, notInArray, or, sql } from 'drizzle-orm';
import { type DisconnectCounts, type EntityCounts, LinkState, SyncEntityType } from '@common/types';
import { KEPT_BY_DISCONNECT } from './schema';
import { isLinked } from '../events/refs';
import { jsonList, type Db } from '../shared/db';

// What a disconnect does to an integration's mirrored rows. IntegrationService.previewDisconnect
// and disconnect both go through planDisconnect, so what the dialog states is what happens.

export interface DisconnectedItems {
  taskIds: TaskId[];
  projectIds: ProjectId[];
  eventIds: EventId[];
}

export interface DisconnectPlan {
  integrationId: IntegrationId;
  deleted: DisconnectedItems;
  kept: DisconnectedItems;
}

const MIRRORED = [LinkState.SYNCED, LinkState.REMOVED];

// the integration's source ids, as a subquery; its links and calendars are found through them
function sourcesOf(tx: Db, integrationId: IntegrationId) {
  return tx
    .select({ id: externalSources.id })
    .from(externalSources)
    .where(eq(externalSources.integrationId, integrationId));
}

/**
 * Sorts the integration's mirrored items, synced or removed, into deleted and kept. With
 * `keepLocalCopies` everything is kept. Otherwise an item is kept when something of the user's
 * points at it, archived things included (they are the user's and may return):
 *
 * - a task with a task note, or with a note or event link of its own;
 * - an event a note or a task links to;
 * - a project with a note filed under it, or a task that outlives the disconnect: a local or
 *   detached task, or a mirrored task kept by the rule above.
 *
 * Everything else is deleted. Detached items are the user's already and are left out.
 */
export function planDisconnect(
  tx: Db,
  integrationId: IntegrationId,
  { keepLocalCopies }: { keepLocalCopies: boolean },
): DisconnectPlan {
  const plan: DisconnectPlan = {
    integrationId,
    deleted: { taskIds: [], projectIds: [], eventIds: [] },
    kept: { taskIds: [], projectIds: [], eventIds: [] },
  };
  const mirrored = and(
    inArray(externalLinks.sourceId, sourcesOf(tx, integrationId)),
    inArray(externalLinks.state, MIRRORED),
  );

  // tasks: a task note, or a link the user set on the task
  const taskRows = tx
    .select({
      id: tasks.id,
      keep: sql<boolean>`${or(
        isNotNull(tasks.linkedNoteId),
        isNotNull(tasks.linkedEventId),
        exists(tx.select({ id: notes.id }).from(notes).where(eq(notes.linkedTaskId, tasks.id))),
      )}`.mapWith(Boolean),
    })
    .from(externalLinks)
    .innerJoin(tasks, eq(tasks.id, externalLinks.taskId))
    .where(mirrored)
    .all();

  // events: a note or a task links to it, or for an override, to that occurrence (isLinked)
  const eventRows = tx
    .select({
      id: events.id,
      seriesId: events.seriesId,
      keep: sql<boolean>`${isLinked(tx)}`.mapWith(Boolean),
    })
    .from(externalLinks)
    .innerJoin(events, eq(events.id, externalLinks.eventId))
    .where(mirrored)
    .all();

  const projectRows = tx
    .select({
      id: projects.id,
      hasNotes: sql<boolean>`${exists(
        tx.select({ id: notes.id }).from(notes).where(eq(notes.projectId, projects.id)),
      )}`.mapWith(Boolean),
    })
    .from(externalLinks)
    .innerJoin(projects, eq(projects.id, externalLinks.projectId))
    .where(mirrored)
    .all();

  for (const row of taskRows) {
    (keepLocalCopies || row.keep ? plan.kept : plan.deleted).taskIds.push(row.id);
  }
  // A kept series keeps its changed occurrences: they are how it looks on those days, and without
  // the row a moved meeting is back at its original time. (A linked override keeps its series
  // through isLinked.)
  const keptSeries = new Set(eventRows.filter((row) => row.keep).map((row) => row.id));
  for (const row of eventRows) {
    const keep = row.keep || (row.seriesId !== null && keptSeries.has(row.seriesId));
    (keepLocalCopies || keep ? plan.kept : plan.deleted).eventIds.push(row.id);
  }

  // projects: decided after tasks, as a kept task keeps its project
  const deletedTasks = new Set(plan.deleted.taskIds);
  const holdingTasks = new Set<ProjectId>();
  if (!keepLocalCopies && projectRows.length > 0) {
    const inProjects = tx
      .select({ id: tasks.id, projectId: tasks.projectId })
      .from(tasks)
      .where(
        inArray(
          tasks.projectId,
          projectRows.map((row) => row.id),
        ),
      )
      .all();
    for (const task of inProjects) {
      if (!deletedTasks.has(task.id)) holdingTasks.add(task.projectId!);
    }
  }
  for (const row of projectRows) {
    const keep = keepLocalCopies || row.hasNotes || holdingTasks.has(row.id);
    (keep ? plan.kept : plan.deleted).projectIds.push(row.id);
  }
  return plan;
}

export function countPlan(plan: DisconnectPlan): DisconnectCounts {
  const count = (ids: DisconnectedItems): EntityCounts => ({
    tasks: ids.taskIds.length,
    projects: ids.projectIds.length,
    events: ids.eventIds.length,
  });
  return { deleted: count(plan.deleted), kept: count(plan.kept) };
}

/**
 * Carries out a plan, inside the caller's transaction, before the integration row is deleted.
 *
 * 1. Children of a deleted task that are kept become top-level, as deleting a task deletes its
 *    subtasks.
 * 2. Delete the deleted items; their links go with them.
 * 3. Detach every synced link left, marking the task links KEPT_BY_DISCONNECT so a later connect
 *    of the same account can offer to reattach them (DetachService.reattachKept). Removed ones
 *    stay removed: their rows are archived or hidden, and that connect can still restore them.
 * 4. Delete the integration's calendars left with no events, which hold nothing of the user's.
 *    Kept ones become local calendars when the cascade nulls their source.
 *
 * The search index is not touched here: IntegrationService emits the deleted ids in a
 * `disconnected` change once this commits, and the workspace drops them from search.
 *
 * Returns the entity types whose rows changed.
 */
export function applyDisconnect(tx: Db, plan: DisconnectPlan): SyncEntityType[] {
  const changed = new Set<SyncEntityType>();
  const sources = sourcesOf(tx, plan.integrationId);
  const { taskIds, projectIds, eventIds } = plan.deleted;

  // 1. a synced task only has synced children, but a kept one among them must not go too
  if (taskIds.length > 0) {
    tx.update(tasks)
      .set({ parentTaskId: null })
      .where(
        and(
          inArray(tasks.parentTaskId, jsonList(taskIds)),
          notInArray(tasks.id, jsonList(taskIds)),
        ),
      )
      .run();
  }

  // 2. a deleted project holds no task that is kept, so nothing of the user's loses its project
  if (taskIds.length > 0) {
    tx.delete(tasks)
      .where(inArray(tasks.id, jsonList(taskIds)))
      .run();
    changed.add(SyncEntityType.TASK);
  }
  if (projectIds.length > 0) {
    tx.delete(projects)
      .where(inArray(projects.id, jsonList(projectIds)))
      .run();
    changed.add(SyncEntityType.PROJECT);
  }
  if (eventIds.length > 0) {
    tx.delete(events)
      .where(inArray(events.id, jsonList(eventIds)))
      .run();
    changed.add(SyncEntityType.EVENT);
  }

  // 3.
  const detached = tx
    .update(externalLinks)
    .set({
      state: LinkState.DETACHED,
      metadata: sql`CASE WHEN ${externalLinks.taskId} IS NOT NULL
        THEN json_set(${externalLinks.metadata}, ${`$.${KEPT_BY_DISCONNECT}`}, json('true'))
        ELSE ${externalLinks.metadata} END`,
    })
    .where(and(inArray(externalLinks.sourceId, sources), eq(externalLinks.state, LinkState.SYNCED)))
    .returning({
      taskId: externalLinks.taskId,
      projectId: externalLinks.projectId,
      eventId: externalLinks.eventId,
    })
    .all();
  for (const link of detached) {
    changed.add(
      link.taskId
        ? SyncEntityType.TASK
        : link.projectId
          ? SyncEntityType.PROJECT
          : SyncEntityType.EVENT,
    );
  }

  // 4.
  const emptied = tx
    .delete(calendars)
    .where(
      and(
        inArray(calendars.sourceId, sources),
        notExists(
          tx.select({ id: events.id }).from(events).where(eq(events.calendarId, calendars.id)),
        ),
      ),
    )
    .run().changes;
  if (emptied > 0) changed.add(SyncEntityType.CALENDAR);
  return [...changed];
}
