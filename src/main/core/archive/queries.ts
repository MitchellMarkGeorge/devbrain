import type { NoteId, ProjectId, TaskId } from '@common/ids';
import type {
  ArchivableEntityType,
  ArchivableId,
  ArchivedEntity,
  ArchivePreview,
  Page,
  TrashSelection,
} from '@common/types';
import { notes } from '@main/db/schema/notes';
import { projects } from '@main/db/schema/projects';
import { tasks } from '@main/db/schema/tasks';
import { and, eq, inArray, isNotNull, isNull, or, SQL, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/sqlite-core';
import { getRefs } from '../integrations/refs';
import type { Db } from '../shared/db';
import { keyset, type PageOptions } from '../shared/pagination';
import { subtreeOfAll } from '../tasks';
import type { ArchiveFilterOptions } from './types';

// Reads of the trash, and of what a move to it would take along.

type ArchivableTable = typeof tasks | typeof projects | typeof notes;

// a row of the trash's union: the columns the three tables share, before each kind's own
type ArchivedRow = Pick<ArchivedEntity, 'title' | 'archivedAt'> & {
  id: ArchivableId;
  entityType: ArchivableEntityType;
};

export const ARCHIVABLE_TABLES: Record<ArchivableEntityType, ArchivableTable> = {
  tasks,
  projects,
  notes,
};

/**
 * Every archived task, project and note as one list, most recently archived
 * first — the query behind the archive view. Paginated with an opaque cursor
 * like the other list methods, and optionally narrowed to one entity type.
 *
 * Cascades are *not* collapsed: archiving a project also stamps its tasks and
 * their notes, and each of those rows shows up here in its own right. The
 * caller decides whether to group them back under the entity that triggered
 * the archive.
 */
export function listArchived(
  db: Db,
  filter: ArchiveFilterOptions = {},
  page: PageOptions = {},
): Page<ArchivedEntity> {
  // one pager per table: the cursor condition is pushed into each branch of
  // the union (so each can seek its own (archived_at, id) index) rather than
  // applied to the union as a whole. ids carry a per-entity prefix, so they
  // are unique across the three tables and still a valid tiebreaker.
  //
  // past the first page, sqlite plans the keyset OR as a multi-index OR, so
  // each branch sorts every archived row past the cursor rather than seeking
  // in index order. Measured at ~0.4ms per 1k archived rows per page, which
  // is accepted at archive sizes; revisit if archives grow into the 10ks+.
  const entityType = filter.entityType ?? 'all';

  if (entityType !== 'all') {
    // a single table needs no union, so it can order by its own columns
    const pager = archivedPager(entityType, page);
    const rows = archivedBranch(db, entityType, pager.after)
      .orderBy(...pager.orderBy)
      .limit(pager.fetchLimit)
      .all();
    return withDetails(db, pager.toPage(rows as ArchivedRow[]));
  }

  const pager = archivedPager('tasks', page);
  const branch = (type: ArchivableEntityType) =>
    archivedBranch(db, type, archivedPager(type, page).after);

  // a compound select resolves ORDER BY against the *result* column names of
  // its left-most branch, so these have to be the bare column names — a
  // table-qualified reference (and so pager.orderBy) is not valid here
  const rows = unionAll(branch('tasks'), branch('projects'), branch('notes'))
    .orderBy(sql`archived_at desc`, sql`id desc`)
    .limit(pager.fetchLimit)
    .all();

  // archivedAt is nullable on all three tables, but every branch filters on
  // IS NOT NULL, so no row here can carry a null
  return withDetails(db, pager.toPage(rows as ArchivedRow[]));
}

/**
 * What archiving `selection` (archiveTask/archiveTasks, archiveProject and archiveNote together)
 * would take along besides the rows chosen: each chosen task's subtree, each chosen project's
 * tasks, and the notes linked to any of those tasks or to a chosen project. Rows already in the
 * trash, and the rows chosen, are left out. Reads only; unknown ids add nothing.
 */
export function previewArchive(db: Db, selection: TrashSelection): ArchivePreview {
  const chosen = new Set<string>([
    ...selection.taskIds,
    ...selection.projectIds,
    ...selection.noteIds,
  ]);
  // one read, so the rows come from the same snapshot
  const plan = db.transaction((tx) => planArchive(tx, selection));
  return {
    tasks: plan.tasks.filter((task) => !chosen.has(task.id)),
    notes: plan.notes.filter((note) => !chosen.has(note.id)),
  };
}

// What an archive will stamp: the tasks and notes, by title, including the tasks chosen. The same
// shape as the preview, which is the plan without the rows chosen.
export type ArchivePlan = ArchivePreview;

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
  // A project's tasks go with their subtasks, as a task does: a subtask's project is its own, so
  // one may be in another project or none, and left behind it would stay live under a parent in
  // the trash, which could then never be deleted.
  const inProjects =
    projectIds.length === 0
      ? []
      : tx
          .select({ id: tasks.id })
          .from(tasks)
          .where(and(inArray(tasks.projectId, projectIds), isNull(tasks.archivedAt)))
          .all()
          .map((task) => task.id);
  const roots = [...taskIds, ...inProjects];
  if (roots.length === 0 && projectIds.length === 0) return { tasks: [], notes: [] };
  const cascadedTasks =
    roots.length === 0
      ? []
      : tx
          .select({ id: tasks.id, title: tasks.title, status: tasks.status })
          .from(tasks)
          .where(and(inArray(tasks.id, subtreeOfAll(roots)), isNull(tasks.archivedAt)))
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
 * The page's rows with what each kind draws: one query per kind on the page (a join to the
 * project for tasks and notes), and one batched lookup of the links per linked kind, so a page
 * costs the same few queries however many rows it has. Paging stays on the union's own columns,
 * so its keyset is untouched.
 *
 * A row's project is shown even when it is in the trash too: archiving a project takes its tasks
 * and notes along, and the pill says where they came from. Lists elsewhere leave archived
 * projects out (shared/summaries).
 */
function withDetails(db: Db, { items, nextCursor }: Page<ArchivedRow>): Page<ArchivedEntity> {
  const idsOf = <Id extends ArchivableId>(type: ArchivableEntityType) =>
    items.filter((row) => row.entityType === type).map((row) => row.id as Id);
  const taskIds = idsOf<TaskId>('tasks');
  const projectIds = idsOf<ProjectId>('projects');
  const noteIds = idsOf<NoteId>('notes');

  // left-joined, so null for a row with no project
  const project = { id: projects.id, title: projects.title, color: projects.color };

  const taskDetails = new Map(
    (taskIds.length === 0
      ? []
      : db
          .select({ id: tasks.id, status: tasks.status, project })
          .from(tasks)
          .leftJoin(projects, eq(tasks.projectId, projects.id))
          .where(inArray(tasks.id, taskIds))
          .all()
    ).map((row) => [row.id, { status: row.status, project: row.project }]),
  );
  const taskRefs = getRefs(db, taskIds);

  const projectDetails = new Map(
    (projectIds.length === 0
      ? []
      : db
          .select({ id: projects.id, status: projects.status, color: projects.color })
          .from(projects)
          .where(inArray(projects.id, projectIds))
          .all()
    ).map((row) => [row.id, row]),
  );
  const projectRefs = getRefs(db, projectIds);

  const noteDetails = new Map(
    (noteIds.length === 0
      ? []
      : db
          .select({ id: notes.id, preview: notes.preview, project })
          .from(notes)
          .leftJoin(projects, eq(notes.projectId, projects.id))
          .where(inArray(notes.id, noteIds))
          .all()
    ).map((row) => [row.id, { preview: row.preview, project: row.project }]),
  );

  // every id came from the page's own query, in the same synchronous call, so each has its row
  const entities = items.map((row): ArchivedEntity => {
    switch (row.entityType) {
      case 'tasks': {
        const id = row.id as TaskId;
        const details = taskDetails.get(id)!;
        return {
          ...row,
          id,
          entityType: 'tasks',
          ...details,
          external: taskRefs.get(id) ?? null,
        };
      }
      case 'projects': {
        const id = row.id as ProjectId;
        const { status, color } = projectDetails.get(id)!;
        const external = projectRefs.get(id) ?? null;
        return { ...row, id, entityType: 'projects', status, color, external };
      }
      case 'notes': {
        const id = row.id as NoteId;
        return { ...row, id, entityType: 'notes', ...noteDetails.get(id)! };
      }
    }
  });
  return { items: entities, nextCursor };
}

function archivedPager(type: ArchivableEntityType, page: PageOptions) {
  const table = ARCHIVABLE_TABLES[type];
  return keyset<ArchivedRow>(
    {
      sortKey: 'archivedAt',
      sortColumn: table.archivedAt,
      idColumn: table.id,
      direction: 'desc',
      sortValue: (row) => row.archivedAt,
      id: (row) => row.id,
    },
    page,
  );
}

/** the archived rows of one table, with the columns the three share */
function archivedBranch(db: Db, type: ArchivableEntityType, after: SQL | undefined) {
  const table = ARCHIVABLE_TABLES[type];
  return db
    .select({
      // widened to ArchivableId because the union carries all three id types,
      // and drizzle infers the compound row's shape from the first select
      id: sql<ArchivableId>`${table.id}`.as('id'),
      entityType: sql<ArchivableEntityType>`${type}`,
      title: table.title,
      archivedAt: table.archivedAt,
    })
    .from(table)
    .where(and(isNotNull(table.archivedAt), after))
    .$dynamic();
}
