import { sql, type SQL } from 'drizzle-orm';
import { customType, integer, text, type SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { instanceStartText, parseInstanceStart } from '@common/instance-starts';
import type { InstanceStart } from '@common/types';

// storing as integer for easy sorting
export const date = () => integer({ mode: 'timestamp_ms' });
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

// An instance's original start (InstanceStart, docs/calendar/occurrence-links.md): one text column
// holding a day, `2026-06-05`, for an all-day instance, or an instant in fixed-width ISO 8601 UTC,
// `2026-06-16T14:30:00.000Z`, for a timed one. The text says which (10 characters, or 24 with a `T`),
// written by instanceStartText and read by parseInstanceStart (@common/instance-starts), nothing
// else. Each kind sorts in time order as text, so a query may compare a series' starts with `=`,
// `>=` or `>`, all of one kind; it never compares a day with an instant. The other instants in the
// database stay integer milliseconds.
export const instanceStart = customType<{ data: InstanceStart; driverData: string }>({
  dataType: () => 'text',
  toDriver: (value) => instanceStartText(value),
  fromDriver: (value) => parseInstanceStart(value),
});

// the two shapes an original start's text has, as GLOB patterns
const DAY_SHAPE = '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';
const INSTANT_SHAPE = `${DAY_SHAPE}T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z`;

/** A CHECK that an original start column is null or has one of the two shapes. */
export function instanceStartShape(column: SQLiteColumn): SQL {
  return sql`${column} IS NULL OR ${column} GLOB ${sql.raw(`'${DAY_SHAPE}'`)} OR ${column} GLOB ${sql.raw(`'${INSTANT_SHAPE}'`)}`;
}
