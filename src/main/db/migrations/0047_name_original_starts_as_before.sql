ALTER TABLE `event_exceptions` RENAME COLUMN "original_start_at_text" TO "original_start_at";--> statement-breakpoint
ALTER TABLE `events` RENAME COLUMN "original_start_at_text" TO "original_start_at";--> statement-breakpoint
ALTER TABLE `external_event_exceptions` RENAME COLUMN "original_start_at_text" TO "original_start_at";--> statement-breakpoint
ALTER TABLE `occurrence_mentions` RENAME COLUMN "original_start_text" TO "original_start";--> statement-breakpoint
ALTER TABLE `notes` RENAME COLUMN "linked_event_original_start_text" TO "linked_event_original_start";--> statement-breakpoint
ALTER TABLE `tasks` RENAME COLUMN "linked_event_original_start_text" TO "linked_event_original_start";