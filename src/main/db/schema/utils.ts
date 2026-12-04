import { sql } from 'drizzle-orm';
import { integer, text } from 'drizzle-orm/sqlite-core';

// storing as integer for easy sorting. `name` is the column's, for a key that differs from it
export const date = (name?: string) =>
  name === undefined ? integer({ mode: 'timestamp_ms' }) : integer(name, { mode: 'timestamp_ms' });
// A calendar day, as YYYY-MM-DD (core/shared/dates.ts): a task's or project's start and due dates.
// It names the same day whatever zone it is read in, where an instant (date()) would move with
// the zone. The text sorts in date order.
export const day = () => text();
export const boolean = () => integer({ mode: 'boolean' });

export const timesamps = {
  updatedAt: date()
    .notNull()
    .default(sql`(unixepoch() * 1000)`)
    .$onUpdate(() => new Date()),
  createdAt: date()
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  favoritedAt: date(),
  // when the entity was last opened, for the sidebar's Recents (RecentsService)
  viewedAt: date(),
};

export const archivedAt = {
  archivedAt: date(),
};

export const completedAt = {
  completedAt: date(),
};
