CREATE TABLE `occurrence_mentions` (
	`source_id` text NOT NULL,
	`event_id` text NOT NULL,
	`original_start` integer NOT NULL,
	PRIMARY KEY(`source_id`, `event_id`, `original_start`)
);
--> statement-breakpoint
CREATE INDEX `idx_occurrence_mentions_event` ON `occurrence_mentions` (`event_id`,`original_start`);