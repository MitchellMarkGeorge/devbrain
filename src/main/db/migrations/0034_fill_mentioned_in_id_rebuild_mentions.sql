-- `mentions.source_id` becomes `mentioned_in_id`: the item whose text holds the link, named apart
-- from sync's external sources. Each row takes its value here, before 0035 rebuilds the table
-- without `source_id`.
UPDATE `mentions` SET `mentioned_in_id` = `source_id`;--> statement-breakpoint
-- A link to one occurrence of a series is stored in occurrence_mentions now, and a link to an
-- override's own row is stored as its occurrence. Rows written before were stored by the link's id
-- alone, so the index is marked unbuilt and the workspace rebuilds it from the text when it opens
-- (MentionService.rebuild).
DELETE FROM `index_builds` WHERE `name` = 'mentions';
