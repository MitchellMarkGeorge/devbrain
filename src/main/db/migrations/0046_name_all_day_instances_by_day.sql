-- An all-day instance's original start (what an EventRef, a cancellation, an override, a mention
-- and a note's or task's link name it by) was the local midnight of its day, in ms, written in the
-- zone the app ran in, so it named another day, or none, once that zone changed. It is now the
-- day itself, YYYY-MM-DD, in the `…_date` column beside the instant (InstanceStart,
-- core/shared/instance-starts.ts); 0044 added those columns and 0045 the keys and CHECKs, which
-- the rows satisfy before this step and after it, so it runs last and each write is checked.
--
-- Each stored start of an all-day instance becomes the day it falls on, read in the zone the app
-- runs in now, which is the one it was written in unless the system zone changed since (the same
-- assumption as 0041), and its instant is cleared. Timed instances are left as they are.
--
-- What is all-day: an occurrence of an all-day series (its overrides, its cancellations), an
-- all-day one-off's own start, and a link or mention to either. A link or mention names a series
-- or a one-off (or an override by its own id); the instance is all-day when the series is, or when
-- the one-off's or override's own start became a day above.
--
-- A start that would meet the same day already stored (one day written in two zones) is left as
-- an instant (UPDATE OR IGNORE): a note keeps its link, naming no occurrence, and a duplicate
-- cancellation or mention, which names what the converted row names, is deleted.
--
-- A parked cancellation (external_event_exceptions) whose series has not arrived can't say whether
-- the series is all-day: it is converted when it falls on a local midnight, where an all-day one
-- always does, and left alone otherwise. A note's file is not rewritten: a link written before is
-- read as the local day of its instant (parseLinkStart, src/common/entity-links.ts).

-- the overrides of all-day series, and all-day one-offs
UPDATE `events` SET
    `original_start_date` = date(`original_start_at` / 1000, 'unixepoch', 'localtime'),
    `original_start_at` = NULL
  WHERE `original_start_at` IS NOT NULL
    AND (
      (`series_id` IS NOT NULL AND `series_id` IN (SELECT `id` FROM `events` WHERE `all_day` = 1))
      OR (`series_id` IS NULL AND `recurrence_rule` IS NULL AND `all_day` = 1)
    );
--> statement-breakpoint
UPDATE OR IGNORE `event_exceptions` SET
    `original_start_date` = date(`original_start_at` / 1000, 'unixepoch', 'localtime'),
    `original_start_at` = NULL
  WHERE `original_start_at` IS NOT NULL
    AND `series_id` IN (SELECT `id` FROM `events` WHERE `all_day` = 1);
--> statement-breakpoint
DELETE FROM `event_exceptions`
  WHERE `original_start_at` IS NOT NULL
    AND `series_id` IN (SELECT `id` FROM `events` WHERE `all_day` = 1);
--> statement-breakpoint
UPDATE OR IGNORE `external_event_exceptions` SET
    `original_start_date` = date(`original_start_at` / 1000, 'unixepoch', 'localtime'),
    `original_start_at` = NULL
  WHERE `original_start_at` IS NOT NULL
    AND (
      EXISTS (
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
    );
--> statement-breakpoint
DELETE FROM `external_event_exceptions`
  WHERE `original_start_at` IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM `external_links` `l` JOIN `events` `e` ON `e`.`id` = `l`.`event_id`
        WHERE `l`.`source_id` = `external_event_exceptions`.`source_id`
          AND `l`.`external_id` = `external_event_exceptions`.`series_external_id`
          AND `e`.`all_day` = 1
    );
--> statement-breakpoint
UPDATE OR IGNORE `notes` SET
    `linked_event_original_start_date` =
      date(`linked_event_original_start` / 1000, 'unixepoch', 'localtime'),
    `linked_event_original_start` = NULL
  WHERE `linked_event_original_start` IS NOT NULL
    AND `linked_event_id` IN (
      SELECT `id` FROM `events`
        WHERE (`recurrence_rule` IS NOT NULL AND `all_day` = 1)
          OR (`recurrence_rule` IS NULL AND `original_start_date` IS NOT NULL)
    );
--> statement-breakpoint
UPDATE `tasks` SET
    `linked_event_original_start_date` =
      date(`linked_event_original_start` / 1000, 'unixepoch', 'localtime'),
    `linked_event_original_start` = NULL
  WHERE `linked_event_original_start` IS NOT NULL
    AND `linked_event_id` IN (
      SELECT `id` FROM `events`
        WHERE (`recurrence_rule` IS NOT NULL AND `all_day` = 1)
          OR (`recurrence_rule` IS NULL AND `original_start_date` IS NOT NULL)
    );
--> statement-breakpoint
UPDATE OR IGNORE `occurrence_mentions` SET
    `original_start_date` = date(`original_start` / 1000, 'unixepoch', 'localtime'),
    `original_start` = NULL
  WHERE `original_start` IS NOT NULL
    AND `event_id` IN (
      SELECT `id` FROM `events`
        WHERE (`recurrence_rule` IS NOT NULL AND `all_day` = 1)
          OR (`recurrence_rule` IS NULL AND `original_start_date` IS NOT NULL)
    );
--> statement-breakpoint
DELETE FROM `occurrence_mentions`
  WHERE `original_start` IS NOT NULL
    AND `event_id` IN (
      SELECT `id` FROM `events`
        WHERE (`recurrence_rule` IS NOT NULL AND `all_day` = 1)
          OR (`recurrence_rule` IS NULL AND `original_start_date` IS NOT NULL)
    );
