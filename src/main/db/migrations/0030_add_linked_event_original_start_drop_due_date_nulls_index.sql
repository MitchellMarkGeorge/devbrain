DROP INDEX `idx_tasks_due_date_nulls_last_id`;--> statement-breakpoint
ALTER TABLE `tasks` ADD `linked_event_original_start` integer;--> statement-breakpoint
ALTER TABLE `notes` ADD `linked_event_original_start` integer;