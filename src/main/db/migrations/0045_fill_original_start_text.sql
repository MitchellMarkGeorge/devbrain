-- An original start (what identifies an occurrence or a one-off in an EventRef, a cancellation, an
-- override, a mention and a note's or task's link) was an instant in ms. For an all-day event's
-- occurrence that was the local midnight of its day in the zone the app ran in, so it identified
-- another day, or none, once that zone changed. It becomes one text column (OriginalStart,
-- schema/utils.ts's originalStart), filled here into the `…_text` column 0044 added; 0046 drops the
-- integer one, 0047 gives the text one its name, 0048 adds the keys and CHECKs and 0049 the tasks
-- index a rebuild writes wrongly:
--
-- - an all-day event's occurrence: its day, `YYYY-MM-DD`, read in the zone the app runs in now,
--   which is the one it was written in unless the system zone changed since (the same assumption
--   as 0041);
-- - a timed one: its instant in fixed-width ISO 8601 UTC, `YYYY-MM-DDTHH:MM:SS.sssZ`, exactly what
--   Date.prototype.toISOString writes for the same ms.
--
-- What is all-day: an occurrence of an all-day series (its overrides and cancellations), an all-day
-- one-off's own start, and a link or mention to either. A link or mention gives a series or a
-- one-off (or an override by its own id); the occurrence is all-day when the series is, or when the
-- one-off's or override's own start became a day above.
--
-- Where two rows of one key would hold the same day (one day written in two zones), the keys 0048
-- adds would refuse the copy: a note keeps the first by rowid as the day and the other as its
-- instant, identifying no occurrence; a duplicate cancellation or mention, which identifies what
-- the first does, is deleted.
--
-- A parked cancellation (external_event_exceptions) whose series has not arrived can't say whether
-- the series is all-day: it is taken for a day when it falls on a local midnight, where an all-day
-- one always does. A note's file is not rewritten: a link written before is read as the local day of
-- its instant where its event is all-day (linkedStart, core/events/refs.ts).

UPDATE `events` SET `original_start_at_text` = CASE
    WHEN (`series_id` IS NOT NULL AND `series_id` IN (SELECT `id` FROM `events` WHERE `all_day` = 1))
      OR (`series_id` IS NULL AND `recurrence_rule` IS NULL AND `all_day` = 1)
    THEN date(`original_start_at` / 1000, 'unixepoch', 'localtime')
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', `original_start_at` / 1000.0, 'unixepoch')
  END
  WHERE `original_start_at` IS NOT NULL;
--> statement-breakpoint
UPDATE `event_exceptions` SET `original_start_at_text` = CASE
    WHEN `series_id` IN (SELECT `id` FROM `events` WHERE `all_day` = 1)
    THEN date(`original_start_at` / 1000, 'unixepoch', 'localtime')
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', `original_start_at` / 1000.0, 'unixepoch')
  END;
--> statement-breakpoint
DELETE FROM `event_exceptions` WHERE `rowid` NOT IN (
  SELECT min(`rowid`) FROM `event_exceptions` GROUP BY `series_id`, `original_start_at_text`
);
--> statement-breakpoint
UPDATE `external_event_exceptions` SET `original_start_at_text` = CASE
    WHEN EXISTS (
        SELECT 1 FROM `external_links` `l` JOIN `events` `e` ON `e`.`id` = `l`.`event_id`
          WHERE `l`.`source_id` = `external_event_exceptions`.`source_id`
            AND `l`.`external_id` = `external_event_exceptions`.`series_external_id`
            AND `e`.`all_day` = 1
      )
      OR (
        NOT EXISTS (
          SELECT 1 FROM `external_links` `l`
            WHERE `l`.`source_id` = `external_event_exceptions`.`source_id`
              AND `l`.`external_id` = `external_event_exceptions`.`series_external_id`
              AND `l`.`event_id` IS NOT NULL
        )
        AND time(`original_start_at` / 1000, 'unixepoch', 'localtime') = '00:00:00'
      )
    THEN date(`original_start_at` / 1000, 'unixepoch', 'localtime')
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', `original_start_at` / 1000.0, 'unixepoch')
  END;
--> statement-breakpoint
DELETE FROM `external_event_exceptions` WHERE `rowid` NOT IN (
  SELECT min(`rowid`) FROM `external_event_exceptions`
    GROUP BY `source_id`, `series_external_id`, `original_start_at_text`
);
--> statement-breakpoint
UPDATE `notes` SET `linked_event_original_start_text` = CASE
    WHEN `linked_event_id` IN (
        SELECT `id` FROM `events`
          WHERE (`recurrence_rule` IS NOT NULL AND `all_day` = 1)
            OR (`recurrence_rule` IS NULL AND length(`original_start_at_text`) = 10)
      )
      AND NOT EXISTS (
        SELECT 1 FROM `notes` `o`
          WHERE `o`.`linked_event_id` = `notes`.`linked_event_id`
            AND `o`.`rowid` < `notes`.`rowid`
            AND date(`o`.`linked_event_original_start` / 1000, 'unixepoch', 'localtime')
              = date(`notes`.`linked_event_original_start` / 1000, 'unixepoch', 'localtime')
      )
    THEN date(`linked_event_original_start` / 1000, 'unixepoch', 'localtime')
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', `linked_event_original_start` / 1000.0, 'unixepoch')
  END
  WHERE `linked_event_original_start` IS NOT NULL;
--> statement-breakpoint
UPDATE `tasks` SET `linked_event_original_start_text` = CASE
    WHEN `linked_event_id` IN (
        SELECT `id` FROM `events`
          WHERE (`recurrence_rule` IS NOT NULL AND `all_day` = 1)
            OR (`recurrence_rule` IS NULL AND length(`original_start_at_text`) = 10)
      )
    THEN date(`linked_event_original_start` / 1000, 'unixepoch', 'localtime')
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', `linked_event_original_start` / 1000.0, 'unixepoch')
  END
  WHERE `linked_event_original_start` IS NOT NULL;
--> statement-breakpoint
UPDATE `occurrence_mentions` SET `original_start_text` = CASE
    WHEN `event_id` IN (
        SELECT `id` FROM `events`
          WHERE (`recurrence_rule` IS NOT NULL AND `all_day` = 1)
            OR (`recurrence_rule` IS NULL AND length(`original_start_at_text`) = 10)
      )
    THEN date(`original_start` / 1000, 'unixepoch', 'localtime')
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', `original_start` / 1000.0, 'unixepoch')
  END;
--> statement-breakpoint
DELETE FROM `occurrence_mentions` WHERE `rowid` NOT IN (
  SELECT min(`rowid`) FROM `occurrence_mentions`
    GROUP BY `mentioned_in_id`, `event_id`, `original_start_text`
);
