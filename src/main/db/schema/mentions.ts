import { index, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { MentionSourceId, MentionTargetId } from '@common/types';
import { date } from './utils';

/**
 * Which items mention which: one row per source and target, from the `devbrain://` links in a
 * note's file or a task's, project's or event's description (MentionService). A target is an item,
 * or one occurrence of a series: `targetOriginalStart` is set when a link names one (its series in
 * `targetId`, as an EventRef), and null for an item, a whole series or a one-off named alone
 * (docs/calendar/occurrence-links.md, "Mentions"). Kept by the service
 * on every save, never by the user; built once from what was there before (`index_builds`).
 *
 * No foreign keys: the source and the target are each one of several tables (their type is in
 * the id's prefix), so MentionService removes a deleted item's rows itself. A trashed source keeps
 * its rows, so a restore needs no reindex; lists leave it out by joining on its table.
 */
export const mentions = sqliteTable(
  'mentions',
  {
    sourceId: text().notNull().$type<MentionSourceId>(),
    targetId: text().notNull().$type<MentionTargetId>(),
    targetOriginalStart: date(),
  },
  (table) => [
    // a note may mention a series and one of its occurrences. SQLite lets a key's columns be null
    // and counts each null as distinct, so one row per source and series (or one-off, task, …)
    // without a start is MentionService's to keep: it writes a source's rows deduplicated
    primaryKey({ columns: [table.sourceId, table.targetId, table.targetOriginalStart] }),
    // "what mentions this item": the lookup behind every Mentioned in, by item and occurrence
    index('idx_mentions_target').on(table.targetId, table.targetOriginalStart),
  ],
);
