-- `external_event_exceptions.master_external_id` becomes `series_external_id`, the glossary's word
-- for a repeating event (docs/calendar/glossary.md). Each row takes its value here, before 0038
-- rebuilds the table keyed by the new column, without the old one.
UPDATE `external_event_exceptions` SET `series_external_id` = `master_external_id`;
