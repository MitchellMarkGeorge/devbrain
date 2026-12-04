import { TaskId, generateId, ProjectId, EventId, NoteId } from '@common/ids';
import { AnySQLiteColumn, index, sqliteTable, text, check, integer } from 'drizzle-orm/sqlite-core';
import { TaskPriority, TaskStatus } from '@common/types';
import { timesamps, date, day, completedAt, archivedAt } from './utils';
import { projects } from './projects';
import { events } from './events';
import { notes } from './notes';
import { and, isNotNull, isNull, sql } from 'drizzle-orm';

// CONFIRM FILE NAMING CONVENTIONS

export const tasks = sqliteTable(
  'tasks',
  {
    id: text()
      .primaryKey()
      .$type<TaskId>()
      .$default(() => generateId('task')),
    title: text().notNull(),
    description: text(),
    priority: integer().notNull().$type<TaskPriority>().default(TaskPriority.LOW), // SQL defualt
    status: integer().notNull().$type<TaskStatus>().default(TaskStatus.NOT_STARTED),
    // days as YYYY-MM-DD (schema/utils.ts's day), not instants: the same day in any zone
    startDate: day(),
    dueDate: day(),
    parentTaskId: text()
      .$type<TaskId>()
      .references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    projectId: text()
      .$type<ProjectId>()
      .references(() => projects.id, { onDelete: 'set null' }),
    // these refer to either the event or note that created/is linked with this task
    linkedEventId: text()
      .$type<EventId>()
      .references((): AnySQLiteColumn => events.id, { onDelete: 'set null' }),
    // with linkedEventId, the instance the task is for (an EventRef, see core/events/refs.ts): its
    // original start, in a series (linkedEventId) or of a one-off. Set exactly when linkedEventId is
    // its original start as an InstanceStart in two columns, exactly one set with linkedEventId: the
    // day of an all-day event's instance, or the instant of a timed one's (refOf, columnsOf)
    linkedEventOriginalStartInstant: date('linked_event_original_start'),
    linkedEventOriginalStartDate: day(),
    linkedNoteId: text()
      .$type<NoteId>()
      .references((): AnySQLiteColumn => notes.id, { onDelete: 'set null' }),
    pullRequestUrl: text(), // should be more generic to allow things like issue/tickets links
    ...timesamps,
    ...completedAt,
    ...archivedAt,
  },
  (table) => [
    // subtreeOf walks parent_task_id over archived rows too (restore needs them), which the
    // partial idx_tasks_parent_created_at_id below cannot serve, so it gets a full index of its
    // own; without it every step of the walk scans the whole table
    index('idx_tasks_parent_task_id').on(table.parentTaskId),
    index('idx_tasks_project_id').on(table.projectId).where(isNull(table.archivedAt)),
    index('idx_tasks_linked_note_id').on(table.linkedNoteId).where(isNull(table.archivedAt)),
    index('idx_tasks_linked_event_id').on(table.linkedEventId).where(isNull(table.archivedAt)),
    // Full indexes beside the partial ones above, for lookups that include archived rows: what a
    // disconnect keeps (an archived task still keeps its event and project), and the foreign keys
    // that null these columns when an event or project is deleted. Without them each deleted event
    // or project scans the whole table
    index('idx_tasks_project_id_all').on(table.projectId),
    index('idx_tasks_linked_event_id_all').on(table.linkedEventId),
    // an instance's tasks (tasks.list by an EventRef)
    index('idx_tasks_linked_event_ref').on(
      table.linkedEventId,
      table.linkedEventOriginalStartInstant,
    ),
    index('idx_tasks_linked_event_day').on(table.linkedEventId, table.linkedEventOriginalStartDate),
    // having status here first filters out by status first, then followed by due date
    index('idx_tasks_status_due_date')
      .on(table.status, table.dueDate)
      .where(isNull(table.archivedAt)),

    // keyset pagination in TaskService.listTasks: (sort column, id), either direction
    // (sqlite can scan an index backwards). `where` must match the query's archived filter.
    index('idx_tasks_due_date_id').on(table.dueDate, table.id).where(isNull(table.archivedAt)),
    // the due-date sort puts undated rows last (keyset's `isSortValueNullable`): descending order
    // gets that from the index above, ascending order leads with `(due_date IS NULL)` and is served
    // by this one. drizzle-kit wraps the expression in backticks, which sqlite reads as a column
    // name, so the generated CREATE INDEX was fixed by hand (0016). It gets a plain CREATE INDEX
    // right, but not the one a table rebuild emits, so a change that rebuilds tasks drops this
    // index first and adds it back after, each from its own schema (0030 and 0032; 0042 and 0043
    // drop and add it around the change of due_date to a day; 0044 and 0047 around the rebuild
    // that gave link starts a day)
    index('idx_tasks_due_date_nulls_last_id')
      .on(sql`(${table.dueDate} IS NULL)`, table.dueDate, table.id)
      .where(isNull(table.archivedAt)),
    index('idx_tasks_priority_id').on(table.priority, table.id).where(isNull(table.archivedAt)),
    index('idx_tasks_status_id').on(table.status, table.id).where(isNull(table.archivedAt)),
    index('idx_tasks_created_at_id').on(table.createdAt, table.id).where(isNull(table.archivedAt)),
    index('idx_tasks_updated_at_id').on(table.updatedAt, table.id).where(isNull(table.archivedAt)),
    // TaskService.listSubtasks: subtasks of a parent ordered by createdAt
    index('idx_tasks_parent_created_at_id')
      .on(table.parentTaskId, table.createdAt, table.id)
      .where(isNull(table.archivedAt)),
    // keyset pagination in ArchiveService.listArchived: the inverse of the partial indexes above,
    // covering only archived rows. `where` must match the query's archived filter.
    index('idx_tasks_archived_at_id')
      .on(table.archivedAt, table.id)
      .where(isNotNull(table.archivedAt)),
    // keyset pagination in FavoritesService.listFavorites: favorited rows that are not archived.
    // `where` must match the query's filter.
    index('idx_tasks_favorited_at_id')
      .on(table.favoritedAt, table.id)
      .where(and(isNotNull(table.favoritedAt), isNull(table.archivedAt))!),
    // keyset pagination in RecentsService.listRecents: viewed rows that are not archived.
    // `where` must match the query's filter.
    index('idx_tasks_viewed_at_id')
      .on(table.viewedAt, table.id)
      .where(and(isNotNull(table.viewedAt), isNull(table.archivedAt))!),

    // make sure there is one link if any
    check(
      'one_link',
      sql`(${table.linkedEventId} IS NOT NULL) + (${table.linkedNoteId} IS NOT NULL) <= 1`,
    ),
    // an event link always names its instance (see notes' check of the same name)
    check(
      'linked_event_original_start',
      sql`(${table.linkedEventId} IS NULL AND ${table.linkedEventOriginalStartInstant} IS NULL AND ${table.linkedEventOriginalStartDate} IS NULL) OR (${table.linkedEventId} IS NOT NULL AND (${table.linkedEventOriginalStartInstant} IS NOT NULL) + (${table.linkedEventOriginalStartDate} IS NOT NULL) = 1)`,
    ),

    // completedAt only has a value if the task's status is completed
    check(
      'completed_at_consistency',
      sql`(${table.status} = ${sql.raw(String(TaskStatus.COMPLETED))}) = (${table.completedAt} IS NOT NULL)`,
    ),
  ],
);
