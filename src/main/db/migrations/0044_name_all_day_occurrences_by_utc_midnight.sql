-- An all-day instance's original start (the name an EventRef, a cancellation or an override gives
-- it) was the local midnight of its date (in ms), written in the zone the app ran in, so it named
-- another day, or none, once that zone changed. It is now UTC midnight of its date
-- (src/common/all-day.ts). Each stored one becomes the name of the day it falls on, read in the zone
-- the app runs in now, which is the one it was written in unless the system zone changed since (the
-- same assumption as 0041).
--
-- Only the instances of all-day events: the occurrences of an all-day series (its overrides,
-- cancellations, and the links and mentions naming them) and an all-day one-off's own. A value
-- already at UTC midnight is left as it is: it was written in a zone at UTC, where it is the name
-- already, as a local midnight anywhere else never is. UPDATE OR IGNORE leaves a row whose new name
-- another row of the same key already has (one day written in two zones), rather than fail.
--
-- A parked cancellation (external_event_exceptions) whose series hasn't arrived can't say whether
-- the series is all-day: it is converted when it is a local midnight, as an all-day one was
-- written, and left alone otherwise.
--
-- Links in note files are not rewritten: one written before is read as the day its instant falls
-- on (allDayNameOf), as this migration reads the stored ones.
UPDATE OR IGNORE `events` SET `original_start_at` =
    CAST(strftime('%s', date(`original_start_at` / 1000, 'unixepoch', 'localtime')) AS INTEGER) * 1000
  WHERE `original_start_at` IS NOT NULL
    AND `original_start_at` % 86400000 != 0
    AND (
      `series_id` IN (
        SELECT `id` FROM `events` WHERE `recurrence_rule` IS NOT NULL AND `all_day` = 1 AND `start_date` IS NOT NULL
      )
      OR (`series_id` IS NULL AND `recurrence_rule` IS NULL AND `all_day` = 1 AND `start_date` IS NOT NULL)
    );
--> statement-breakpoint
UPDATE OR IGNORE `event_exceptions` SET `original_start_at` =
    CAST(strftime('%s', date(`original_start_at` / 1000, 'unixepoch', 'localtime')) AS INTEGER) * 1000
  WHERE `original_start_at` % 86400000 != 0
    AND `series_id` IN (
      SELECT `id` FROM `events` WHERE `recurrence_rule` IS NOT NULL AND `all_day` = 1 AND `start_date` IS NOT NULL
    );
--> statement-breakpoint
UPDATE OR IGNORE `external_event_exceptions` SET `original_start_at` =
    CAST(strftime('%s', date(`original_start_at` / 1000, 'unixepoch', 'localtime')) AS INTEGER) * 1000
  WHERE `original_start_at` % 86400000 != 0
    AND (
      EXISTS (
        SELECT 1 FROM `external_links` `l` JOIN `events` `e` ON `e`.`id` = `l`.`event_id`
          WHERE `l`.`source_id` = `external_event_exceptions`.`source_id`
            AND `l`.`external_id` = `external_event_exceptions`.`series_external_id`
            AND `e`.`recurrence_rule` IS NOT NULL AND `e`.`all_day` = 1 AND `e`.`start_date` IS NOT NULL
      )
      OR (
        NOT EXISTS (
          SELECT 1 FROM `external_links` `l` JOIN `events` `e` ON `e`.`id` = `l`.`event_id`
            WHERE `l`.`source_id` = `external_event_exceptions`.`source_id`
              AND `l`.`external_id` = `external_event_exceptions`.`series_external_id`
        )
        AND time(`original_start_at` / 1000, 'unixepoch', 'localtime') = '00:00:00'
      )
    );
--> statement-breakpoint
UPDATE OR IGNORE `notes` SET `linked_event_original_start` =
    CAST(strftime('%s', date(`linked_event_original_start` / 1000, 'unixepoch', 'localtime')) AS INTEGER) * 1000
  WHERE `linked_event_original_start` % 86400000 != 0
    AND `linked_event_id` IN (
      SELECT `id` FROM `events` WHERE `all_day` = 1 AND `start_date` IS NOT NULL AND `series_id` IS NULL
    );
--> statement-breakpoint
UPDATE OR IGNORE `tasks` SET `linked_event_original_start` =
    CAST(strftime('%s', date(`linked_event_original_start` / 1000, 'unixepoch', 'localtime')) AS INTEGER) * 1000
  WHERE `linked_event_original_start` % 86400000 != 0
    AND `linked_event_id` IN (
      SELECT `id` FROM `events` WHERE `all_day` = 1 AND `start_date` IS NOT NULL AND `series_id` IS NULL
    );
--> statement-breakpoint
UPDATE OR IGNORE `occurrence_mentions` SET `original_start` =
    CAST(strftime('%s', date(`original_start` / 1000, 'unixepoch', 'localtime')) AS INTEGER) * 1000
  WHERE `original_start` % 86400000 != 0
    AND `event_id` IN (
      SELECT `id` FROM `events` WHERE `all_day` = 1 AND `start_date` IS NOT NULL AND `series_id` IS NULL
    );
