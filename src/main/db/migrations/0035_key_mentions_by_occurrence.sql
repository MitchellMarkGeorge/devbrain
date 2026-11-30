PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_mentions` (
	`source_id` text NOT NULL,
	`target_id` text NOT NULL,
	`target_original_start` integer,
	PRIMARY KEY(`source_id`, `target_id`, `target_original_start`)
);
--> statement-breakpoint
INSERT INTO `__new_mentions`("source_id", "target_id", "target_original_start") SELECT "source_id", "target_id", "target_original_start" FROM `mentions`;--> statement-breakpoint
DROP TABLE `mentions`;--> statement-breakpoint
ALTER TABLE `__new_mentions` RENAME TO `mentions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_mentions_target` ON `mentions` (`target_id`,`target_original_start`);