import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { EventId, NoteId, ProjectId, TaskId } from '@common/ids';
import type { SearchEntityType } from '@common/types';

/**
 * The FTS5 table the index lives in (created by migration 0011, rebuilt with its `key` column by
 * 0028), declared so queries can join it with the query builder. It is outside src/main/db/schema, so drizzle-kit never sees it: the
 * table stays the migrations' to create and change.
 *
 * Each row's rowid is recorded by entity id in `search_index_entries` (src/main/db/schema/search.ts),
 * which SearchService finds an entry through. A migration that rebuilds this table copies each
 * row with its rowid (`INSERT INTO … (rowid, …) SELECT rowid, …`).
 */
export const searchIndex = sqliteTable('search_index', {
  title: text().notNull(),
  body: text().notNull(),
  // a synced task's provider key (ENG-123); empty for everything else
  key: text().notNull(),
  entityId: text().notNull().$type<NoteId | TaskId | ProjectId | EventId>(),
  entityType: text().notNull().$type<SearchEntityType>(),
});
