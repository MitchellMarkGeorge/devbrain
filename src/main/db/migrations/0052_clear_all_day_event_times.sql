-- An all-day event is its dates alone (start_date, end_date). Its stored instants were the local
-- midnights of the zone it was written in, which nothing has read since the dates were added
-- (EventService works them out from the dates, in the zone the app runs in). 0053's CHECK then keeps
-- them null on all-day rows and set on timed ones. Timed rows are not touched.
UPDATE `events` SET `start_at` = NULL, `end_at` = NULL WHERE `all_day` = 1;
