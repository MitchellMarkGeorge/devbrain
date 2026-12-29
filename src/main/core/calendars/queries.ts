import type { CalendarId } from '@common/ids';
import type { Calendar } from '@common/types';
import { calendars } from '@main/db/schema/calendars';
import { asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../shared/db';
import { NotFoundError } from '../shared/errors';

// Reads of the calendars events belong to, local and synced.

// every calendar: local first, then each source's primary calendar first, then by name
export function listCalendars(db: Db): Calendar[] {
  return db
    .select()
    .from(calendars)
    .orderBy(
      asc(calendars.sourceId),
      desc(calendars.isPrimary),
      asc(calendars.name),
      asc(calendars.id),
    )
    .all();
}

// throws NotFoundError for an unknown calendar
export function getCalendar(db: Db, id: CalendarId): Calendar {
  const calendar = db.select().from(calendars).where(eq(calendars.id, id)).get();
  if (!calendar) throw new NotFoundError(id);
  return calendar;
}
