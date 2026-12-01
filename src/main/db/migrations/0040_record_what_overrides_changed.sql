-- An override of a local series records what it changed of its series (`overridden_fields`,
-- added by 0036), and follows its series for the rest. Overrides made before copied every field
-- of their series, so which were changed can't be known: a field that differs from the series'
-- is taken as changed, one that matches as followed. Its timing is followed when it starts at its
-- original start and lasts as long as the series (as many days, all-day). A synced override's
-- stays null: Google sends it resolved.
UPDATE `events` SET `overridden_fields` = (
  SELECT json_group_array(`field`) FROM (
    SELECT 'title' AS `field` FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND `s`.`title` IS NOT `events`.`title`
    UNION ALL SELECT 'description' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id`
        AND IFNULL(`s`.`description`, '') IS NOT IFNULL(`events`.`description`, '')
    UNION ALL SELECT 'timeZone' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND `s`.`time_zone` IS NOT `events`.`time_zone`
    UNION ALL SELECT 'location' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND `s`.`location` IS NOT `events`.`location`
    UNION ALL SELECT 'status' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND `s`.`status` IS NOT `events`.`status`
    UNION ALL SELECT 'response' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND `s`.`response` IS NOT `events`.`response`
    UNION ALL SELECT 'kind' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND `s`.`kind` IS NOT `events`.`kind`
    UNION ALL SELECT 'meetingUrl' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND `s`.`meeting_url` IS NOT `events`.`meeting_url`
    UNION ALL SELECT 'color' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND `s`.`color` IS NOT `events`.`color`
    UNION ALL SELECT 'timing' FROM `events` AS `s`
      WHERE `s`.`id` = `events`.`series_id` AND NOT (
        `events`.`start_at` = `events`.`original_start_at`
        AND `events`.`all_day` = `s`.`all_day`
        AND CASE WHEN `s`.`all_day` = 1
          THEN julianday(`events`.`end_date`) - julianday(`events`.`start_date`)
            = julianday(`s`.`end_date`) - julianday(`s`.`start_date`)
          ELSE `events`.`end_at` - `events`.`start_at` = `s`.`end_at` - `s`.`start_at`
        END
      )
  )
)
WHERE `series_id` IS NOT NULL
  AND `calendar_id` IN (SELECT `id` FROM `calendars` WHERE `source_id` IS NULL);
