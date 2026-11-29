-- Every event but a series is an instance, named by its original start: an occurrence row already
-- has one (its slot in its series); a one-off gets the start it has now.
UPDATE `events` SET `original_start_at` = `start_at`
WHERE `recurrence_rule` IS NULL AND `original_start_at` IS NULL;
--> statement-breakpoint
-- Every event link names its instance. DevBrain is unreleased, so this only keeps a development
-- workspace's links valid for 0032's check: each takes its event's original start, or a series' own
-- start (its first meeting), without working out which meeting a link was made for.
UPDATE `notes` SET `linked_event_start` = (
  SELECT coalesce(`original_start_at`, `start_at`) FROM `events` WHERE `events`.`id` = `notes`.`linked_event_id`
)
WHERE `linked_event_id` IS NOT NULL;
--> statement-breakpoint
UPDATE `tasks` SET `linked_event_start` = (
  SELECT coalesce(`original_start_at`, `start_at`) FROM `events` WHERE `events`.`id` = `tasks`.`linked_event_id`
)
WHERE `linked_event_id` IS NOT NULL;
