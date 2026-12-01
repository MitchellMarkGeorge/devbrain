import type { RunResult } from 'better-sqlite3';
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
