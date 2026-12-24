import type { CalendarId } from '@common/ids';

// Fixed values the schema and core both name. A file of its own, importing no table: the schema's
// tables import each other in a cycle, so a constant defined beside one may not exist yet when
// another reads it for a column default.

// The calendar every local event goes in unless another is chosen. Seeded by the migration that
// added calendars, which also moved every existing event into it.
export const DEFAULT_CALENDAR_ID = 'cal_default' as CalendarId;
