CREATE TABLE `time_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "time_block_end_after_start" CHECK("time_blocks"."end_at" > "time_blocks"."start_at")
);
--> statement-breakpoint
CREATE INDEX `idx_time_blocks_start_at_id` ON `time_blocks` (`start_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_time_blocks_task_id_start_at` ON `time_blocks` (`task_id`,`start_at`);