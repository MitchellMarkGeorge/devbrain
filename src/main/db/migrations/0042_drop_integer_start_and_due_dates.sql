DROP INDEX `idx_projects_status_due_date`;--> statement-breakpoint
DROP INDEX `idx_projects_due_date_id`;--> statement-breakpoint
DROP INDEX `idx_projects_due_date_nulls_last_id`;--> statement-breakpoint
ALTER TABLE `projects` DROP COLUMN `start_date`;--> statement-breakpoint
ALTER TABLE `projects` DROP COLUMN `due_date`;--> statement-breakpoint
DROP INDEX `idx_tasks_status_due_date`;--> statement-breakpoint
DROP INDEX `idx_tasks_due_date_id`;--> statement-breakpoint
DROP INDEX `idx_tasks_due_date_nulls_last_id`;--> statement-breakpoint
ALTER TABLE `tasks` DROP COLUMN `start_date`;--> statement-breakpoint
ALTER TABLE `tasks` DROP COLUMN `due_date`;