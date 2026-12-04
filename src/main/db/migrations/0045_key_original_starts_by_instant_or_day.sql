PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_events` (
	`id` text PRIMARY KEY NOT NULL,
	`calendar_id` text DEFAULT 'cal_default' NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`all_day` integer DEFAULT false NOT NULL,
	`start_date` text,
	`end_date` text,
	`time_zone` text,
	`location` text,
	`recurrence_rule` text,
	`series_id` text,
	`original_start_at` integer,
	`original_start_date` text,
	`status` text DEFAULT 'confirmed' NOT NULL,
	`response` text,
	`kind` text DEFAULT 'default' NOT NULL,
	`meeting_url` text,
	`color` text,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`favorited_at` integer,
	`viewed_at` integer,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`series_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "all_day_dates" CHECK(("__new_events"."all_day" = 1 AND "__new_events"."start_date" IS NOT NULL AND "__new_events"."end_date" IS NOT NULL) OR ("__new_events"."all_day" = 0 AND "__new_events"."start_date" IS NULL AND "__new_events"."end_date" IS NULL)),
	CONSTRAINT "series_original_start" CHECK("__new_events"."series_id" IS NULL OR "__new_events"."original_start_at" IS NOT NULL OR "__new_events"."original_start_date" IS NOT NULL),
	CONSTRAINT "instance_start" CHECK("__new_events"."recurrence_rule" IS NOT NULL OR "__new_events"."original_start_at" IS NOT NULL OR "__new_events"."original_start_date" IS NOT NULL),
	CONSTRAINT "one_original_start" CHECK(("__new_events"."original_start_at" IS NOT NULL) + ("__new_events"."original_start_date" IS NOT NULL) <= 1)
);
--> statement-breakpoint
INSERT INTO `__new_events`("id", "calendar_id", "title", "description", "start_at", "end_at", "all_day", "start_date", "end_date", "time_zone", "location", "recurrence_rule", "series_id", "original_start_at", "original_start_date", "status", "response", "kind", "meeting_url", "color", "updated_at", "created_at", "favorited_at", "viewed_at") SELECT "id", "calendar_id", "title", "description", "start_at", "end_at", "all_day", "start_date", "end_date", "time_zone", "location", "recurrence_rule", "series_id", "original_start_at", "original_start_date", "status", "response", "kind", "meeting_url", "color", "updated_at", "created_at", "favorited_at", "viewed_at" FROM `events`;--> statement-breakpoint
DROP TABLE `events`;--> statement-breakpoint
ALTER TABLE `__new_events` RENAME TO `events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_events_start_at_id` ON `events` (`start_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_events_calendar_id` ON `events` (`calendar_id`);--> statement-breakpoint
CREATE INDEX `idx_events_series_id` ON `events` (`series_id`) WHERE "events"."series_id" is not null;--> statement-breakpoint
CREATE INDEX `idx_events_favorited_at_id` ON `events` (`favorited_at`,`id`) WHERE "events"."favorited_at" is not null;--> statement-breakpoint
CREATE INDEX `idx_events_viewed_at_id` ON `events` (`viewed_at`,`id`) WHERE "events"."viewed_at" is not null;--> statement-breakpoint
CREATE TABLE `__new_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`file_path` text NOT NULL,
	`preview` text,
	`project_id` text,
	`linked_event_id` text,
	`linked_event_original_start` integer,
	`linked_event_original_start_date` text,
	`linked_task_id` text,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`favorited_at` integer,
	`viewed_at` integer,
	`completed_at` integer,
	`archived_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`linked_event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`linked_task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "one_link" CHECK(("__new_notes"."linked_event_id" IS NOT NULL) + ("__new_notes"."linked_task_id" IS NOT NULL) <= 1),
	CONSTRAINT "linked_event_original_start" CHECK(("__new_notes"."linked_event_id" IS NULL AND "__new_notes"."linked_event_original_start" IS NULL AND "__new_notes"."linked_event_original_start_date" IS NULL) OR ("__new_notes"."linked_event_id" IS NOT NULL AND ("__new_notes"."linked_event_original_start" IS NOT NULL) + ("__new_notes"."linked_event_original_start_date" IS NOT NULL) = 1))
);
--> statement-breakpoint
INSERT INTO `__new_notes`("id", "title", "file_path", "preview", "project_id", "linked_event_id", "linked_event_original_start", "linked_event_original_start_date", "linked_task_id", "updated_at", "created_at", "favorited_at", "viewed_at", "completed_at", "archived_at") SELECT "id", "title", "file_path", "preview", "project_id", "linked_event_id", "linked_event_original_start", "linked_event_original_start_date", "linked_task_id", "updated_at", "created_at", "favorited_at", "viewed_at", "completed_at", "archived_at" FROM `notes`;--> statement-breakpoint
DROP TABLE `notes`;--> statement-breakpoint
ALTER TABLE `__new_notes` RENAME TO `notes`;--> statement-breakpoint
CREATE UNIQUE INDEX `notes_linkedTaskId_unique` ON `notes` (`linked_task_id`);--> statement-breakpoint
CREATE INDEX `idx_notes_project_id` ON `notes` (`project_id`) WHERE "notes"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_notes_project_id_all` ON `notes` (`project_id`);--> statement-breakpoint
CREATE INDEX `idx_notes_linked_event_id` ON `notes` (`linked_event_id`) WHERE "notes"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_notes_linked_event_ref` ON `notes` (`linked_event_id`,`linked_event_original_start`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_notes_linked_event_day` ON `notes` (`linked_event_id`,`linked_event_original_start_date`);--> statement-breakpoint
CREATE INDEX `idx_notes_linked_task_id` ON `notes` (`linked_task_id`) WHERE "notes"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_notes_updated_at_id` ON `notes` (`updated_at`,`id`) WHERE "notes"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_notes_created_at_id` ON `notes` (`created_at`,`id`) WHERE "notes"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_notes_title_id` ON `notes` (`title`,`id`) WHERE "notes"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_notes_archived_at_id` ON `notes` (`archived_at`,`id`) WHERE "notes"."archived_at" is not null;--> statement-breakpoint
CREATE INDEX `idx_notes_favorited_at_id` ON `notes` (`favorited_at`,`id`) WHERE ("notes"."favorited_at" is not null and "notes"."archived_at" is null);--> statement-breakpoint
CREATE INDEX `idx_notes_viewed_at_id` ON `notes` (`viewed_at`,`id`) WHERE ("notes"."viewed_at" is not null and "notes"."archived_at" is null);--> statement-breakpoint
CREATE TABLE `__new_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`priority` integer DEFAULT 1 NOT NULL,
	`status` integer DEFAULT 1 NOT NULL,
	`start_date` text,
	`due_date` text,
	`parent_task_id` text,
	`project_id` text,
	`linked_event_id` text,
	`linked_event_original_start` integer,
	`linked_event_original_start_date` text,
	`linked_note_id` text,
	`pull_request_url` text,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`favorited_at` integer,
	`viewed_at` integer,
	`completed_at` integer,
	`archived_at` integer,
	FOREIGN KEY (`parent_task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`linked_event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`linked_note_id`) REFERENCES `notes`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "one_link" CHECK(("__new_tasks"."linked_event_id" IS NOT NULL) + ("__new_tasks"."linked_note_id" IS NOT NULL) <= 1),
	CONSTRAINT "linked_event_original_start" CHECK(("__new_tasks"."linked_event_id" IS NULL AND "__new_tasks"."linked_event_original_start" IS NULL AND "__new_tasks"."linked_event_original_start_date" IS NULL) OR ("__new_tasks"."linked_event_id" IS NOT NULL AND ("__new_tasks"."linked_event_original_start" IS NOT NULL) + ("__new_tasks"."linked_event_original_start_date" IS NOT NULL) = 1)),
	CONSTRAINT "completed_at_consistency" CHECK(("__new_tasks"."status" = 3) = ("__new_tasks"."completed_at" IS NOT NULL))
);
--> statement-breakpoint
INSERT INTO `__new_tasks`("id", "title", "description", "priority", "status", "start_date", "due_date", "parent_task_id", "project_id", "linked_event_id", "linked_event_original_start", "linked_event_original_start_date", "linked_note_id", "pull_request_url", "updated_at", "created_at", "favorited_at", "viewed_at", "completed_at", "archived_at") SELECT "id", "title", "description", "priority", "status", "start_date", "due_date", "parent_task_id", "project_id", "linked_event_id", "linked_event_original_start", "linked_event_original_start_date", "linked_note_id", "pull_request_url", "updated_at", "created_at", "favorited_at", "viewed_at", "completed_at", "archived_at" FROM `tasks`;--> statement-breakpoint
DROP TABLE `tasks`;--> statement-breakpoint
ALTER TABLE `__new_tasks` RENAME TO `tasks`;--> statement-breakpoint
CREATE INDEX `idx_tasks_parent_task_id` ON `tasks` (`parent_task_id`);--> statement-breakpoint
CREATE INDEX `idx_tasks_project_id` ON `tasks` (`project_id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_linked_note_id` ON `tasks` (`linked_note_id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_linked_event_id` ON `tasks` (`linked_event_id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_project_id_all` ON `tasks` (`project_id`);--> statement-breakpoint
CREATE INDEX `idx_tasks_linked_event_id_all` ON `tasks` (`linked_event_id`);--> statement-breakpoint
CREATE INDEX `idx_tasks_linked_event_ref` ON `tasks` (`linked_event_id`,`linked_event_original_start`);--> statement-breakpoint
CREATE INDEX `idx_tasks_linked_event_day` ON `tasks` (`linked_event_id`,`linked_event_original_start_date`);--> statement-breakpoint
CREATE INDEX `idx_tasks_status_due_date` ON `tasks` (`status`,`due_date`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_due_date_id` ON `tasks` (`due_date`,`id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_priority_id` ON `tasks` (`priority`,`id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_status_id` ON `tasks` (`status`,`id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_created_at_id` ON `tasks` (`created_at`,`id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_updated_at_id` ON `tasks` (`updated_at`,`id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_parent_created_at_id` ON `tasks` (`parent_task_id`,`created_at`,`id`) WHERE "tasks"."archived_at" is null;--> statement-breakpoint
CREATE INDEX `idx_tasks_archived_at_id` ON `tasks` (`archived_at`,`id`) WHERE "tasks"."archived_at" is not null;--> statement-breakpoint
CREATE INDEX `idx_tasks_favorited_at_id` ON `tasks` (`favorited_at`,`id`) WHERE ("tasks"."favorited_at" is not null and "tasks"."archived_at" is null);--> statement-breakpoint
CREATE INDEX `idx_tasks_viewed_at_id` ON `tasks` (`viewed_at`,`id`) WHERE ("tasks"."viewed_at" is not null and "tasks"."archived_at" is null);--> statement-breakpoint
CREATE TABLE `__new_event_exceptions` (
	`series_id` text NOT NULL,
	`original_start_at` integer,
	`original_start_date` text,
	FOREIGN KEY (`series_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "one_original_start" CHECK(("__new_event_exceptions"."original_start_at" IS NOT NULL) + ("__new_event_exceptions"."original_start_date" IS NOT NULL) = 1)
);
--> statement-breakpoint
INSERT INTO `__new_event_exceptions`("series_id", "original_start_at", "original_start_date") SELECT "series_id", "original_start_at", "original_start_date" FROM `event_exceptions`;--> statement-breakpoint
DROP TABLE `event_exceptions`;--> statement-breakpoint
ALTER TABLE `__new_event_exceptions` RENAME TO `event_exceptions`;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_event_exceptions_instant` ON `event_exceptions` (`series_id`,`original_start_at`) WHERE "event_exceptions"."original_start_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_event_exceptions_day` ON `event_exceptions` (`series_id`,`original_start_date`) WHERE "event_exceptions"."original_start_date" is not null;--> statement-breakpoint
CREATE TABLE `__new_external_event_exceptions` (
	`source_id` text NOT NULL,
	`calendar_id` text NOT NULL,
	`series_external_id` text NOT NULL,
	`original_start_at` integer,
	`original_start_date` text,
	FOREIGN KEY (`source_id`) REFERENCES `external_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "one_original_start" CHECK(("__new_external_event_exceptions"."original_start_at" IS NOT NULL) + ("__new_external_event_exceptions"."original_start_date" IS NOT NULL) = 1)
);
--> statement-breakpoint
INSERT INTO `__new_external_event_exceptions`("source_id", "calendar_id", "series_external_id", "original_start_at", "original_start_date") SELECT "source_id", "calendar_id", "series_external_id", "original_start_at", "original_start_date" FROM `external_event_exceptions`;--> statement-breakpoint
DROP TABLE `external_event_exceptions`;--> statement-breakpoint
ALTER TABLE `__new_external_event_exceptions` RENAME TO `external_event_exceptions`;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_external_event_exceptions_instant` ON `external_event_exceptions` (`source_id`,`series_external_id`,`original_start_at`) WHERE "external_event_exceptions"."original_start_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_external_event_exceptions_day` ON `external_event_exceptions` (`source_id`,`series_external_id`,`original_start_date`) WHERE "external_event_exceptions"."original_start_date" is not null;--> statement-breakpoint
CREATE TABLE `__new_occurrence_mentions` (
	`mentioned_in_id` text NOT NULL,
	`event_id` text NOT NULL,
	`original_start` integer,
	`original_start_date` text,
	CONSTRAINT "one_original_start" CHECK(("__new_occurrence_mentions"."original_start" IS NOT NULL) + ("__new_occurrence_mentions"."original_start_date" IS NOT NULL) = 1)
);
--> statement-breakpoint
INSERT INTO `__new_occurrence_mentions`("mentioned_in_id", "event_id", "original_start", "original_start_date") SELECT "mentioned_in_id", "event_id", "original_start", "original_start_date" FROM `occurrence_mentions`;--> statement-breakpoint
DROP TABLE `occurrence_mentions`;--> statement-breakpoint
ALTER TABLE `__new_occurrence_mentions` RENAME TO `occurrence_mentions`;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_occurrence_mentions_instant` ON `occurrence_mentions` (`mentioned_in_id`,`event_id`,`original_start`) WHERE "occurrence_mentions"."original_start" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_occurrence_mentions_day` ON `occurrence_mentions` (`mentioned_in_id`,`event_id`,`original_start_date`) WHERE "occurrence_mentions"."original_start_date" is not null;--> statement-breakpoint
CREATE INDEX `idx_occurrence_mentions_event` ON `occurrence_mentions` (`event_id`,`original_start`);--> statement-breakpoint
CREATE INDEX `idx_occurrence_mentions_event_day` ON `occurrence_mentions` (`event_id`,`original_start_date`);