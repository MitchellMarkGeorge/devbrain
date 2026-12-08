import { sql, type SQL } from 'drizzle-orm';
import { customType, integer, text, type SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { formatOriginalStart, parseOriginalStart } from '@common/original-starts';
import type { DateString, OriginalStart } from '@common/types';

// storing as integer for easy sorting
export const date = () => integer({ mode: 'timestamp_ms' });
// A calendar day, as YYYY-MM-DD (core/shared/dates.ts): a task's or project's start and due dates.
// It names the same day whatever zone it is read in, where an instant (date()) would move with
// the zone. The text sorts in date order. Only core's writers fill it, with a DateString made by
// @common/dates or checked by dateStringSchema, so a read gives one back.
export const day = () => text().$type<DateString>();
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

// An original start (OriginalStart, docs/calendar/occurrence-links.md): one text column holding a
// day, `2026-06-05`, for an all-day event's occurrence, or an instant in fixed-width ISO 8601 UTC,
// `2026-06-16T14:30:00.000Z`, for a timed one. The text says which (10 characters, or 24 with a `T`),
// written by formatOriginalStart and read by parseOriginalStart (@common/original-starts), nothing
// else. Each kind sorts in time order as text, so a query may compare a series' starts with `=`,
// `>=` or `>`, all of one kind; it never compares a day with an instant. The other instants in the
// database stay integer milliseconds.
export const originalStart = customType<{ data: OriginalStart; driverData: string }>({
  dataType: () => 'text',
  toDriver: (value) => formatOriginalStart(value),
  fromDriver: (value) => parseOriginalStart(value),
});

/**
 * A CHECK that an original start column is null or holds one of the two forms, as SQLite's own date
 * functions write it back: `date(x)` returns a real day unchanged, and `strftime` with the form
 * `toISOString` writes returns a real instant unchanged. Anything else comes back different or
 * NULL: an impossible day (`2026-02-30`) or time (`25:00`), a missing part, a space for the `T`, a
 * number.
 */
export function originalStartCheck(column: SQLiteColumn): SQL {
  return sql`${column} IS NULL OR ${column} IS date(${column}) OR ${column} IS strftime('%Y-%m-%dT%H:%M:%fZ', ${column})`;
}
