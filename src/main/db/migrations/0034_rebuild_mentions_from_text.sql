-- A link to one occurrence of a series is stored in occurrence_mentions now, and a link to an
-- override's own row is stored as its occurrence. Rows written before were stored by the link's id
-- alone, so the index is marked unbuilt and the workspace rebuilds it from the text when it opens
-- (MentionService.rebuild).
DELETE FROM `index_builds` WHERE `name` = 'mentions';
