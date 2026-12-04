-- The default calendar (0020) was made with no colour, so events made in the app, which have none
-- of their own, were drawn in whatever each view fell back to. Give it green (the green swatch's
-- hex), which is what they were drawn in. A colour it already has is kept.
UPDATE `calendars` SET `color` = '#10b981' WHERE `id` = 'cal_default' AND `color` IS NULL;
