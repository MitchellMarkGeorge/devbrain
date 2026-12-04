DROP INDEX `idx_tasks_due_date_nulls_last_id`;--> statement-breakpoint
ALTER TABLE `tasks` ADD `linked_event_original_start_text` text;--> statement-breakpoint
ALTER TABLE `event_exceptions` ADD `original_start_at_text` text;--> statement-breakpoint
ALTER TABLE `events` ADD `original_start_at_text` text;--> statement-breakpoint
ALTER TABLE `external_event_exceptions` ADD `original_start_at_text` text;--> statement-breakpoint
ALTER TABLE `occurrence_mentions` ADD `original_start_text` text;--> statement-breakpoint
ALTER TABLE `notes` ADD `linked_event_original_start_text` text;