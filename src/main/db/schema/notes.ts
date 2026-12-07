import { NoteId, generateId, ProjectId, EventId, TaskId } from '@common/ids';
import { sqliteTable, text, integer, index, check, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
// import { projects, events, tasks } from "../schema";
import {
  timesamps,
  completedAt,
  archivedAt,
  date,
  originalStart,
  originalStartCheck,
} from './utils';
import { tasks } from './tasks';
import { projects } from './projects';
import { events } from './events';
import { and, isNotNull, isNull, sql } from 'drizzle-orm';

export const notes = sqliteTable(
  'notes',
  {
    id: text()
      .primaryKey()
      .$type<NoteId>()
      .$default(() => generateId('note')),
    title: text().notNull(), // should this be not null?
    filePath: text().notNull(), // adding this for flexibiliy
    preview: text(),
    // The note's file as DevBrain last wrote it (create, save, rename, duplicate, import, Recreate):
    // a SHA-1 of its bytes, in hex, its size in bytes and its modification time. Null for unknown
    // (a note written before these columns), so a check of the file reads it.
    fileHash: text(),
    fileSize: integer(),
    fileMtime: date(),
    projectId: text()
      .$type<ProjectId>()
      .references(() => projects.id, { onDelete: 'set null' }),
    // an instance of an event has at most one note: see uq_notes_linked_event_ref
    linkedEventId: text()
      .$type<EventId>()
      .references((): AnySQLiteColumn => events.id, { onDelete: 'set null' }),
    // with linkedEventId, the instance the note is for (an EventRef, see core/events/refs.ts): its
    // original start, in a series (linkedEventId) or of a one-off: an OriginalStart as text, a day for
    // an all-day event's instance, an instant for a timed one's. Set exactly when linkedEventId is
    linkedEventOriginalStart: originalStart(),
    linkedTaskId: text()
      .unique() // a task can only have one "task note"
      .$type<TaskId>()
      // this refrences the task that has this note as its "task note"
      .references((): AnySQLiteColumn => tasks.id, { onDelete: 'set null' }),
    ...timesamps,
    ...completedAt,
    ...archivedAt,
  },
  (table) => [
    index('idx_notes_project_id').on(table.projectId).where(isNull(table.archivedAt)),
    // a full index beside the partial one, for lookups that include archived notes: what a
    // disconnect keeps (an archived note still keeps its project), and the foreign key that nulls
    // project_id when a project is deleted
    index('idx_notes_project_id_all').on(table.projectId),
    index('idx_notes_linked_event_id').on(table.linkedEventId).where(isNull(table.archivedAt)),
    // one note per instance: a one-off, or an occurrence of a series
    uniqueIndex('uq_notes_linked_event_ref').on(
      table.linkedEventId,
      table.linkedEventOriginalStart,
    ),
    index('idx_notes_linked_task_id').on(table.linkedTaskId).where(isNull(table.archivedAt)),
    // keyset pagination in NoteService.listNotes: (sort column, id), either direction
    // (sqlite can scan an index backwards). `where` must match the query's archived filter.
    index('idx_notes_updated_at_id').on(table.updatedAt, table.id).where(isNull(table.archivedAt)),
    index('idx_notes_created_at_id').on(table.createdAt, table.id).where(isNull(table.archivedAt)),
    index('idx_notes_title_id').on(table.title, table.id).where(isNull(table.archivedAt)),
    // keyset pagination in ArchiveService.listArchived: the inverse of the partial indexes above,
    // covering only archived rows. `where` must match the query's archived filter.
    index('idx_notes_archived_at_id')
      .on(table.archivedAt, table.id)
      .where(isNotNull(table.archivedAt)),
    // keyset pagination in FavoritesService.listFavorites: favorited rows that are not archived.
    // `where` must match the query's filter.
    index('idx_notes_favorited_at_id')
      .on(table.favoritedAt, table.id)
      .where(and(isNotNull(table.favoritedAt), isNull(table.archivedAt))!),
    // keyset pagination in RecentsService.listRecents: viewed rows that are not archived.
    // `where` must match the query's filter.
    index('idx_notes_viewed_at_id')
      .on(table.viewedAt, table.id)
      .where(and(isNotNull(table.viewedAt), isNull(table.archivedAt))!),

    // make sure there is one link if any
    check(
      'one_link',
      sql`(${table.linkedEventId} IS NOT NULL) + (${table.linkedTaskId} IS NOT NULL) <= 1`,
    ),
    // an event link always names its instance. A delete that would leave a start behind (the
    // foreign key nulls only the id) fails, so EventService clears links before deleting an event
    check(
      'linked_event_original_start',
      sql`(${table.linkedEventId} IS NULL) = (${table.linkedEventOriginalStart} IS NULL)`,
    ),
    // a day or an instant, in the one form each is written in
    check('linked_event_original_start_shape', originalStartCheck(table.linkedEventOriginalStart)),
  ],
);
