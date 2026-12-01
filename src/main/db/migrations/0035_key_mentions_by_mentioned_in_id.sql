PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_mentions` (
	`mentioned_in_id` text NOT NULL,
	`target_id` text NOT NULL,
	PRIMARY KEY(`mentioned_in_id`, `target_id`)
);
--> statement-breakpoint
INSERT INTO `__new_mentions`("mentioned_in_id", "target_id") SELECT "mentioned_in_id", "target_id" FROM `mentions`;--> statement-breakpoint
DROP TABLE `mentions`;--> statement-breakpoint
ALTER TABLE `__new_mentions` RENAME TO `mentions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_mentions_target_id` ON `mentions` (`target_id`);