PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_external_event_exceptions` (
	`source_id` text NOT NULL,
	`calendar_id` text NOT NULL,
	`series_external_id` text NOT NULL,
	`original_start_at` integer NOT NULL,
	PRIMARY KEY(`source_id`, `series_external_id`, `original_start_at`),
	FOREIGN KEY (`source_id`) REFERENCES `external_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_external_event_exceptions`("source_id", "calendar_id", "series_external_id", "original_start_at") SELECT "source_id", "calendar_id", "series_external_id", "original_start_at" FROM `external_event_exceptions`;--> statement-breakpoint
DROP TABLE `external_event_exceptions`;--> statement-breakpoint
ALTER TABLE `__new_external_event_exceptions` RENAME TO `external_event_exceptions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;