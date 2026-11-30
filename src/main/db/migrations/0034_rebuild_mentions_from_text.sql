-- Mentions name an occurrence of a series by its series and original start now, and a link to an
-- override's own row is stored as that occurrence. The rows written before were stored by the link's
-- id alone, so the index is marked unbuilt and the workspace rebuilds it from the text when it
-- opens (MentionService.rebuild).
DELETE FROM `index_builds` WHERE `name` = 'mentions';
