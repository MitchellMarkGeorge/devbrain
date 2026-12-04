-- A task's or project's start and due dates were stored as the local midnight of the chosen day
-- (in ms), written in the zone the app ran in. Each becomes that day, read in the zone the app
-- runs in now, which is the one it was written in unless the system zone changed since.
UPDATE `tasks` SET
  `start_day` = strftime('%Y-%m-%d', `start_date` / 1000, 'unixepoch', 'localtime'),
  `due_day` = strftime('%Y-%m-%d', `due_date` / 1000, 'unixepoch', 'localtime');
--> statement-breakpoint
UPDATE `projects` SET
  `start_day` = strftime('%Y-%m-%d', `start_date` / 1000, 'unixepoch', 'localtime'),
  `due_day` = strftime('%Y-%m-%d', `due_date` / 1000, 'unixepoch', 'localtime');
