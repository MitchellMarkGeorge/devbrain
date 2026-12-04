import { CalendarId, EventId, generateId } from '@common/ids';
import {
  sqliteTable,
  text,
  index,
  check,
  uniqueIndex,
  AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import { isNotNull, sql } from 'drizzle-orm';
import { EventKind, EventResponse, EventStatus } from '@common/types';
import { timesamps, date, day, boolean } from './utils';
import { DEFAULT_CALENDAR_ID } from '../../core/calendars/types';
import { calendars } from './calendars';

export const events = sqliteTable(
  'events',
  {
    id: text()
      .primaryKey()
      .$type<EventId>()
      .$default(() => generateId('event')),
    calendarId: text()
      .notNull()
      .$type<CalendarId>()
      .default(DEFAULT_CALENDAR_ID)
      // an event belongs to its calendar: deleting the calendar deletes its events
      .references(() => calendars.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    description: text(),
    startAt: date().notNull(),
    endAt: date().notNull(),
    allDay: boolean().notNull().default(false),
    // an all-day event's dates, YYYY-MM-DD with the end exclusive; startAt and endAt are their local
    // midnights
    startDate: text(),
    endDate: text(),
    timeZone: text(), // IANA zone; a series expands in it
    location: text(),
    // RFC 5545 lines joined with \n, as the source wrote them; no DTSTART
    recurrenceRule: text(),
    // a moved or edited occurrence of a series. Set null when the series goes, so an occurrence a
    // note links to survives as a one-off
    seriesId: text()
      .$type<EventId>()
      .references((): AnySQLiteColumn => events.id, { onDelete: 'set null' }),
    // the start an instance is named by (an EventRef's start, see core/events/refs.ts), which moving
    // it never changes: an occurrence's slot in its series, or a one-off's start when it was made.
    // An InstanceStart (@common/types) in two columns, at most one set: the day of an all-day
    // event's instance (YYYY-MM-DD), or the instant of a timed one's. Both null on a series, whose
    // occurrences' starts come from its rule. Read and written through core/shared/instance-starts.ts
    originalStartInstant: date('original_start_at'),
    originalStartDate: day(),
    status: text().notNull().$type<EventStatus>().default(EventStatus.CONFIRMED),
    response: text().$type<EventResponse>(),
    kind: text().notNull().$type<EventKind>().default(EventKind.DEFAULT),
    meetingUrl: text(),
    color: text(), // overrides the calendar's colour
    ...timesamps,
  },
  (table) => [
    // used a lot for calendar views (Month, Week, Day): EventService.listForCalendar filters and
    // orders by startAt, then id
    index('idx_events_start_at_id').on(table.startAt, table.id),
    index('idx_events_calendar_id').on(table.calendarId),
    // a series' occurrences, for its exdates
    index('idx_events_series_id').on(table.seriesId).where(isNotNull(table.seriesId)),
    // keyset pagination in FavoritesService.listFavorites: only favorited rows
    index('idx_events_favorited_at_id')
      .on(table.favoritedAt, table.id)
      .where(isNotNull(table.favoritedAt)),
    // keyset pagination in RecentsService.listRecents: only viewed rows
    index('idx_events_viewed_at_id').on(table.viewedAt, table.id).where(isNotNull(table.viewedAt)),
    // an all-day event has its dates, and only an all-day event does
    check(
      'all_day_dates',
      sql`(${table.allDay} = 1 AND ${table.startDate} IS NOT NULL AND ${table.endDate} IS NOT NULL) OR (${table.allDay} = 0 AND ${table.startDate} IS NULL AND ${table.endDate} IS NULL)`,
    ),
    // an occurrence of a series says which start it replaces
    check(
      'series_original_start',
      sql`${table.seriesId} IS NULL OR ${table.originalStartInstant} IS NOT NULL OR ${table.originalStartDate} IS NOT NULL`,
    ),
    // every instance has its original start: everything but a series
    check(
      'instance_start',
      sql`${table.recurrenceRule} IS NOT NULL OR ${table.originalStartInstant} IS NOT NULL OR ${table.originalStartDate} IS NOT NULL`,
    ),
    // an original start is a day or an instant, never both
    check(
      'one_original_start',
      sql`(${table.originalStartInstant} IS NOT NULL) + (${table.originalStartDate} IS NOT NULL) <= 1`,
    ),
  ],
);

// The cancelled occurrences of a series, by the start each had. With the original starts of the
// series' own occurrence rows, they are what the series no longer has: FullCalendar's exdate.
// The start is an InstanceStart in two columns, exactly one set (a day for an all-day series, an
// instant for a timed one), and a series cancels a start once: a unique index per kind, as SQLite
// treats NULLs as distinct, so one index over both columns would let a start in twice.
export const eventExceptions = sqliteTable(
  'event_exceptions',
  {
    seriesId: text()
      .notNull()
      .$type<EventId>()
      .references((): AnySQLiteColumn => events.id, { onDelete: 'cascade' }),
    originalStartInstant: date('original_start_at'),
    originalStartDate: day(),
  },
  (table) => [
    uniqueIndex('uq_event_exceptions_instant')
      .on(table.seriesId, table.originalStartInstant)
      .where(isNotNull(table.originalStartInstant)),
    uniqueIndex('uq_event_exceptions_day')
      .on(table.seriesId, table.originalStartDate)
      .where(isNotNull(table.originalStartDate)),
    check(
      'one_original_start',
      sql`(${table.originalStartInstant} IS NOT NULL) + (${table.originalStartDate} IS NOT NULL) = 1`,
    ),
  ],
);
