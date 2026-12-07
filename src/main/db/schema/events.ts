import { CalendarId, EventId, generateId } from '@common/ids';
import {
  sqliteTable,
  text,
  index,
  check,
  primaryKey,
  AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import { isNotNull, sql } from 'drizzle-orm';
import { EventKind, EventResponse, EventStatus } from '@common/types';
import { timesamps, date, day, boolean, originalStart, originalStartCheck } from './utils';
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
    // a timed event's instants; null on an all-day event, which is its dates alone
    startAt: date(),
    endAt: date(),
    allDay: boolean().notNull().default(false),
    // an all-day event's dates, YYYY-MM-DD with the end exclusive; null on a timed event
    startDate: day(),
    endDate: day(),
    timeZone: text(), // IANA zone; a series expands in it
    location: text(),
    // RFC 5545 lines joined with \n, as the source wrote them; no DTSTART
    recurrenceRule: text(),
    // a moved or edited occurrence of a series. Set null when the series goes, so an occurrence a
    // note links to survives as a one-off
    seriesId: text()
      .$type<EventId>()
      .references((): AnySQLiteColumn => events.id, { onDelete: 'set null' }),
    // the start that identifies an occurrence or a one-off (an EventRef's start, see
    // core/events/refs.ts), which moving it never changes: an occurrence's slot in its series, or a
    // one-off's start when it was made. An OriginalStart as text (schema/utils.ts's originalStart):
    // a day for an all-day event, an instant for a timed one. Null on a series, whose occurrences'
    // starts come from its rule
    originalStartAt: originalStart(),
    status: text().notNull().$type<EventStatus>().default(EventStatus.CONFIRMED),
    response: text().$type<EventResponse>(),
    kind: text().notNull().$type<EventKind>().default(EventKind.DEFAULT),
    meetingUrl: text(),
    color: text(), // overrides the calendar's colour
    ...timesamps,
  },
  (table) => [
    // the calendar views' range read (EventService.listForCalendar): a timed event by its start,
    // an all-day one by its first day. Each side of the read's OR is a range scan of one of them
    index('idx_events_start_at_id').on(table.startAt, table.id),
    index('idx_events_start_date_id')
      .on(table.startDate, table.id)
      .where(isNotNull(table.startDate)),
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
    // a timed event has its instants, and an all-day event, which is its dates alone, has none
    check(
      'all_day_times',
      sql`(${table.allDay} = 1 AND ${table.startAt} IS NULL AND ${table.endAt} IS NULL) OR (${table.allDay} = 0 AND ${table.startAt} IS NOT NULL AND ${table.endAt} IS NOT NULL)`,
    ),
    // an occurrence of a series says which start it replaces
    check(
      'series_original_start',
      sql`${table.seriesId} IS NULL OR ${table.originalStartAt} IS NOT NULL`,
    ),
    // every instance has its original start: everything but a series
    check(
      'instance_start',
      sql`${table.recurrenceRule} IS NOT NULL OR ${table.originalStartAt} IS NOT NULL`,
    ),
    // a day or an instant, in the one form each is written in
    check('original_start_shape', originalStartCheck(table.originalStartAt)),
  ],
);

// The cancelled occurrences of a series, by the start each had (an OriginalStart as text: a day for
// an all-day series, an instant for a timed one). With the original starts of the series' own
// occurrence rows, they are what the series no longer has: FullCalendar's exdate.
export const eventExceptions = sqliteTable(
  'event_exceptions',
  {
    seriesId: text()
      .notNull()
      .$type<EventId>()
      .references((): AnySQLiteColumn => events.id, { onDelete: 'cascade' }),
    originalStartAt: originalStart().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.seriesId, table.originalStartAt] }),
    check('original_start_shape', originalStartCheck(table.originalStartAt)),
  ],
);
