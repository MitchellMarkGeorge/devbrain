import { CalendarId, ExternalSourceId } from '@common/ids';
import { externalEventExceptions, externalLinks } from '@main/db/schema/integrations';
import { calendars } from '@main/db/schema/calendars';
import { events } from '@main/db/schema/events';
import { and, eq, exists, inArray, isNull, or } from 'drizzle-orm';
import { LinkState, SyncEntityType } from '@common/types';
import { ExternalCalendar } from '../../integrations/types';
import type { Db } from '../../shared/db';
import { NotFoundError } from '../../shared/errors';
import { selectedOnFirstListing, type StoredSelections } from '../calendar-selection';

import { PageWrite } from './page-write';
import { removeEventLinks } from './events';

// What sync writes for a source's calendars, and reads of them for a run: which are selected, the
// rows a listing brings, and removing the events of one that is no longer synced.

/** The stored selections of the calendars a provider listed, for calendarsToSync. */
export function readSelections(
  db: Db,
  sourceId: ExternalSourceId,
  listed: ExternalCalendar[],
): StoredSelections {
  const columns = { externalId: calendars.externalId, selected: calendars.selected };
  const ofSource = db.select(columns).from(calendars).where(eq(calendars.sourceId, sourceId)).all();
  const stored = new Set(ofSource.map((row) => row.externalId));
  const unstored = listed.map(({ id }) => id).filter((id) => !stored.has(id));
  const kept =
    unstored.length === 0
      ? []
      : db
          .select(columns)
          .from(calendars)
          .where(and(isNull(calendars.sourceId), inArray(calendars.externalId, unstored)))
          .all();
  return { ofSource, kept };
}

/**
 * The row of one of the source's calendars, by the provider's id. Throws when it has none: a run
 * and a history fetch only ask for pages of calendars that are stored.
 */
export function calendarRowId(write: PageWrite, externalId: string): CalendarId {
  const row = write.tx
    .select({ id: calendars.id })
    .from(calendars)
    .where(and(eq(calendars.sourceId, write.sourceId), eq(calendars.externalId, externalId)))
    .get();
  if (!row) throw new Error('The page is of a calendar its source does not have');
  return row.id;
}

// the source's calendar rows from a provider listing; see applyCalendarList
export function storeCalendars(write: PageWrite, listed: ExternalCalendar[]): void {
  const existing = new Map(
    write.tx
      .select()
      .from(calendars)
      .where(eq(calendars.sourceId, write.sourceId))
      .all()
      .map((row) => [row.externalId, row]),
  );
  const first = existing.size === 0;
  // calendars a disconnect left without a source are this source's again when listed; their
  // selection and visibility are kept, as are the events still in them
  const orphans = new Map(
    write.tx
      .select()
      .from(calendars)
      .where(
        and(
          isNull(calendars.sourceId),
          inArray(
            calendars.externalId,
            listed.filter((calendar) => !existing.has(calendar.id)).map((calendar) => calendar.id),
          ),
        ),
      )
      .all()
      .map((row) => [row.externalId, row]),
  );
  for (const calendar of listed) {
    const fields = {
      name: calendar.name,
      color: calendar.color,
      timeZone: calendar.timeZone,
      isPrimary: calendar.primary,
    };
    const orphan = existing.has(calendar.id) ? undefined : orphans.get(calendar.id);
    if (orphan) {
      write.tx
        .update(calendars)
        .set({ ...fields, sourceId: write.sourceId })
        .where(eq(calendars.id, orphan.id))
        .run();
      write.changed.add(SyncEntityType.CALENDAR);
      continue;
    }
    const row = existing.get(calendar.id);
    if (!row) {
      write.tx
        .insert(calendars)
        .values({
          ...fields,
          sourceId: write.sourceId,
          externalId: calendar.id,
          selected: first && selectedOnFirstListing(calendar),
        })
        .run();
      write.changed.add(SyncEntityType.CALENDAR);
    } else if ((Object.keys(fields) as (keyof typeof fields)[]).some((k) => row[k] !== fields[k])) {
      write.tx.update(calendars).set(fields).where(eq(calendars.id, row.id)).run();
      write.changed.add(SyncEntityType.CALENDAR);
    }
  }
}

// the source's unselected calendars that still have synced events or parked cancellations
export function deselectedCalendarsInUse(write: PageWrite): { id: CalendarId }[] {
  return write.tx
    .select({ id: calendars.id })
    .from(calendars)
    .where(
      and(
        eq(calendars.sourceId, write.sourceId),
        eq(calendars.selected, false),
        or(
          exists(
            write.tx
              .select({ id: externalLinks.id })
              .from(externalLinks)
              .innerJoin(events, eq(events.id, externalLinks.eventId))
              .where(
                and(
                  eq(externalLinks.sourceId, write.sourceId),
                  eq(externalLinks.state, LinkState.SYNCED),
                  eq(events.calendarId, calendars.id),
                ),
              ),
          ),
          exists(
            write.tx
              .select({ sourceId: externalEventExceptions.sourceId })
              .from(externalEventExceptions)
              .where(
                and(
                  eq(externalEventExceptions.sourceId, write.sourceId),
                  eq(externalEventExceptions.calendarId, calendars.externalId),
                ),
              ),
          ),
        ),
      ),
    )
    .all();
}

export function removeCalendar(write: PageWrite, calendarId: CalendarId): void {
  const calendar = write.tx
    .select({ externalId: calendars.externalId })
    .from(calendars)
    .where(and(eq(calendars.id, calendarId), eq(calendars.sourceId, write.sourceId)))
    .get();
  if (!calendar) throw new NotFoundError(calendarId);

  const links = write.tx
    .select({ id: externalLinks.id, eventId: externalLinks.eventId })
    .from(externalLinks)
    .innerJoin(events, eq(events.id, externalLinks.eventId))
    .where(
      and(
        eq(externalLinks.sourceId, write.sourceId),
        eq(externalLinks.state, LinkState.SYNCED),
        eq(events.calendarId, calendarId),
      ),
    )
    .all();
  removeEventLinks(write, links);
  // its older history went with its events: selecting it again fetches that afresh
  write.tx
    .update(calendars)
    .set({ historyLoadedFrom: null })
    .where(eq(calendars.id, calendarId))
    .run();
  if (calendar.externalId !== null) {
    write.tx
      .delete(externalEventExceptions)
      .where(
        and(
          eq(externalEventExceptions.sourceId, write.sourceId),
          eq(externalEventExceptions.calendarId, calendar.externalId),
        ),
      )
      .run();
  }
}
