import { and, eq, inArray, isNotNull, or, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { isDay } from '@common/instance-starts';
import type { DateString, InstanceStart } from '@common/types';

// An original start (InstanceStart: a day for an all-day instance, an instant for a timed one) is
// stored in two columns, at most one of them set: `…_date` (text, YYYY-MM-DD) for a day, and the
// instant column (integer ms) for an instant. Every table that names an instance has the pair, with
// a CHECK that one is set where a start is required (src/main/db/schema). This is the one place
// that turns a pair into an InstanceStart and back, and matches a pair in a query.

/** The two columns a table stores an original start in. */
export interface StartColumns {
  instant: SQLiteColumn;
  date: SQLiteColumn;
}

/** An original start as its two column values: one set, or neither for none. */
export interface StoredStart {
  instant: Date | null;
  date: DateString | null;
}

/** An original start as its two column values; null for none. */
export function storedStart(start: InstanceStart | null): StoredStart {
  if (start === null) return { instant: null, date: null };
  return isDay(start) ? { instant: null, date: start } : { instant: start, date: null };
}

/** The original start two column values hold, or null for none. */
export function startOf(instant: Date | null, date: string | null): InstanceStart | null {
  return date ?? instant;
}

/** An original start as the columns `originalStartInstant` and `originalStartDate` hold it. */
export function originalStartValues(start: InstanceStart | null): {
  originalStartInstant: Date | null;
  originalStartDate: DateString | null;
} {
  const { instant, date } = storedStart(start);
  return { originalStartInstant: instant, originalStartDate: date };
}

/** The original start in a row's `originalStartInstant` and `originalStartDate`, or null. */
export function originalStartOf(row: {
  originalStartInstant: Date | null;
  originalStartDate: string | null;
}): InstanceStart | null {
  return startOf(row.originalStartInstant, row.originalStartDate);
}

/** Whether the columns hold `start`: its day, or its instant. */
export function startIs(columns: StartColumns, start: InstanceStart): SQL {
  return isDay(start) ? eq(columns.date, start) : eq(columns.instant, start);
}

/** Whether the columns hold any of `starts`; false for none. */
export function startIn(columns: StartColumns, starts: InstanceStart[]): SQL {
  const days = starts.filter(isDay);
  const instants = starts.filter((start): start is Date => !isDay(start));
  return (
    or(
      days.length > 0 ? inArray(columns.date, days) : undefined,
      instants.length > 0 ? inArray(columns.instant, instants) : undefined,
    ) ?? inArray(columns.date, [])
  );
}

/** Whether two pairs of columns hold the same original start, as a join or a subquery compares them. */
export function sameStart(a: StartColumns, b: StartColumns): SQL {
  return or(
    and(isNotNull(a.date), eq(a.date, b.date)),
    and(isNotNull(a.instant), eq(a.instant, b.instant)),
  )!;
}
