import { check, index, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { isNotNull, sql } from 'drizzle-orm';
import type { EventId } from '@common/ids';
import type { MentionSourceId, MentionTargetId } from '@common/types';
import { date, day } from './utils';

/**
 * Which items mention which: one row per item mentioned in (`mentionedInId`, the note, task,
 * project or event whose text holds the link; MentionService calls it the source) and target, from
 * the `devbrain://` links in a note's file or a task's, project's or event's description
 * (MentionService). Kept by the service
 * on every save, never by the user; built once from what was there before (`index_builds`).
 *
 * No foreign keys: the source and the target are each one of several tables (their type is in
 * the id's prefix), so MentionService removes a deleted item's rows itself. A trashed source keeps
 * its rows, so a restore needs no reindex; lists leave it out by joining on its table.
 */
export const mentions = sqliteTable(
  'mentions',
  {
    mentionedInId: text().notNull().$type<MentionSourceId>(),
    targetId: text().notNull().$type<MentionTargetId>(),
  },
  (table) => [
    primaryKey({ columns: [table.mentionedInId, table.targetId] }),
    // "what mentions this item": the lookup behind every Mentioned in
    index('idx_mentions_target_id').on(table.targetId),
  ],
);

/**
 * Which items mention one occurrence of a series: a `devbrain://event/<series>/<start>` link
 * (docs/calendar/occurrence-links.md, "Mentions"), the series in `eventId` and the occurrence's
 * original start, as an EventRef names it. A link to a whole event or to a one-off is a row of
 * `mentions`. Kept by MentionService with `mentions`, from the same text, and never moved when its
 * occurrence moves: a mention is the user's text, read as written (a link to an instance its event
 * no longer has is shown cancelled).
 *
 * Its own table, rather than a start on every `mentions` row, as only an event link has one. No
 * foreign keys, as for `mentions`: a deleted source's rows, or a deleted event's, go through
 * MentionService.
 */
export const occurrenceMentions = sqliteTable(
  'occurrence_mentions',
  {
    mentionedInId: text().notNull().$type<MentionSourceId>(),
    eventId: text().notNull().$type<EventId>(),
    // the original start, an InstanceStart in two columns, exactly one set: the day of an all-day
    // series' occurrence, or the instant of a timed one's. A source mentions an occurrence once:
    // a unique index per kind (see event_exceptions)
    originalStartInstant: date('original_start'),
    originalStartDate: day(),
  },
  (table) => [
    uniqueIndex('uq_occurrence_mentions_instant')
      .on(table.mentionedInId, table.eventId, table.originalStartInstant)
      .where(isNotNull(table.originalStartInstant)),
    uniqueIndex('uq_occurrence_mentions_day')
      .on(table.mentionedInId, table.eventId, table.originalStartDate)
      .where(isNotNull(table.originalStartDate)),
    // "what mentions this occurrence": its Mentioned in
    index('idx_occurrence_mentions_event').on(table.eventId, table.originalStartInstant),
    index('idx_occurrence_mentions_event_day').on(table.eventId, table.originalStartDate),
    check(
      'one_original_start',
      sql`(${table.originalStartInstant} IS NOT NULL) + (${table.originalStartDate} IS NOT NULL) = 1`,
    ),
  ],
);
