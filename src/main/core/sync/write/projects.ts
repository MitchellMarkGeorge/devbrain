import { ExternalLinkId, ProjectId } from '@common/ids';
import { externalLinks } from '@main/db/schema/integrations';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNotNull, isNull, notExists, sql, SQL } from 'drizzle-orm';
import { LinkState, Project, ProjectStatus, SyncEntityType } from '@common/types';
import { ExternalProject, ExternalTask } from '../../integrations/types';
import { projectLinkMetadataSchema } from '../../integrations/schema';
import { hasLinkInState } from '../../integrations/refs';

import { indexProjects, removeFromIndex } from '../../search';
import { PageWrite, resynced, isNewer, entityId } from './page-write';

// What SyncWriter writes for a page's projects: upserts by link state, and retiring a project that
// left the provider or holds no synced task any more.

/**
 * Upserts the page's projects by the link-state table. Runs before `upsertTasks`, so the tasks
 * in the same page can find their project.
 *
 * A project is mirrored for the tasks sync keeps (`tasks`, those being written alongside): one
 * that none of them is in is not brought in, nor back. A provider reports the project of every
 * task it lists, including tasks sync then takes out (hidden while open, reassigned): Linear's
 * archived issues of a deleted project still name it. Mirroring it then would only add an empty
 * project, or revive a removed or detached one, for the lifecycle to retire again. A project
 * already synced is still refreshed, whatever brought it.
 *
 * 1. Look up the existing links for every project in one query.
 * 2. Per project: no link → insert, if a kept task is in it; synced and unchanged → touch only;
 *    synced and changed → update; removed or detached → update and restore, if a kept task is in
 *    it. A project is only ever detached by sync, when it left scope still holding the user's
 *    tasks, so it is reattached the moment one of its tasks returns.
 * 3. Index everything inserted or updated in one batch.
 */
export function upsertProjects(
  write: PageWrite,
  items: ExternalProject[],
  tasks: readonly ExternalTask[],
): void {
  // the projects the kept tasks are in: the only ones brought in or back
  const projectsWithKeptTasks = new Set(
    tasks.map((task) => task.projectExternalId).filter((id) => id != null),
  );
  // 1. existing links, by external id
  const links = write.findLinks(items.map((item) => item.externalId));
  const written: Project[] = [];

  for (const item of items) {
    const link = links.get(item.externalId);
    if (!projectsWithKeptTasks.has(item.externalId) && link?.state !== LinkState.SYNCED) continue;
    // what both the insert and the update write to the link
    const linkFields = {
      ...write.linkFields(item, null),
      metadata: projectLinkMetadataSchema.parse({ statusLabel: item.statusLabel }),
    };

    // 2a. never seen: insert the project, then its link
    if (!link) {
      const project = write.tx
        .insert(projects)
        .values({ ...projectFields(item), createdAt: item.createdAt })
        .returning()
        .get();
      write.tx
        .insert(externalLinks)
        .values({ ...linkFields, ...write.newLink(), projectId: project.id })
        .run();
      write.inserted += 1;
      written.push(project);
      continue;
    }

    const projectId = entityId(link, 'projectId');
    // 2b. unchanged: the row is not written, so updatedAt stays put; lastSyncedAt moves in finish
    if (link.state === LinkState.SYNCED && !isNewer(item, link)) {
      write.touched.push(link.id);
      continue;
    }

    // 2c. remote changed, or a removed or detached project came back: write the provider-owned
    // fields and unarchive (a synced row is never archived), then mark the link synced again.
    // A detached project's local and detached tasks stay in it; its link is reused, so there is
    // no duplicate
    const project = write.tx
      .update(projects)
      .set({ ...projectFields(item), archivedAt: null })
      .where(eq(projects.id, projectId))
      .returning()
      .get();
    write.tx
      .update(externalLinks)
      .set({ ...linkFields, ...resynced() })
      .where(eq(externalLinks.id, link.id))
      .run();
    write.updated += 1;
    written.push(project);
  }

  // 3. re-index what was written, and tell the renderer to refetch projects
  indexProjects(write.tx, written);
  if (written.length > 0) write.changed.add(SyncEntityType.PROJECT);
}

/**
 * The project lifecycle, for projects the provider no longer has: deleted (trashed) or
 * permanently deleted, as a reconcile pass's lookup found them.
 *
 * 1. Find this source's synced projects among `goneExternalIds`. Usually none, and nothing else
 *    runs.
 * 2. Their synced tasks follow the provider, which no longer has the project, so they lose it.
 *    (Tasks that moved elsewhere were already moved by the upsert.)
 * 3. Retire each (`retire`).
 */
export function retireGoneProjects(write: PageWrite, goneExternalIds: string[]): void {
  if (goneExternalIds.length === 0) return;
  // 1.
  const gone = write.tx
    .select(retiringColumns)
    .from(externalLinks)
    .where(
      and(
        eq(externalLinks.sourceId, write.sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
        isNotNull(externalLinks.projectId),
        inArray(externalLinks.externalId, goneExternalIds),
      ),
    )
    .all();
  if (gone.length === 0) return;

  // 2. a synced task cannot live in a local or archived project; one statement for them all
  const moved = write.tx
    .update(tasks)
    .set({ projectId: null })
    .where(
      syncedTasksWhere(
        inArray(
          tasks.projectId,
          gone.map((link) => link.projectId!),
        ),
      ),
    )
    .run().changes;
  if (moved > 0) write.changed.add(SyncEntityType.TASK);
  // 3.
  retire(write, gone);
}

/**
 * The project lifecycle, for projects left with no synced tasks: all of them moved out, were
 * taken out (reassigned, deleted, archived while open), or lost the project, as Linear's issues
 * do when the project is deleted. Runs after the call's task changes, so "no synced tasks" is
 * read on the final state: at the end of a reconcile pass, and on the last page of a run's walk,
 * once every page is applied (never between pages, where a project can look empty while its
 * tasks move).
 *
 * 1. Find this source's synced projects with no live synced task in them, in one query. Usually
 *    none, and nothing else runs.
 * 2. Retire each (`retire`).
 */
export function retireEmptyProjects(write: PageWrite): void {
  // 1. served by idx_external_links_source_id_state, with one seek per project for its tasks
  const empty = write.tx
    .select(retiringColumns)
    .from(externalLinks)
    .where(
      and(
        eq(externalLinks.sourceId, write.sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
        isNotNull(externalLinks.projectId),
        notExists(
          write.tx
            .select({ id: tasks.id })
            .from(tasks)
            .where(syncedTasksWhere(eq(tasks.projectId, externalLinks.projectId))),
        ),
      ),
    )
    .all();
  // 2.
  if (empty.length > 0) retire(write, empty);
}

// what retiring a project reads of its link
const retiringColumns = {
  id: externalLinks.id,
  projectId: externalLinks.projectId,
};

/**
 * Retires synced projects that left scope, gone or empty: one still holding local or detached
 * tasks is detached, a normal local project where the user's own tasks keep their home. Any other
 * one is archived, not deleted, so notes filed under it keep their link, and its link is marked
 * `removed`.
 */
function retire(
  write: PageWrite,
  links: { id: ExternalLinkId; projectId: ProjectId | null }[],
): void {
  const archived: ProjectId[] = [];
  for (const link of links) {
    const projectId = link.projectId!;
    // live tasks that are not synced are local or detached; a removed task is archived
    const keeps = write.tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.projectId, projectId),
          isNull(tasks.archivedAt),
          sql`NOT ${hasLinkInState('task', tasks.id, LinkState.SYNCED)}`,
        ),
      )
      .limit(1)
      .get();
    if (keeps) {
      write.tx
        .update(externalLinks)
        .set({ state: LinkState.DETACHED })
        .where(eq(externalLinks.id, link.id))
        .run();
    } else {
      write.tx
        .update(projects)
        .set({ archivedAt: write.now })
        .where(eq(projects.id, projectId))
        .run();
      write.tx
        .update(externalLinks)
        .set({ state: LinkState.REMOVED, removedAt: write.now })
        .where(eq(externalLinks.id, link.id))
        .run();
      archived.push(projectId);
      write.removed += 1;
    }
    write.changed.add(SyncEntityType.PROJECT);
  }

  // archived projects are no longer searchable; a restore re-indexes them
  removeFromIndex(write.tx, archived);
}

/**
 * external id to local id for the synced projects among these. A detached project is local, and
 * a synced task cannot live in a local project, so a task whose project is not synced has none.
 */
export function syncedProjectIds(write: PageWrite, externalIds: string[]): Map<string, ProjectId> {
  const ids = new Map<string, ProjectId>();
  for (const link of write.findLinks(externalIds).values()) {
    if (link.state === LinkState.SYNCED && link.projectId) ids.set(link.externalId, link.projectId);
  }
  return ids;
}

// provider-owned project fields only; never favoritedAt
function projectFields(item: ExternalProject) {
  const completed = item.status === ProjectStatus.COMPLETED;
  return {
    title: item.title,
    description: item.description,
    status: item.status,
    startDate: item.startDate,
    dueDate: item.dueDate,
    color: item.color,
    completedAt: completed ? (item.completedAt ?? item.updatedAt) : null,
  };
}

// live synced tasks whose project meets `inProject` (an `eq` to an outer row's column, or an
// `inArray` of ids); a synced task is never archived, and saying so lets idx_tasks_project_id
// serve either
function syncedTasksWhere(inProject: SQL) {
  return and(
    inProject,
    isNull(tasks.archivedAt),
    hasLinkInState('task', tasks.id, LinkState.SYNCED),
  );
}
