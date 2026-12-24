import type { RunResult } from 'better-sqlite3';
import { sql, type SQL } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

/**
 * The database a function reads or writes: the open connection or a transaction on it. Both are
 * synchronous (better-sqlite3), so a function taking a `Db` runs inside a transaction as well.
 *
 * The one Drizzle type core names outside the schema: functions take this rather than spelling out
 * Drizzle's database or transaction types. Services' constructors take the open connection
 * (`BetterSQLite3Database`), which is a `Db` too.
 */
export type Db = BaseSQLiteDatabase<'sync', RunResult>;

/**
 * A list of ids (or other strings) as a subquery for `inArray` and `notInArray`, bound as one JSON
 * parameter read with `json_each`: `inArray(tasks.id, jsonList(ids))`. A plain `inArray(column, ids)`
 * binds a parameter per id, and SQLite refuses a statement with more than 32,766, so a list with no
 * bound on its length (everything in the trash, every item of an account) goes in this way. An
 * empty list matches nothing.
 */
export function jsonList(values: readonly string[]): SQL {
  return sql`(select value from json_each(${JSON.stringify(values)}))`;
}
