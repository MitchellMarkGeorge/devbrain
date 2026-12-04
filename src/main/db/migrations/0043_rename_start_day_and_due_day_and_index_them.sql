ALTER TABLE `projects` RENAME COLUMN "start_day" TO "start_date";--> statement-breakpoint
ALTER TABLE `projects` RENAME COLUMN "due_day" TO "due_date";--> statement-breakpoint
ALTER TABLE `tasks` RENAME COLUMN "start_day" TO "start_date";--> statement-breakpoint
ALTER TABLE `tasks` RENAME COLUMN "due_day" TO "due_date";--> statement-breakpoint
CREATE INDEX `idx_projects_status_due_date` ON `projects` (`status`,`due_date`) WHERE "projects"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_projects_due_date_id` ON `projects` (`due_date`,`id`) WHERE "projects"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_projects_due_date_nulls_last_id` ON `projects` (("due_date" IS NULL),`due_date`,`id`) WHERE "projects"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_status_due_date` ON `tasks` (`status`,`due_date`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_due_date_id` ON `tasks` (`due_date`,`id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_due_date_nulls_last_id` ON `tasks` (("due_date" IS NULL),`due_date`,`id`) WHERE "tasks"."archived_at" is null;