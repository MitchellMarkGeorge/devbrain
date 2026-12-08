PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_events` (
	`id` text PRIMARY KEY NOT NULL,
	`calendar_id` text DEFAULT 'cal_default' NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`start_at` integer,
	`end_at` integer,
	`all_day` integer DEFAULT false NOT NULL,
	`start_date` text,
	`end_date` text,
	`time_zone` text,
	`location` text,
	`recurrence_rule` text,
	`series_id` text,
	`original_start_at` text,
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
	CONSTRAINT "all_day_times" CHECK(("__new_events"."all_day" = 1 AND "__new_events"."start_at" IS NULL AND "__new_events"."end_at" IS NULL) OR ("__new_events"."all_day" = 0 AND "__new_events"."start_at" IS NOT NULL AND "__new_events"."end_at" IS NOT NULL)),
	CONSTRAINT "series_original_start" CHECK("__new_events"."series_id" IS NULL OR "__new_events"."original_start_at" IS NOT NULL),
	CONSTRAINT "instance_start" CHECK("__new_events"."recurrence_rule" IS NOT NULL OR "__new_events"."original_start_at" IS NOT NULL),
	CONSTRAINT "original_start_shape" CHECK("__new_events"."original_start_at" IS NULL OR "__new_events"."original_start_at" IS date("__new_events"."original_start_at") OR "__new_events"."original_start_at" IS strftime('%Y-%m-%dT%H:%M:%fZ', "__new_events"."original_start_at"))
);
--> statement-breakpoint
INSERT INTO `__new_events`("id", "calendar_id", "title", "description", "start_at", "end_at", "all_day", "start_date", "end_date", "time_zone", "location", "recurrence_rule", "series_id", "original_start_at", "status", "response", "kind", "meeting_url", "color", "updated_at", "created_at", "favorited_at", "viewed_at") SELECT "id", "calendar_id", "title", "description", "start_at", "end_at", "all_day", "start_date", "end_date", "time_zone", "location", "recurrence_rule", "series_id", "original_start_at", "status", "response", "kind", "meeting_url", "color", "updated_at", "created_at", "favorited_at", "viewed_at" FROM `events`;--> statement-breakpoint
DROP TABLE `events`;--> statement-breakpoint
ALTER TABLE `__new_events` RENAME TO `events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_events_start_at_id` ON `events` (`start_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_events_start_date_id` ON `events` (`start_date`,`id`) WHERE "events"."start_date" is not null;--> statement-breakpoint
CREATE INDEX `idx_events_calendar_id` ON `events` (`calendar_id`);--> statement-breakpoint
CREATE INDEX `idx_events_series_id` ON `events` (`series_id`) WHERE "events"."series_id" is not null;--> statement-breakpoint
CREATE INDEX `idx_events_favorited_at_id` ON `events` (`favorited_at`,`id`) WHERE "events"."favorited_at" is not null;--> statement-breakpoint
CREATE INDEX `idx_events_viewed_at_id` ON `events` (`viewed_at`,`id`) WHERE "events"."viewed_at" is not null;